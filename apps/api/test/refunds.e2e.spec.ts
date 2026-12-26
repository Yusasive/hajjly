import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS, DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import Redis from 'ioredis';
import request from 'supertest';
import { PAYMENT_PROVIDER } from '../src/integrations/payments/payment.provider';
import { CohortsService } from '../src/modules/catalogue';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { MoneyWorker, PaymentsService, ReceiptsService, refundNote, RefundJobs, RefundsService } from '../src/modules/money';
import { APP_CONFIG, AppConfig, loadConfig } from '../src/platform/config/config';
import { DomainEventHandlers } from '../src/platform/outbox/domain-event-handlers';
import type { PublishedEvent } from '../src/platform/outbox/outbox.service';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { FakePaystack } from './fake-paystack';
import { Client, createTestApp, FakeOutbox, signInStaff, uniquePhone } from './helpers';
import { randomUUID } from 'node:crypto';

/** Money endpoints need an Idempotency-Key (TRD 10.1). */
const money = (c: Client, path: string, body: object = {}) => c.post(path, body, { 'idempotency-key': randomUUID() });

const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;

describe('Refunds and cohort cancellation (M6)', () => {
  const paystack = new FakePaystack();
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let refunds: RefundsService;
  let config: AppConfig;
  let worker: MoneyWorker;
  let operatorId: string;
  let seq = 0;

  beforeAll(async () => {
    await paystack.start();
    process.env.PAYSTACK_SECRET_KEY = paystack.secret;
    process.env.PAYSTACK_BASE_URL = paystack.url;
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
    refunds = app.get(RefundsService);
    config = app.get(APP_CONFIG);
    worker = new MoneyWorker(loadConfig(), app.get(PAYMENT_PROVIDER), app.get(PaymentsService), app.get(ReceiptsService), refunds, new DomainEventHandlers());
    operatorId = (await prisma.operator.create({ data: { name: 'Refund Ops', licenceNumber: 'LIC-R', contactEmail: 'r@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: 'ACCT_r' } })).id;
  });
  beforeEach(async () => {
    await redis.flushdb();
    paystack.refuseRefunds = false;
    config.REFUND_APPROVAL_THRESHOLD_MINOR = 0n;
  });
  afterAll(async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_BASE_URL;
    await app.close();
    await paystack.stop();
  });

  async function makeCohort(opts: { departureInDays?: number; minimumSize?: number; paymentDeadline?: Date } = {}) {
    const pkg = await prisma.package.create({
      data: { operatorId, name: 'Refund pkg', inclusions: [], priceMinor: 420_000_000n, serviceFeeMinor: 5_000_000n, termsMarkdown: 'x'.repeat(60), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [] },
    });
    const dep = opts.departureInDays ?? 120;
    return prisma.cohort.create({
      data: { packageId: pkg.id, title: 'Refund cohort', slug: `refund-${Date.now()}-${++seq}`, departureDate: days(dep), returnDate: days(dep + 10), capacity: 30, minimumSize: opts.minimumSize ?? 1, paymentDeadline: opts.paymentDeadline ?? days(Math.min(60, dep - 1)), status: 'OPEN' },
    });
  }

  /** A traveller with a booking. PAID ones get a successful Paystack payment that the fake knows about. */
  async function booking(cohortId: string, status: 'PAID' | 'HELD' | 'PENDING_APPROVAL' = 'PAID', method: 'PAYSTACK' | 'OFFLINE_TRANSFER' = 'PAYSTACK') {
    const user = await prisma.user.create({ data: { phone: uniquePhone(), phoneVerified: true, firstName: 'Ade', lastName: 'Ola', onboardedAt: new Date(), consents: { create: { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true } } } });
    const application = status === 'PENDING_APPROVAL' ? await prisma.application.create({ data: { cohortId, userId: user.id, answers: {} } }) : null;
    const b = await prisma.booking.create({
      data: {
        reference: `HJL-R-${Date.now().toString(36)}${++seq}`,
        userId: user.id,
        cohortId,
        applicationId: application?.id,
        status,
        packagePriceMinor: 420_000_000n,
        serviceFeeMinor: 5_000_000n,
        totalMinor: 425_000_000n,
        currency: 'NGN',
        refundScheduleSnapshot: DEFAULT_REFUND_SCHEDULE as never,
        termsVersion: 1,
        paidAt: status === 'PAID' ? new Date() : null,
        holdExpiresAt: status === 'HELD' ? days(1) : null,
      },
    });
    if (status !== 'PENDING_APPROVAL') await prisma.$executeRaw`UPDATE "Cohort" SET "seatsTaken" = "seatsTaken" + 1, "seatsPaid" = "seatsPaid" + ${status === 'PAID' ? 1 : 0}::int WHERE id = ${cohortId}::uuid`;
    let payment = null;
    if (status === 'PAID') {
      const reference = `${b.reference}-pay`;
      payment = await prisma.payment.create({ data: { bookingId: b.id, amountMinor: 425_000_000n, currency: 'NGN', method, provider: method === 'PAYSTACK' ? 'paystack' : null, providerReference: method === 'PAYSTACK' ? reference : null, status: 'SUCCESS', paidAt: new Date() } });
      if (method === 'PAYSTACK') paystack.addPaid(reference, 425_000_000);
    }
    const { accessToken } = await app.get(SessionService).issue(user);
    const get = (path: string) => request(app.getHttpServer()).get(`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip());
    return { bookingId: b.id, userId: user.id, payment, get };
  }

  /** Runs what the worker would for the outbox events of this type on this aggregate. */
  async function deliver(eventType: string, aggregateId: string, jobs: RefundJobs) {
    const events = new DomainEventHandlers();
    const local = new RefundJobs(loadConfig(), refunds, events);
    local.onModuleInit();
    const rows = await prisma.outboxEvent.findMany({ where: { eventType, aggregateId } });
    for (const row of rows) {
      const e = { eventId: row.id.toString(), eventType, aggregateType: row.aggregateType, aggregateId, payload: row.payload, occurredAt: row.createdAt.toISOString() } as PublishedEvent;
      for (const h of events.for(eventType)) await h(e);
    }
    const queued = await local.queue.getJobs(['waiting']);
    const outcomes = [];
    for (const j of queued) outcomes.push(await jobs.process(j));
    await local.queue.obliterate({ force: true });
    await local.queue.close();
    return outcomes;
  }

  let jobs: RefundJobs;
  beforeAll(() => {
    jobs = new RefundJobs(loadConfig(), refunds, new DomainEventHandlers());
  });
  afterAll(() => jobs.queue.close());

  async function webhook(body: string, signature: string) {
    const res = await request(app.getHttpServer()).post('/api/v1/webhooks/paystack').set('x-paystack-signature', signature).set('content-type', 'application/json').send(body);
    expect(res.status).toBe(200);
    return worker.processWebhook({ data: { provider: 'paystack', body: Buffer.from(body).toString('base64') } });
  }

  it('AC8: admin cancels and refunds per the schedule, a second admin approves, Paystack completes it, the traveller sees it', async () => {
    const cohort = await makeCohort({ departureInDays: 120 });
    const t = await booking(cohort.id);
    const { client: adminA, userId: adminAId } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: adminB } = await signInStaff(app, messages, { role: 'ADMIN' });

    const quote = (await adminA.get(`/staff/bookings/${t.bookingId}/refund-quote?cause=TRAVELLER`)).body;
    expect(quote).toMatchObject({ paid: { amountMinor: '425000000' }, needsSecondApproval: true, calculation: { amountMinor: '383000000', rule: { percentOfPackage: 90 } } });
    expect((await t.get(`/bookings/${t.bookingId}/refund-quote`)).body.calculation.amountMinor).toBe('383000000'); // T-12: same number

    const res = await money(adminA, `/staff/bookings/${t.bookingId}/refunds`, { cause: 'TRAVELLER', note: 'Traveller asked to cancel by phone' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ bookingStatus: 'CANCELLED', refund: { status: 'REQUESTED', amount: { amountMinor: '383000000' }, needsSecondApproval: true, cause: 'TRAVELLER' } });
    const refundId = res.body.refund.id;
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).toMatchObject({ seatsTaken: 0, seatsPaid: 0 });

    // Four-eyes: the initiator cannot approve their own refund above the threshold.
    expect((await money(adminA, `/staff/refunds/${refundId}/approve`, {})).status).toBe(403);
    const approved = await money(adminB, `/staff/refunds/${refundId}/approve`, {});
    expect(approved.body).toMatchObject({ status: 'APPROVED', initiatedBy: 'Test ADMIN', approvedBy: 'Test ADMIN' });
    expect((await prisma.refund.findUniqueOrThrow({ where: { id: refundId } })).initiatedById).toBe(adminAId);

    // The worker sends it to Paystack.
    expect(await deliver('refund.approved', refundId, jobs)).toEqual(['PROCESSING']);
    const sent = [...paystack.refunds.values()].find((r) => r.merchant_note === refundNote(refundId))!;
    expect(sent).toMatchObject({ amount: 383_000_000, status: 'pending' });
    expect((await t.get(`/bookings/${t.bookingId}/refunds`)).body).toEqual([expect.objectContaining({ status: 'PROCESSING', amount: { amountMinor: '383000000', currency: 'NGN' }, explanation: expect.stringMatching(/90% of the package price and the service fee/) })]);

    // Paystack settles; the webhook is only a hint, the status comes from Paystack.
    paystack.settleRefund(sent.id, 'processed');
    const { body, signature } = paystack.refundWebhook(sent.id);
    expect(await webhook(body, signature)).toBe('REFUND_COMPLETED');
    expect(await webhook(body, signature)).toBe('REFUND_COMPLETED'); // repeat is harmless
    const done = (await t.get(`/bookings/${t.bookingId}/refunds`)).body[0];
    expect(done).toMatchObject({ status: 'COMPLETED', completedAt: expect.any(String) });
    expect(await prisma.auditLog.count({ where: { entityId: refundId, action: { in: ['REFUND_REQUESTED', 'REFUND_APPROVED', 'REFUND_PROCESSING', 'REFUND_COMPLETED'] } } })).toBe(4);
    expect(paystack.refundCalls).toBeGreaterThanOrEqual(1);
  });

  it('a crash after Paystack accepted the refund never causes a second refund', async () => {
    const cohort = await makeCohort();
    const t = await booking(cohort.id);
    const { client: a } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: b } = await signInStaff(app, messages, { role: 'ADMIN' });
    const refundId = (await money(a, `/staff/bookings/${t.bookingId}/refunds`, { cause: 'TRAVELLER', note: 'Changed plans entirely' })).body.refund.id;
    await money(b, `/staff/refunds/${refundId}/approve`, {});

    // Simulate: the provider call went through, then the worker died before saving it.
    await app.get(PAYMENT_PROVIDER).refund({ transactionReference: t.payment!.providerReference!, amountMinor: 383_000_000n, merchantNote: refundNote(refundId), customerNote: 'x' });
    const callsBefore = paystack.refundCalls;
    expect(await refunds.execute(refundId)).toBe('PROCESSING');
    expect(await refunds.execute(refundId)).toBe('SKIPPED');
    expect(paystack.refundCalls).toBe(callsBefore); // found by its note, not sent again
    expect([...paystack.refunds.values()].filter((r) => r.merchant_note === refundNote(refundId))).toHaveLength(1);
  });

  it('AC8: a refund Paystack refuses goes to FAILED and alerts admin; retry and the stale check complete it', async () => {
    const cohort = await makeCohort();
    const t = await booking(cohort.id);
    const { client: a } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: b } = await signInStaff(app, messages, { role: 'ADMIN' });
    const refundId = (await money(a, `/staff/bookings/${t.bookingId}/refunds`, { cause: 'OPERATOR_REJECTED', note: 'Operator could not take them' }).then(async (r) => {
      expect(r.status).toBe(409); // the operator has not rejected it
      await prisma.booking.update({ where: { id: t.bookingId }, data: { operatorDecision: 'REJECTED' } });
      return money(a, `/staff/bookings/${t.bookingId}/refunds`, { cause: 'OPERATOR_REJECTED', note: 'Operator could not take them' });
    })).body.refund.id;
    await money(b, `/staff/refunds/${refundId}/approve`, {});

    paystack.refuseRefunds = true;
    expect(await refunds.execute(refundId)).toBe('FAILED');
    expect(await prisma.outboxEvent.count({ where: { eventType: 'refund.failed', aggregateId: refundId } })).toBe(1); // notifications alert admin
    expect((await b.get(`/staff/refunds?status=FAILED`)).body.map((r: { id: string }) => r.id)).toContain(refundId);

    paystack.refuseRefunds = false;
    expect((await money(b, `/staff/refunds/${refundId}/retry`, {})).body.status).toBe('APPROVED');
    expect(await refunds.execute(refundId)).toBe('PROCESSING');
    const sent = [...paystack.refunds.values()].find((r) => r.merchant_note === refundNote(refundId))!;
    expect(sent.amount).toBe(425_000_000); // operator rejection: everything back

    // No webhook arrives; the stale check finds the result.
    paystack.settleRefund(sent.id, 'processed');
    expect(await refunds.checkStaleRefunds()).toEqual({ checked: 0, settled: 0 }); // too recent
    expect((await refunds.checkStaleRefunds(new Date(Date.now() + 31 * 60_000))).settled).toBeGreaterThanOrEqual(1); // other tests may leave refunds in progress
    expect((await prisma.refund.findUniqueOrThrow({ where: { id: refundId } })).status).toBe('COMPLETED');
  });

  it('agents request but never approve; admins reject with a reason; a zero refund only cancels', async () => {
    const cohort = await makeCohort({ departureInDays: 20 }); // inside 30 days: 0% under the default schedule
    const late = await booking(cohort.id);
    const other = await booking((await makeCohort()).id);
    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });

    const zero = await money(agent, `/staff/bookings/${late.bookingId}/refunds`, { cause: 'TRAVELLER', note: 'Cancelled 20 days before' });
    expect(zero.body).toEqual({ bookingStatus: 'CANCELLED', refund: null });
    expect(await prisma.auditLog.count({ where: { action: 'REFUND_NOT_DUE', entityId: late.bookingId } })).toBe(1);

    config.REFUND_APPROVAL_THRESHOLD_MINOR = 1_000_000_000n; // even below the threshold, an agent's request needs an admin
    const requested = (await money(agent, `/staff/bookings/${other.bookingId}/refunds`, { cause: 'TRAVELLER', note: 'Family emergency' })).body.refund;
    expect(requested).toMatchObject({ status: 'REQUESTED', needsSecondApproval: false });
    expect((await money(agent, `/staff/refunds/${requested.id}/approve`, {})).status).toBe(403);
    expect((await admin.post(`/staff/refunds/${requested.id}/reject`, {})).body.error.details.fields.note).toBeDefined();
    expect((await admin.post(`/staff/refunds/${requested.id}/reject`, { note: 'Duplicate of a bank refund' })).body.status).toBe('REJECTED');
    expect((await other.get(`/bookings/${other.bookingId}/refunds`)).body).toEqual([]); // rejected refunds are not shown
    expect((await money(admin, `/staff/bookings/${other.bookingId}/refunds`, { cause: 'TRAVELLER', note: 'Again' })).status).toBe(409); // already cancelled
  });

  it('below the threshold an admin approves in one step; a visa deduction always needs a second admin', async () => {
    config.REFUND_APPROVAL_THRESHOLD_MINOR = 500_000_000n;
    const { client: a } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: b } = await signInStaff(app, messages, { role: 'ADMIN' });
    const small = await booking((await makeCohort()).id);
    expect((await money(a, `/staff/bookings/${small.bookingId}/refunds`, { cause: 'TRAVELLER', note: 'Below threshold' })).body.refund).toMatchObject({ status: 'APPROVED', needsSecondApproval: false });

    const visa = await booking((await makeCohort()).id);
    expect((await money(a, `/staff/bookings/${visa.bookingId}/refunds`, { cause: 'TRAVELLER', operatorCostsMinor: '100', note: 'x'.repeat(10) })).status).toBe(400);
    const r = (await money(a, `/staff/bookings/${visa.bookingId}/refunds`, { cause: 'VISA_REFUSED', operatorCostsMinor: '30000000', note: 'Visa refused; operator paid the visa fee' })).body.refund;
    expect(r).toMatchObject({ status: 'REQUESTED', needsSecondApproval: true, amount: { amountMinor: '390000000' }, calculation: { operatorCostsMinor: '30000000', serviceFeeRefundMinor: '0' } });
    expect((await money(a, `/staff/refunds/${r.id}/approve`, {})).status).toBe(403);
    expect((await money(b, `/staff/refunds/${r.id}/approve`, {})).body.status).toBe('APPROVED');
  });

  it('payment-issue refunds created by the system can be approved by any admin', async () => {
    const t = await booking((await makeCohort()).id);
    const refund = await prisma.refund.create({ data: { bookingId: t.bookingId, paymentId: t.payment!.id, amountMinor: 425_000_000n, reason: 'DUPLICATE_PAYMENT', calculation: { cause: 'PAYMENT_ISSUE', amountMinor: '425000000', operatorCostsMinor: null, explanation: 'x' } } });
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    expect((await admin.get(`/staff/refunds?bookingId=${t.bookingId}`)).body[0]).toMatchObject({ initiatedBy: 'Hajjly (automatic)', needsSecondApproval: false });
    expect((await money(admin, `/staff/refunds/${refund.id}/approve`, {})).body.status).toBe('APPROVED');
  });

  it('offline payments are refunded by bank transfer and recorded by an admin', async () => {
    const t = await booking((await makeCohort()).id, 'PAID', 'OFFLINE_TRANSFER');
    config.REFUND_APPROVAL_THRESHOLD_MINOR = 1_000_000_000n;
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const r = (await money(admin, `/staff/bookings/${t.bookingId}/refunds`, { cause: 'TRAVELLER', note: 'Paid by transfer originally' })).body.refund;
    expect(await refunds.execute(r.id)).toBe('MANUAL');
    const done = await admin.post(`/staff/refunds/${r.id}/complete-manually`, { bankReference: 'GTB-TRF-88812' });
    expect(done.body).toMatchObject({ status: 'COMPLETED', providerReference: 'GTB-TRF-88812' });
  });

  it('A-07: cancelling a cohort releases every seat, lets paid travellers choose, and refunds them in full, once, if they do not answer', async () => {
    const cohort = await makeCohort({ departureInDays: 10 }); // inside every schedule window: still 100%
    const paidA = await booking(cohort.id);
    const paidB = await booking(cohort.id);
    const held = await booking(cohort.id, 'HELD');
    const applicant = await booking(cohort.id, 'PENDING_APPROVAL');
    const { client: a, userId: adminA } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: b } = await signInStaff(app, messages, { role: 'ADMIN' });

    expect((await a.post(`/staff/cohorts/${cohort.id}/cancel`, { reason: 'Operator lost the hotel block' })).body.status).toBe('CANCELLED');
    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { eventType: 'cohort.cancelled', aggregateId: cohort.id } });
    expect(event.payload).toMatchObject({ actorId: adminA });

    expect(await refunds.handleCohortCancelled(cohort.id, adminA)).toEqual({ cancelled: 4, refunds: 0 });
    expect(await refunds.handleCohortCancelled(cohort.id, adminA)).toEqual({ cancelled: 0, refunds: 0 }); // redelivery changes nothing
    for (const t of [held, applicant]) expect((await prisma.booking.findUniqueOrThrow({ where: { id: t.bookingId } })).status).toBe('CANCELLED');
    for (const t of [paidA, paidB]) expect(await prisma.booking.findUniqueOrThrow({ where: { id: t.bookingId } })).toMatchObject({ status: 'TRANSFERRED', choiceDueAt: expect.any(Date) });
    expect(await refunds.refundUnanswered(new Date(Date.now() + 6 * 86_400_000))).toBe(0);
    expect(await refunds.refundUnanswered(new Date(Date.now() + 8 * 86_400_000))).toBe(2);
    expect(await refunds.refundUnanswered(new Date(Date.now() + 8 * 86_400_000))).toBe(0);
    for (const t of [paidA, paidB]) expect((await prisma.booking.findUniqueOrThrow({ where: { id: t.bookingId } })).status).toBe('CANCELLED');
    expect((await prisma.application.findFirstOrThrow({ where: { userId: applicant.userId } })).status).toBe('DECLINED');
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).toMatchObject({ seatsTaken: 0, seatsPaid: 0 });

    const list = (await b.get(`/staff/refunds?status=REQUESTED`)).body.filter((r: { bookingId: string }) => [paidA.bookingId, paidB.bookingId].includes(r.bookingId));
    expect(list).toHaveLength(2);
    for (const r of list) expect(r).toMatchObject({ amount: { amountMinor: '425000000' }, cause: 'COHORT_CANCELLED', needsSecondApproval: false }); // nobody at Hajjly asked for these, so any admin may approve

    expect((await money(b, `/staff/cohorts/${cohort.id}/refunds/approve`, {})).body).toEqual({ approved: 2, skipped: 0 });
  });

  it('TRD 5.2: confirming needs the minimum paid; the deadline confirms or cancels; departure and return move the cohort on', async () => {
    const cohorts = app.get(CohortsService);
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const small = await makeCohort({ minimumSize: 2 });
    await booking(small.id);
    const early = await admin.post(`/staff/cohorts/${small.id}/confirm`, {});
    expect(early.status).toBe(422);
    expect(early.body.error).toMatchObject({ details: { seatsPaid: 1, minimumSize: 2 } });

    const enough = await makeCohort({ minimumSize: 1, departureInDays: 90 });
    await booking(enough.id);
    const short = await makeCohort({ minimumSize: 2, departureInDays: 90 });
    await booking(short.id);
    await prisma.$executeRaw`UPDATE "Cohort" SET "paymentDeadline" = now() - interval '1 minute' WHERE id IN (${enough.id}::uuid, ${short.id}::uuid)`;
    const r1 = await cohorts.runLifecycle();
    expect(r1.confirmed).toBeGreaterThanOrEqual(1);
    expect((await prisma.cohort.findUniqueOrThrow({ where: { id: enough.id } })).status).toBe('CONFIRMED');
    const cancelled = await prisma.cohort.findUniqueOrThrow({ where: { id: short.id } });
    expect(cancelled.status).toBe('CANCELLED');
    expect((await prisma.outboxEvent.findFirstOrThrow({ where: { eventType: 'cohort.cancelled', aggregateId: short.id } })).payload).toMatchObject({ reason: 'MINIMUM_NOT_REACHED', actorId: null });

    await prisma.$executeRaw`UPDATE "Cohort" SET "departureDate" = current_date, "returnDate" = current_date + 10 WHERE id = ${enough.id}::uuid`;
    await cohorts.runLifecycle();
    expect((await prisma.cohort.findUniqueOrThrow({ where: { id: enough.id } })).status).toBe('DEPARTED');
    await prisma.$executeRaw`UPDATE "Cohort" SET "departureDate" = current_date - 15, "returnDate" = current_date - 1 WHERE id = ${enough.id}::uuid`;
    await cohorts.runLifecycle();
    expect((await prisma.cohort.findUniqueOrThrow({ where: { id: enough.id } })).status).toBe('COMPLETED');
    expect(await prisma.outboxEvent.count({ where: { eventType: 'cohort.completed', aggregateId: enough.id } })).toBe(1); // document retention starts here
  });
});
