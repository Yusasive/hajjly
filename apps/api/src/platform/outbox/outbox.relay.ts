import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../config/config';
import { PrismaService } from '../prisma/prisma.service';
import { bullConnection, QUEUES } from '../queues/queues';
import type { PublishedEvent } from './outbox.service';

interface OutboxRow {
  id: bigint;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  createdAt: Date;
}

const BATCH_SIZE = 100;

/**
 * Publishes unsent outbox rows to BullMQ. Runs in the worker only.
 * - Rows are claimed with FOR UPDATE SKIP LOCKED, so several workers can run safely.
 * - The BullMQ jobId is the outbox ID, so a crash between enqueue and commit
 *   cannot create a duplicate job (delivery is at least once, deduplicated).
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelay.name);
  private readonly queue: Queue;
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.queue = new Queue(QUEUES.DOMAIN_EVENTS, {
      connection: bullConnection(config.REDIS_URL),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 7 * 24 * 3600 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    });
  }

  onApplicationBootstrap(): void {
    if (process.env.OUTBOX_RELAY_AUTOSTART === 'false') return;
    this.schedule(0);
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    while (this.running) await new Promise((r) => setTimeout(r, 50));
    await this.queue.close();
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(async () => {
      const published = await this.publishBatch().catch((err) => {
        this.logger.error({ err }, 'Outbox relay batch failed');
        return 0;
      });
      // Drain quickly when there is a backlog, otherwise poll every second.
      this.schedule(published === BATCH_SIZE ? 0 : 1000);
    }, delayMs);
  }

  /** Publishes one batch. Returns how many rows were published. Public for tests. */
  async publishBatch(): Promise<number> {
    this.running = true;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<OutboxRow[]>`
          SELECT id, "eventType", "aggregateType", "aggregateId", payload, "createdAt"
          FROM "OutboxEvent"
          WHERE "publishedAt" IS NULL
          ORDER BY id
          LIMIT ${BATCH_SIZE}
          FOR UPDATE SKIP LOCKED`;

        if (!rows.length) return 0;

        const jobs = rows.map((row) => {
          const requestId = typeof row.payload?._requestId === 'string' ? row.payload._requestId : undefined;
          const event: PublishedEvent = {
            eventId: row.id.toString(),
            eventType: row.eventType,
            aggregateType: row.aggregateType,
            aggregateId: row.aggregateId,
            payload: row.payload,
            occurredAt: row.createdAt.toISOString(),
            ...(requestId ? { requestId } : {}),
          };
          return { name: row.eventType, data: event, opts: { jobId: `outbox-${event.eventId}` } };
        });

        let published: bigint[] = [];
        try {
          await this.queue.addBulk(jobs);
          published = rows.map((r) => r.id);
        } catch {
          // Fall back to ordered per-row enqueue so we record the exact failing row without losing progress.
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i]!;
            const job = jobs[i]!;
            try {
              await this.queue.add(job.name, job.data, job.opts);
              published.push(row.id);
            } catch (err) {
              await tx.outboxEvent.update({
                where: { id: row.id },
                data: { attempts: { increment: 1 }, lastError: String(err).slice(0, 1000) },
              });
              break;
            }
          }
        }

        if (published.length) {
          await tx.outboxEvent.updateMany({ where: { id: { in: published } }, data: { publishedAt: new Date() } });
        }
        return published.length;
      });
    } finally {
      this.running = false;
    }
  }
}
