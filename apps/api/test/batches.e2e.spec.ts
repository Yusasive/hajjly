import { INestApplication } from '@nestjs/common';
import { DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import Redis from 'ioredis';
import request from 'supertest';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, createTestApp, FakeOutbox, signInStaff } from './helpers';

/** The month `n` months from now, and dates around it. */
const month = (n: number) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)).toISOString().slice(0, 7); };
const deadline = (date: string) => new Date(`${date}T23:59:00+01:00`).toISOString();

describe('Batches', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let admin: Client;
  let packageId: string;

  const travel = month(8);
  const lastPayment = `${month(6)}-14`;
  const cohortBody = (over: Record<string, unknown> = {}) => ({ packageId, title: 'Batch cohort', departureDate: `${travel}-14`, returnDate: `${travel}-25`, capacity: 20, minimumSize: 5, ...over });

  beforeAll(async () => {
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
    await redis.flushdb();
    ({ client: admin } = await signInStaff(app, messages, { role: 'ADMIN' }));
    const op = await prisma.operator.create({ data: { name: 'Batch Ops', licenceNumber: `B-${Date.now()}`, contactEmail: 'b@example.test', contactPhone: '+2348030000009', status: 'ACTIVE', paystackSubaccount: 'ACCT_batch' } });
    const pkg = await prisma.package.create({
      data: { operatorId: op.id, name: 'Batch package', inclusions: [], priceMinor: 100_00n, serviceFeeMinor: 10_00n, termsMarkdown: 'x'.repeat(60), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [{ type: 'PASSPORT', label: 'Passport', required: true }] },
    });
    packageId = pkg.id;
  });
  afterAll(() => app.close());

  it('one date rules every cohort in the batch', async () => {
    const batch = await admin.post('/staff/batches', { name: 'Batch A', month: travel, finalPaymentDate: lastPayment });
    expect(batch.status).toBe(201);
    expect(batch.body).toMatchObject({ month: travel, finalPaymentDate: lastPayment });
    const id = batch.body.id as string;

    // The batch wins over any deadline sent with the cohort.
    const made = await admin.post('/staff/cohorts', cohortBody({ batchId: id, paymentDeadline: deadline(`${month(3)}-01`) }));
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ batch: { id, name: 'Batch A' }, paymentDeadline: deadline(lastPayment) });

    // A draft moves with the batch in either direction.
    const earlier = `${month(6)}-10`;
    expect((await admin.patch(`/staff/batches/${id}`, { finalPaymentDate: earlier })).status).toBe(200);
    expect((await admin.get(`/staff/cohorts/${made.body.id}`)).body.paymentDeadline).toBe(deadline(earlier));

    // Published: later is fine, earlier is not, and nothing changes when refused.
    expect((await admin.post(`/staff/cohorts/${made.body.id}/publish`)).status).toBe(200);
    expect((await admin.patch(`/staff/batches/${id}`, { finalPaymentDate: `${month(6)}-05` })).status).toBe(409);
    expect((await admin.patch(`/staff/batches/${id}`, { finalPaymentDate: lastPayment })).status).toBe(200);
    expect((await admin.get(`/staff/cohorts/${made.body.id}`)).body.paymentDeadline).toBe(deadline(lastPayment));

    // Travellers can filter by batch.
    const found = await request(app.getHttpServer()).get(`/api/v1/cohorts?batch=${id}`);
    expect(found.body.items.map((c: { id: string }) => c.id)).toEqual([made.body.id]);
    expect((await admin.get('/staff/batches')).body.find((b: { id: string }) => b.id === id)).toMatchObject({ cohorts: 1, published: 1 });

    // A batch in use keeps its month and cannot be deleted.
    expect((await admin.patch(`/staff/batches/${id}`, { month: month(9) })).status).toBe(409);
    expect((await admin.delete(`/staff/batches/${id}`)).status).toBe(409);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: { startsWith: 'BATCH_' } } })).toBe(3);
  });

  it('refuses dates and cohorts that do not fit', async () => {
    const m = month(10);
    expect((await admin.post('/staff/batches', { name: 'Late', month: m, finalPaymentDate: `${m}-01` })).status).toBe(400);
    expect((await admin.post('/staff/batches', { name: 'Past', month: m, finalPaymentDate: '2020-01-01' })).status).toBe(400);
    expect((await admin.post('/staff/batches', { name: 'Same month', month: travel, finalPaymentDate: lastPayment })).status).toBe(409);

    const b = await admin.post('/staff/batches', { name: 'Batch B', month: m, finalPaymentDate: `${month(8)}-01` });
    const wrongMonth = await admin.post('/staff/cohorts', cohortBody({ batchId: b.body.id }));
    expect(wrongMonth.status).toBe(400);
    expect(wrongMonth.body.error.details.fields.departureDate[0]).toContain('Batch B');

    // Outside the batches a cohort still needs its own deadline.
    expect((await admin.post('/staff/cohorts', cohortBody())).status).toBe(400);
    const own = await admin.post('/staff/cohorts', cohortBody({ paymentDeadline: deadline(lastPayment) }));
    expect(own.body.batch).toBeNull();

    // A draft can leave a batch and keeps its deadline.
    const joined = await admin.patch(`/staff/cohorts/${own.body.id}`, { batchId: b.body.id, departureDate: `${m}-02`, returnDate: `${m}-12` });
    expect(joined.body.batch.name).toBe('Batch B');
    expect((await admin.patch(`/staff/cohorts/${own.body.id}`, { departureDate: `${month(11)}-02`, returnDate: `${month(11)}-12` })).status).toBe(400);
    expect((await admin.patch(`/staff/cohorts/${own.body.id}`, { batchId: null })).body).toMatchObject({ batch: null, paymentDeadline: joined.body.paymentDeadline });
    expect((await admin.delete(`/staff/batches/${b.body.id}`)).status).toBe(204);
  });

  it('agents look but do not touch, and the public sees only batches still open for payment', async () => {
    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    expect((await agent.get('/staff/batches')).status).toBe(200);
    expect((await agent.post('/staff/batches', { name: 'Nope', month: month(12), finalPaymentDate: lastPayment })).status).toBe(403);

    await prisma.batch.create({ data: { name: 'Closed', month: '2020-08', finalPaymentAt: new Date('2020-06-14') } });
    const list = await request(app.getHttpServer()).get('/api/v1/batches');
    expect(list.status).toBe(200);
    expect(list.body.map((b: { name: string }) => b.name)).toEqual(['Batch A']);
  });
});
