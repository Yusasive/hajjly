import { INestApplication } from '@nestjs/common';
import { DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import Redis from 'ioredis';
import { lagosDay, ReconciliationJob, ReconciliationService } from '../src/modules/money';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { FakePaystack } from './fake-paystack';
import { createTestApp, FakeOutbox, signInStaff, uniquePhone } from './helpers';

const DAY = '2026-11-10';
const { start } = lagosDay(DAY);
const at = (hours: number) => new Date(start.getTime() + hours * 3_600_000); // hours after 00:00 Lagos

describe('Reconciliation (M6, P-07)', () => {
  const paystack = new FakePaystack();
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let reconciliation: ReconciliationService;
  let bookingId: string;
  let seq = 0;

  beforeAll(async () => {
    await paystack.start();
    process.env.PAYSTACK_SECRET_KEY = paystack.secret;
    process.env.PAYSTACK_BASE_URL = paystack.url;
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
    reconciliation = app.get(ReconciliationService);
    const op = await prisma.operator.create({ data: { name: 'Recon Ops', licenceNumber: 'LIC-RC', contactEmail: 'rc@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: 'ACCT_rc' } });
    const pkg = await prisma.package.create({ data: { operatorId: op.id, name: 'Recon pkg', inclusions: [], priceMinor: 420_000_000n, serviceFeeMinor: 5_000_000n, termsMarkdown: 'x'.repeat(60), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [] } });
    const cohort = await prisma.cohort.create({ data: { packageId: pkg.id, title: 'Recon cohort', slug: `recon-${Date.now()}`, departureDate: new Date('2027-03-01'), returnDate: new Date('2027-03-11'), capacity: 30, minimumSize: 1, paymentDeadline: new Date('2027-01-01'), status: 'OPEN' } });
    const user = await prisma.user.create({ data: { phone: uniquePhone(), firstName: 'Recon', lastName: 'Traveller' } });
    bookingId = (await prisma.booking.create({ data: { reference: `HJL-RC-${Date.now()}`, userId: user.id, cohortId: cohort.id, status: 'PAID', packagePriceMinor: 420_000_000n, serviceFeeMinor: 5_000_000n, totalMinor: 425_000_000n, currency: 'NGN', refundScheduleSnapshot: [], termsVersion: 1 } })).id;
  });
  beforeEach(async () => {
    await redis.flushdb();
    paystack.down = false;
  });
  afterAll(async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_BASE_URL;
    await app.close();
    await paystack.stop();
  });

  const ref = (label: string) => `RC-${label}-${Date.now()}-${++seq}`;
  async function ourPayment(reference: string, amount: bigint, paidAt: Date) {
    return prisma.payment.create({ data: { bookingId, amountMinor: amount, currency: 'NGN', method: 'PAYSTACK', provider: 'paystack', providerReference: reference, status: 'SUCCESS', paidAt } });
  }

  it('matches a day of transactions, refunds and settlements; a re-run does not duplicate; mismatches become work items', async () => {
    const matched = ref('ok');
    await ourPayment(matched, 425_000_000n, at(9));
    paystack.addPaid(matched, 425_000_000, at(9));

    const altered = ref('altered'); // deliberately altered: we recorded more than Paystack took
    await ourPayment(altered, 425_000_000n, at(10));
    paystack.addPaid(altered, 400_000_000, at(10));

    const theirsOnly = ref('theirs');
    paystack.addPaid(theirsOnly, 5_000_000, at(11));

    const oursOnly = ref('ours');
    await ourPayment(oursOnly, 425_000_000n, at(12));

    const nextDay = ref('nextday');
    await ourPayment(nextDay, 425_000_000n, at(25));
    paystack.addPaid(nextDay, 425_000_000, at(25));

    // A completed refund Paystack also processed in the period.
    const refundPayment = await ourPayment(ref('refunded'), 425_000_000n, at(8));
    paystack.addPaid(refundPayment.providerReference!, 425_000_000, at(8));
    paystack.refunds.set(9001, { id: 9001, reference: refundPayment.providerReference!, amount: 425_000_000, status: 'processed', merchant_note: 'x', createdAt: at(13).toISOString() });
    await prisma.refund.create({ data: { bookingId, paymentId: refundPayment.id, amountMinor: 425_000_000n, reason: 'test', calculation: {}, status: 'COMPLETED', providerReference: '9001', completedAt: at(13) } });

    paystack.settlements.push({ id: 77, total_amount: 425_000_000, status: 'success', settled_at: at(15).toISOString(), references: [matched] });
    paystack.settlements.push({ id: 78, total_amount: 5_000_000, status: 'success', settled_at: at(16).toISOString(), references: [theirsOnly] });

    const run = await reconciliation.run(DAY);
    expect(run).toMatchObject({ date: DAY, status: 'COMPLETED', matched: 4, missingInHajjly: 2, missingAtProvider: 1, amountMismatch: 1, open: 4 });
    const again = await reconciliation.run(DAY);
    expect(again.id).toBe(run.id);
    expect(await prisma.reconciliationRun.count({ where: { periodStart: start } })).toBe(1);
    expect(await prisma.reconciliationItem.count({ where: { runId: run.id } })).toBe(8);

    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    expect((await agent.get('/staff/reconciliation')).body.find((r: { id: string }) => r.id === run.id)).toMatchObject({ amountMismatch: 1 });
    const mismatch = (await agent.get(`/staff/reconciliation/${run.id}/items?result=AMOUNT_MISMATCH`)).body;
    expect(mismatch).toEqual([expect.objectContaining({ kind: 'TRANSACTION', providerReference: altered, expected: { amountMinor: '425000000', currency: 'NGN' }, actual: { amountMinor: '400000000', currency: 'NGN' }, booking: expect.objectContaining({ id: bookingId }) })]);
    const missing = (await agent.get(`/staff/reconciliation/${run.id}/items?result=MISSING_IN_HAJJLY`)).body.map((i: { kind: string; providerReference: string }) => [i.kind, i.providerReference]);
    expect(missing).toEqual(expect.arrayContaining([['TRANSACTION', theirsOnly], ['SETTLEMENT', `78:${theirsOnly}`]]));
    expect((await agent.get(`/staff/reconciliation/${run.id}/items?result=MISSING_AT_PROVIDER`)).body[0].providerReference).toBe(oursOnly);

    // Staff resolve with a note; the amounts themselves are never changed.
    expect((await agent.post(`/staff/reconciliation/items/${mismatch[0].id}/resolve`, { note: 'Checked with Paystack support' })).status).toBe(403);
    expect((await admin.post(`/staff/reconciliation/items/${mismatch[0].id}/resolve`, { note: 'no' })).status).toBe(400);
    const resolved = await admin.post(`/staff/reconciliation/items/${mismatch[0].id}/resolve`, { note: 'Paystack charged the old price; refund the difference' });
    expect(resolved.body).toMatchObject({ result: 'AMOUNT_MISMATCH', resolution: 'Paystack charged the old price; refund the difference', resolvedBy: 'Test ADMIN' });
    expect((await admin.post(`/staff/reconciliation/items/${mismatch[0].id}/resolve`, { note: 'Twice is refused' })).status).toBe(409);
    const matchedItem = (await admin.get(`/staff/reconciliation/${run.id}/items?result=MATCHED`)).body[0];
    expect((await admin.post(`/staff/reconciliation/items/${matchedItem.id}/resolve`, { note: 'Nothing to resolve' })).status).toBe(409);
    expect((await admin.get('/staff/reconciliation')).body.find((r: { id: string }) => r.id === run.id).open).toBe(3);
    expect(await prisma.payment.findFirstOrThrow({ where: { providerReference: altered } })).toMatchObject({ amountMinor: 425_000_000n }); // never auto-corrected
  });

  it('a failed run can run again for the same day, and the nightly job waits until 02:00 Lagos time', async () => {
    paystack.down = true;
    const failed = await reconciliation.run('2026-11-11');
    expect(failed).toMatchObject({ status: 'FAILED', error: expect.stringMatching(/Paystack/) });
    paystack.down = false;
    const retried = await reconciliation.run('2026-11-11');
    expect(retried).toMatchObject({ id: failed.id, status: 'COMPLETED', error: null });

    const job = new ReconciliationJob(reconciliation);
    await job.tick(new Date('2026-11-13T00:30:00Z')); // 01:30 in Lagos: too early
    expect(await prisma.reconciliationRun.count({ where: { periodStart: lagosDay('2026-11-12').start } })).toBe(0);
    await job.tick(new Date('2026-11-13T01:30:00Z')); // 02:30 in Lagos
    expect(await prisma.reconciliationRun.findFirstOrThrow({ where: { periodStart: lagosDay('2026-11-12').start } })).toMatchObject({ status: 'COMPLETED' });

    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    expect((await admin.post('/staff/reconciliation/run', { date: '2026-11-12' })).body.status).toBe('COMPLETED');
    expect(await prisma.reconciliationRun.count({ where: { periodStart: lagosDay('2026-11-12').start } })).toBe(1);
  });
});
