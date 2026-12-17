/**
 * Outbox & BullMQ Dead-Letter Queue (DLQ) inspection and replay CLI (S1).
 *
 * Usage:
 *   pnpm --filter @hajjly/api outbox:dlq -- inspect [--limit 50] [--queue domain-events|all]
 *   pnpm --filter @hajjly/api outbox:dlq -- replay --id <outboxId> --reason "incident-123"
 *   pnpm --filter @hajjly/api outbox:dlq -- replay --all-failed [--limit 25] --reason "incident-123"
 *   pnpm --filter @hajjly/api outbox:dlq -- retry-queue --queue <name> [--limit 25]
 */
import { PrismaClient } from '@prisma/client';
import { Queue } from 'bullmq';
import { parseArgs } from 'node:util';
import { bullConnection, QUEUES } from '../platform/queues/queues';

const ALL_QUEUES = Object.values(QUEUES);

function usage(): never {
  console.error(
    [
      'Usage:',
      '  outbox-dlq inspect [--limit 50] [--queue domain-events|all]',
      '  outbox-dlq replay --id <outboxId> --reason "<why>"',
      '  outbox-dlq replay --all-failed [--limit 25] --reason "<why>"',
      '  outbox-dlq retry-queue --queue <queueName> [--limit 25]',
    ].join('\n'),
  );
  process.exit(2);
}

async function inspect(prisma: PrismaClient, redisUrl: string | undefined, limit: number, queueFilter: string): Promise<void> {
  const stuckOutbox = await prisma.outboxEvent.findMany({
    where: { OR: [{ publishedAt: null, attempts: { gt: 0 } }, { publishedAt: null, createdAt: { lt: new Date(Date.now() - 5 * 60_000) } }] },
    orderBy: { id: 'asc' },
    take: limit,
  });

  console.log(`\n=== Stuck / Failed Outbox Rows (${stuckOutbox.length}) ===`);
  for (const row of stuckOutbox) {
    console.log(
      JSON.stringify({
        id: row.id.toString(),
        eventType: row.eventType,
        aggregateType: row.aggregateType,
        aggregateId: row.aggregateId,
        attempts: row.attempts,
        lastError: row.lastError,
        createdAt: row.createdAt.toISOString(),
      }),
    );
  }

  if (!redisUrl) {
    console.log('\nREDIS_URL not set — skipping BullMQ failed-job inspection.');
    return;
  }

  const queuesToCheck = queueFilter === 'all' ? ALL_QUEUES : ALL_QUEUES.filter((q) => q === queueFilter);
  if (queuesToCheck.length === 0) {
    console.error(`Unknown queue "${queueFilter}". Valid queues: ${ALL_QUEUES.join(', ')}, all`);
    process.exit(2);
  }

  const connection = bullConnection(redisUrl);
  for (const name of queuesToCheck) {
    const queue = new Queue(name, { connection });
    try {
      const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
      const failed = await queue.getFailed(0, Math.max(0, limit - 1));
      console.log(`\n=== Queue: ${name} (waiting=${counts.waiting ?? 0}, active=${counts.active ?? 0}, delayed=${counts.delayed ?? 0}, failed=${counts.failed ?? 0}) ===`);
      for (const job of failed) {
        console.log(
          JSON.stringify({
            jobId: job.id,
            name: job.name,
            attemptsMade: job.attemptsMade,
            failedReason: job.failedReason,
            timestamp: job.timestamp ? new Date(job.timestamp).toISOString() : null,
          }),
        );
      }
    } finally {
      await queue.close();
    }
  }
}

async function replayOutbox(
  prisma: PrismaClient,
  redisUrl: string | undefined,
  opts: { id?: string; allFailed: boolean; limit: number; reason: string },
): Promise<void> {
  let targetIds: bigint[] = [];
  if (opts.id) {
    targetIds = [BigInt(opts.id)];
  } else if (opts.allFailed) {
    const rows = await prisma.outboxEvent.findMany({
      where: { publishedAt: null, attempts: { gt: 0 } },
      orderBy: { id: 'asc' },
      take: opts.limit,
      select: { id: true },
    });
    targetIds = rows.map((r) => r.id);
  } else {
    usage();
  }

  if (targetIds.length === 0) {
    console.log('No matching outbox rows to replay.');
    return;
  }

  // Remove any previously failed BullMQ job with the same deduplication jobId so OutboxRelay can re-enqueue cleanly.
  if (redisUrl) {
    const queue = new Queue(QUEUES.DOMAIN_EVENTS, { connection: bullConnection(redisUrl) });
    try {
      for (const id of targetIds) {
        const job = await queue.getJob(`outbox-${id.toString()}`);
        if (job && (await job.isFailed())) {
          await job.remove();
        }
      }
    } finally {
      await queue.close();
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.outboxEvent.updateMany({
      where: { id: { in: targetIds } },
      data: { publishedAt: null, attempts: 0, lastError: null },
    });
    await tx.auditLog.create({
      data: {
        actorRole: 'SYSTEM',
        action: 'OUTBOX_EVENT_REPLAYED',
        entityType: 'OutboxEvent',
        entityId: targetIds.length === 1 && targetIds[0] !== undefined ? targetIds[0].toString() : 'batch',
        after: { count: targetIds.length, ids: targetIds.map((id) => id.toString()), reason: opts.reason },
      },
    });
  });

  console.log(`Replayed ${targetIds.length} outbox event(s): ${targetIds.map((id) => id.toString()).join(', ')}`);
}

async function retryQueue(redisUrl: string | undefined, queueName: string, limit: number): Promise<void> {
  if (!redisUrl) {
    console.error('REDIS_URL is required for retry-queue.');
    process.exit(1);
  }
  if (!ALL_QUEUES.includes(queueName as (typeof ALL_QUEUES)[number])) {
    console.error(`Unknown queue "${queueName}". Valid queues: ${ALL_QUEUES.join(', ')}`);
    process.exit(2);
  }

  const queue = new Queue(queueName, { connection: bullConnection(redisUrl) });
  try {
    const failed = await queue.getFailed(0, Math.max(0, limit - 1));
    let retried = 0;
    for (const job of failed) {
      await job.retry();
      retried++;
    }
    console.log(`Retried ${retried} failed job(s) in queue "${queueName}".`);
  } finally {
    await queue.close();
  }
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      limit: { type: 'string', default: '50' },
      queue: { type: 'string', default: 'all' },
      id: { type: 'string' },
      'all-failed': { type: 'boolean', default: false },
      reason: { type: 'string' },
    },
  });

  const command = positionals[0];
  const limit = Math.max(1, Math.min(200, Number(values.limit) || 50));
  const redisUrl = process.env.REDIS_URL;

  if (!command || !['inspect', 'replay', 'retry-queue'].includes(command)) usage();

  if (command === 'retry-queue') {
    if (!values.queue || values.queue === 'all') usage();
    await retryQueue(redisUrl, values.queue, limit);
    return;
  }

  const prisma = new PrismaClient();
  try {
    if (command === 'inspect') {
      await inspect(prisma, redisUrl, limit, values.queue);
    } else if (command === 'replay') {
      if (!values.reason?.trim()) {
        console.error('--reason is required when replaying outbox events (recorded in AuditLog).');
        process.exit(2);
      }
      await replayOutbox(prisma, redisUrl, {
        id: values.id,
        allFailed: values['all-failed'],
        limit,
        reason: values.reason.trim(),
      });
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main();
