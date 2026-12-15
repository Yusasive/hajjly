import { Queue } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import { loadConfig } from '../src/platform/config/config';
import { OutboxRelay } from '../src/platform/outbox/outbox.relay';
import { OutboxService } from '../src/platform/outbox/outbox.service';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { bullConnection, QUEUES } from '../src/platform/queues/queues';

describe('Platform guarantees (M1)', () => {
  const prisma = new PrismaService();
  const config = loadConfig();
  let queue: Queue;

  beforeAll(async () => {
    await prisma.$connect();
    queue = new Queue(QUEUES.DOMAIN_EVENTS, { connection: bullConnection(config.REDIS_URL) });
  });
  afterAll(async () => {
    await queue.close();
    await prisma.$disconnect();
  });

  describe('AuditLog is append-only', () => {
    let id: bigint;
    beforeAll(async () => {
      id = (await prisma.auditLog.create({ data: { actorRole: 'SYSTEM', action: 'TEST', entityType: 'Test', entityId: '1' } })).id;
    });

    it.each([
      ['UPDATE', () => prisma.$executeRaw`UPDATE "AuditLog" SET action = 'CHANGED' WHERE id = ${id}`],
      ['DELETE', () => prisma.$executeRaw`DELETE FROM "AuditLog" WHERE id = ${id}`],
      ['TRUNCATE', () => prisma.$executeRawUnsafe('TRUNCATE "AuditLog"')],
    ])('rejects %s at the database', async (_op, run) => {
      await expect(run()).rejects.toThrow(/append-only/);
      expect(await prisma.auditLog.findUnique({ where: { id } })).toMatchObject({ action: 'TEST' });
    });
  });

  it('refuses a payment without a booking', async () => {
    await expect(
      prisma.$executeRawUnsafe(`INSERT INTO "Payment" (id, "bookingId", "amountMinor", currency, method, "updatedAt") VALUES (gen_random_uuid(), NULL, 100, 'NGN', 'PAYSTACK', now())`),
    ).rejects.toThrow(/23502/); // not_null_violation
  });

  describe('transactional outbox', () => {
    const outbox = new OutboxService();

    const relay = () => new OutboxRelay(prisma, config);

    it('delivers an event committed by a process that died before publishing', async () => {
      // "API" commits the change and its event, then crashes: nothing is published in-process.
      const aggregateId = `crash-${Date.now()}`;
      await prisma.$transaction((tx) => outbox.write(tx, { eventType: 'test.crashed', aggregateType: 'Test', aggregateId, payload: { amountMinor: 450_000_00n } }));
      const row = await prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId } });
      expect(row.publishedAt).toBeNull();

      // Later, a separate worker process runs the relay.
      // Earlier suites may have left unpublished events, and batches go oldest first,
      // so drain the backlog as the relay's polling would.
      const r = relay();
      let published = 0;
      for (let n = await r.publishBatch(); n > 0; n = await r.publishBatch()) published += n;
      expect(published).toBeGreaterThanOrEqual(1);
      await r.onApplicationShutdown();

      const job = await queue.getJob(`outbox-${row.id}`);
      expect(job?.data).toMatchObject({ eventId: row.id.toString(), eventType: 'test.crashed', aggregateId, payload: { amountMinor: '45000000' } });
      expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: row.id } })).publishedAt).not.toBeNull();
    });

    it('writes nothing when the transaction rolls back', async () => {
      const aggregateId = `rollback-${Date.now()}`;
      await expect(
        prisma.$transaction(async (tx) => {
          await outbox.write(tx, { eventType: 'test.rolled-back', aggregateType: 'Test', aggregateId, payload: {} });
          throw new Error('business rule failed');
        }),
      ).rejects.toThrow('business rule failed');
      expect(await prisma.outboxEvent.count({ where: { aggregateId } })).toBe(0);
    });

    it('does not duplicate a job if the relay crashed after enqueue but before commit', async () => {
      const aggregateId = `dup-${Date.now()}`;
      await prisma.$transaction((tx) => outbox.write(tx, { eventType: 'test.dup', aggregateType: 'Test', aggregateId, payload: {} }));
      const row = await prisma.outboxEvent.findFirstOrThrow({ where: { aggregateId } });

      // Simulate the first relay enqueuing, then dying before marking the row published.
      await queue.add('test.dup', { eventId: row.id.toString() }, { jobId: `outbox-${row.id}` });

      const r = relay();
      await r.publishBatch();
      await r.onApplicationShutdown();

      const jobs = (await queue.getJobs(['waiting', 'delayed', 'active', 'completed'])).filter((j) => j.id === `outbox-${row.id}`);
      expect(jobs).toHaveLength(1);
      expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: row.id } })).publishedAt).not.toBeNull();
    });

    it('lets two relays run at once without publishing a row twice', async () => {
      const ids: bigint[] = [];
      for (let i = 0; i < 20; i++) {
        await prisma.$transaction((tx) => outbox.write(tx, { eventType: 'test.parallel', aggregateType: 'Test', aggregateId: `p-${i}`, payload: {} }));
      }
      const pending = await prisma.outboxEvent.findMany({ where: { eventType: 'test.parallel' } });
      ids.push(...pending.map((p) => p.id));

      const [a, b] = [relay(), relay()];
      const counts = await Promise.all([a.publishBatch(), b.publishBatch()]);
      await Promise.all([a.onApplicationShutdown(), b.onApplicationShutdown()]);
      expect(counts[0]! + counts[1]!).toBe(20);
      expect(await prisma.outboxEvent.count({ where: { id: { in: ids }, publishedAt: null } })).toBe(0);
    });
  });
});

// Keep the PrismaClient import referenced for type-only tooling.
export type _Client = PrismaClient;
