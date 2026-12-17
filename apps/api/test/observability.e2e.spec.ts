import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../src/platform/config/config';
import { OpsMonitorService } from '../src/platform/observability/ops-monitor.service';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { bullConnection, QUEUES } from '../src/platform/queues/queues';
import { createTestApp } from './helpers';

describe('M7 observability alerts (TRD Section 15)', () => {
  let prisma: PrismaService;
  let config: AppConfig;
  let monitor: OpsMonitorService;
  let flushRedis: () => Promise<string>;
  let closeApp: () => Promise<void>;

  beforeAll(async () => {
    const ctx = await createTestApp();
    prisma = ctx.app.get(PrismaService);
    config = ctx.app.get<AppConfig>(APP_CONFIG);
    monitor = new OpsMonitorService(config, prisma);
    flushRedis = () => ctx.redis.flushdb();
    closeApp = () => ctx.app.close();
  });

  afterAll(async () => {
    await monitor.onApplicationShutdown();
    await closeApp();
  });

  beforeEach(async () => {
    await flushRedis();
    await prisma.notification.deleteMany();
    await prisma.reconciliationItem.deleteMany();
    await prisma.reconciliationRun.deleteMany();
    await prisma.outboxEvent.deleteMany();
  });

  it('reports no alerts when the system is healthy', async () => {
    const result = await monitor.checkOnce();
    expect(result.alerts).toEqual([]);
    expect(result.overdueReconciliationItems).toBe(0);
    expect(result.failingNotificationChannels).toEqual([]);
  });

  it('fires OUTBOX_LAG when an unpublished outbox event is older than 2 minutes', async () => {
    const threeMinAgo = new Date(Date.now() - 3 * 60_000);
    await prisma.outboxEvent.create({
      data: {
        eventType: 'booking.held',
        aggregateType: 'Booking',
        aggregateId: randomUUID(),
        payload: {},
        createdAt: threeMinAgo,
      },
    });

    const result = await monitor.checkOnce();
    expect(result.alerts).toContain('OUTBOX_LAG');
    expect(result.outboxLagMs).toBeGreaterThanOrEqual(2 * 60_000);
  });

  it('fires RECONCILIATION_OVERDUE for unresolved non-MATCHED items older than 48 hours', async () => {
    const oldDate = new Date(Date.now() - 49 * 3600_000);
    const run = await prisma.reconciliationRun.create({
      data: {
        provider: 'PAYSTACK',
        periodStart: new Date(oldDate.getTime() - 24 * 3600_000),
        periodEnd: oldDate,
        status: 'COMPLETED',
        startedAt: oldDate,
        finishedAt: oldDate,
      },
    });
    // Matched item older than 48h should NOT trigger
    await prisma.reconciliationItem.create({
      data: { runId: run.id, kind: 'TRANSACTION', result: 'MATCHED', createdAt: oldDate },
    });
    // Unresolved mismatch older than 48h SHOULD trigger
    await prisma.reconciliationItem.create({
      data: { runId: run.id, kind: 'TRANSACTION', result: 'AMOUNT_MISMATCH', createdAt: oldDate },
    });

    const result = await monitor.checkOnce();
    expect(result.alerts).toContain('RECONCILIATION_OVERDUE');
    expect(result.overdueReconciliationItems).toBe(1);
  });

  it('fires NOTIFICATION_FAILURE_RATE when a channel exceeds 5% failures in the last hour', async () => {
    const userId = randomUUID();
    const rows = Array.from({ length: 10 }, (_, i) => ({
      userId,
      templateKey: 'booking.held',
      channel: 'SMS',
      eventId: `evt-${i}`,
      payload: {},
      status: i < 2 ? 'FAILED' : 'SENT', // 20% failure rate
    }));
    await prisma.notification.createMany({ data: rows });

    const result = await monitor.checkOnce();
    expect(result.alerts).toContain('NOTIFICATION_FAILURE_RATE');
    expect(result.failingNotificationChannels).toEqual([
      expect.objectContaining({ channel: 'SMS', failed: 2, total: 10, rate: 0.2 }),
    ]);
  });

  it('fires QUEUE_BACKLOG when a BullMQ queue exceeds 50 waiting jobs', async () => {
    const q = new Queue(QUEUES.DELIVERY_REPORTS, { connection: bullConnection(config.REDIS_URL) });
    try {
      await q.obliterate({ force: true });
      await q.addBulk(Array.from({ length: 55 }, (_, i) => ({ name: 'test', data: { i } })));

      const result = await monitor.checkOnce();
      expect(result.alerts).toContain('QUEUE_BACKLOG');
      expect(result.backloggedQueues).toContainEqual(expect.objectContaining({ queue: QUEUES.DELIVERY_REPORTS }));
    } finally {
      await q.obliterate({ force: true });
      await q.close();
    }
  });
});
