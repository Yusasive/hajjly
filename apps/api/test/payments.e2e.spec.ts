import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS, DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import request from 'supertest';
import { BookingsService } from '../src/modules/booking';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { MoneyWorker, RefundsService, PaymentsService, ReceiptsService } from '../src/modules/money';
import { PAYMENT_PROVIDER } from '../src/integrations/payments/payment.provider';
import { loadConfig } from '../src/platform/config/config';
import { DomainEventHandlers } from '../src/platform/outbox/domain-event-handlers';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { bullConnection, QUEUES } from '../src/platform/queues/queues';
import { createTestApp, FakeOutbox, MemoryStorage, signInStaff, uniquePhone } from './helpers';
import { FakePaystack } from './fake-paystack';

const minutes = (n: number) => new Date(Date.now() + n * 60_000);
const days = (n: number) => minutes(n * 1440);
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;
let keySeq = 0;
const idemKey = () => `test-key-${Date.now()}-${++keySeq}`;

describe('Payments (M4)', () => {
  const paystack = new FakePaystack();
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let storage: MemoryStorage;
  let prisma: PrismaService;
  let worker: MoneyWorker;
  let webhookQueue: Queue;
  let operatorId: string;

  beforeAll(async () => {
    await paystack.start();
    process.env.PAYSTACK_SECRET_KEY = paystack.secret;
    process.env.PAYSTACK_BASE_URL = paystack.url;
    ({ app, messages, redis, storage } = await createTestApp());
    prisma = app.get(PrismaService);
    worker = new MoneyWorker(loadConfig(), app.get(PAYMENT_PROVIDER), app.get(PaymentsService), app.get(ReceiptsService), app.get(RefundsService), new DomainEventHandlers());
    webhookQueue = new Queue(QUEUES.PAYMENT_WEBHOOKS, { connection: bullConnection(loadConfig().REDIS_URL) });
    operatorId = (await prisma.operator.create({ data: { name: 'Pay Ops Ltd', licenceNumber: 'LIC-P', contactEmail: 'p@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: 'ACCT_payops' } })).id;
  });
  beforeEach(async () => {
    await redis.flushdb();
    paystack.down = false;
  });
  afterAll(async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_BASE_URL;
    await webhookQueue.close();
    await app.close();
    await paystack.stop();
  });

  async function makeCohort(capacity = 30) {
    const pkg = await prisma.package.create({
      data: { operatorId, name: 'Pay package', inclusions: [], priceMinor: 420_000_000n, serviceFeeMinor: 5_000_000n, termsMarkdown: '## Terms\n\nPay package terms. '.padEnd(80, 'x'), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [{ type: 'PASSPORT', label: 'Passport', required: true }] },
    });
    return prisma.cohort.create({
      data: { packageId: pkg.id, title: 'Pay cohort', slug: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, departureDate: days(120), returnDate: days(130), capacity, minimumSize: 1, paymentDeadline: days(60), status: 'OPEN' },
    });
  }

  async function traveller(email?: string) {
    const user = await prisma.user.create({
      data: { phone: uniquePhone(), email, phoneVerified: true, firstName: 'Aisha', lastName: 'Bello', onboardedAt: new Date(), consents: { create: { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true } } },
    });
    const { accessToken } = await app.get(SessionService).issue(user);
    const srv = () => app.getHttpServer();
    return {
      userId: user.id,
      post: (path: string, body: object = {}, headers: Record<string, string> = {}) => request(srv()).post(`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip()).set(headers).send(body),
      get: (path: string) => request(srv()).get(`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip()),
    };
  }

  /** Reserve, accept terms, start a payment. Returns the booking and Paystack reference. */
  async function heldAndStarted(email = 'aisha@example.com', cohortCapacity = 30) {
    const cohort = await makeCohort(cohortCapacity);
    const t = await traveller();
    const booking = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    await t.post(`/bookings/${booking.id}/accept-terms`, { termsVersion: booking.termsVersion });
    const start = await t.post(`/bookings/${booking.id}/payments`, { email }, { 'idempotency-key': idemKey() });
    expect(start.status).toBe(201);
    return { t, cohort, booking, reference: start.body.reference as string };
  }

  const sendWebhook = (body: string, signature: string) =>
    request(app.getHttpServer()).post('/api/v1/webhooks/paystack').set('content-type', 'application/json').set('x-paystack-signature', signature).send(body);

  it('pays a held seat end to end: terms, idempotent start, split settlement, webhook, receipt', async () => {
    const cohort = await makeCohort();
    const t = await traveller(); // signed up by phone: no email on file
    const booking = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    expect(booking.termsMarkdown).toContain('Pay package terms');

    // PRD 7.1 rule 5: terms first, and the exact version.
    const key = idemKey();
    expect((await t.post(`/bookings/${booking.id}/payments`, { email: 'aisha@example.com' }, { 'idempotency-key': key })).body.error.code).toBe('TERMS_NOT_ACCEPTED');
    expect((await t.post(`/bookings/${booking.id}/accept-terms`, { termsVersion: 99 })).body.error.code).toBe('TERMS_NOT_ACCEPTED');
    expect((await t.post(`/bookings/${booking.id}/accept-terms`, { termsVersion: booking.termsVersion })).body.termsAcceptedAt).toBeTruthy();

    // TRD 10.1: Idempotency-Key required; an email is required for phone-only travellers.
    expect((await t.post(`/bookings/${booking.id}/payments`, {})).status).toBe(400);
    const noEmail = await t.post(`/bookings/${booking.id}/payments`, {}, { 'idempotency-key': idemKey() });
    expect(noEmail.body.error.details.fields.email).toBeDefined();

    const start = await t.post(`/bookings/${booking.id}/payments`, { email: 'Aisha@Example.com' }, { 'idempotency-key': key });
    expect(start.status).toBe(201);
    expect(start.body.authorizationUrl).toMatch(/^https:\/\/checkout\.paystack\.test\//);
    const ref = start.body.reference;

    // Same key and body: the stored response is replayed and no second checkout is created.
    const replay = await t.post(`/bookings/${booking.id}/payments`, { email: 'Aisha@Example.com' }, { 'idempotency-key': key });
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body).toEqual(start.body);
    expect((await t.post(`/bookings/${booking.id}/payments`, { email: 'other@example.com' }, { 'idempotency-key': key })).body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await prisma.payment.count({ where: { bookingId: booking.id } })).toBe(1);

    // TRD 7.2: total to the operator's subaccount, flat service fee to Hajjly, Paystack's own charge on top at cost.
    expect(paystack.txns.get(ref)).toMatchObject({ amount: 425_200_000, subaccount: 'ACCT_payops', transaction_charge: 5_200_000, bearer: 'account', email: 'aisha@example.com', callback_url: `http://localhost:3000/bookings/${booking.id}` });

    // Customer pays; Paystack calls the webhook. Bad signatures are rejected; duplicates collapse to one job.
    paystack.pay(ref);
    const hook = paystack.webhook(ref);
    expect((await sendWebhook(hook.body, 'f'.repeat(128))).status).toBe(401);
    expect((await sendWebhook(hook.body, paystack.webhook(ref, 'sk_test_wrong').signature)).status).toBe(401);
    expect((await sendWebhook(hook.body, hook.signature)).status).toBe(200);
    expect((await sendWebhook(hook.body, hook.signature)).status).toBe(200);
    const jobs = (await webhookQueue.getJobs(['waiting', 'delayed'])).filter((j) => Buffer.from(j.data.body, 'base64').toString().includes(ref));
    expect(jobs).toHaveLength(1);

    expect(await worker.processWebhook(jobs[0]!)).toBe('PAID');
    expect(await worker.processWebhook(jobs[0]!)).toBe('ALREADY_APPLIED'); // redelivered

    const paid = (await t.get(`/bookings/${booking.id}`)).body;
    expect(paid).toMatchObject({ status: 'PAID', nextAction: 'Seat confirmed. Upload your documents.' });
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).toMatchObject({ seatsTaken: 1, seatsPaid: 1 });
    const payment = await prisma.payment.findFirstOrThrow({ where: { providerReference: ref } });
    expect(payment).toMatchObject({ status: 'SUCCESS', receiptNumber: expect.stringMatching(/^HJL-RCT-\d{4}-\d{6}$/), amountMinor: 425_000_000n, chargeMinor: 200_000n, operatorShareMinor: 420_000_000n, hajjlyFeeMinor: 5_000_000n });

    // Receipt: rendered from the payment.succeeded event, stored, emailed with the PDF attached.
    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { eventType: 'payment.succeeded', aggregateId: payment.id } });
    const key2 = await app.get(ReceiptsService).generate((event.payload as { paymentId: string }).paymentId);
    const pdf = storage.objects.get(`receipts/${key2}`)!;
    expect(pdf.contentType).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    const mail = messages.email.find((m) => m.to === 'aisha@example.com' && m.subject.includes(payment.receiptNumber!));
    expect(mail?.attachments?.[0]?.filename).toBe(`${payment.receiptNumber}.pdf`);
    expect(await app.get(ReceiptsService).generate(payment.id)).toBe(key2); // idempotent: no second email
    expect(messages.email.filter((m) => m.subject.includes(payment.receiptNumber!))).toHaveLength(1);

    const link = await t.get(`/bookings/${booking.id}/receipt`);
    expect(link.body).toMatchObject({ receiptNumber: payment.receiptNumber, expiresInSeconds: 60 });
    expect((await t.get(`/bookings/${booking.id}`)).body.receiptAvailable).toBe(true);
  });

  it('refuses a new checkout with under 10 minutes left on the hold', async () => {
    const cohort = await makeCohort();
    const t = await traveller('late@example.com');
    const booking = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    await t.post(`/bookings/${booking.id}/accept-terms`, { termsVersion: booking.termsVersion });
    await prisma.booking.update({ where: { id: booking.id }, data: { holdExpiresAt: minutes(9) } });
    const res = await t.post(`/bookings/${booking.id}/payments`, {}, { 'idempotency-key': idemKey() });
    expect(res.body.error.code).toBe('PAYMENT_WINDOW_TOO_SHORT');
    expect(await prisma.payment.count({ where: { bookingId: booking.id } })).toBe(0);
  });

  it('callback verify first, webhook later (out of order): one effect', async () => {
    const { t, booking, reference } = await heldAndStarted();
    paystack.pay(reference);
    const viaCallback = await t.post(`/bookings/${booking.id}/payments/verify`, { reference });
    expect(viaCallback.body.status).toBe('PAID');
    const hook = paystack.webhook(reference);
    await sendWebhook(hook.body, hook.signature);
    const job = (await webhookQueue.getJobs(['waiting'])).find((j) => Buffer.from(j.data.body, 'base64').toString().includes(reference))!;
    expect(await worker.processWebhook(job)).toBe('ALREADY_APPLIED');
    expect(await prisma.auditLog.count({ where: { action: 'BOOKING_PAID', entityId: booking.id } })).toBe(1);
  });

  it('with webhooks lost, the stale check marks the booking paid; unpaid ones are abandoned after 24h', async () => {
    const paidOne = await heldAndStarted();
    const unpaid = await heldAndStarted();
    paystack.pay(paidOne.reference); // webhook never arrives
    await prisma.payment.updateMany({ where: { providerReference: paidOne.reference }, data: { createdAt: minutes(-11) } });
    await prisma.payment.updateMany({ where: { providerReference: unpaid.reference }, data: { createdAt: minutes(-25 * 60) } });

    const result = await app.get(PaymentsService).checkStalePayments();
    expect(result).toMatchObject({ paid: 1, abandoned: 1 });
    expect((await paidOne.t.get(`/bookings/${paidOne.booking.id}`)).body.status).toBe('PAID');
    expect((await prisma.payment.findFirstOrThrow({ where: { providerReference: unpaid.reference } })).status).toBe('ABANDONED');

    // A payment only 5 minutes old is left alone.
    const fresh = await heldAndStarted();
    paystack.pay(fresh.reference);
    await app.get(PaymentsService).checkStalePayments();
    expect((await fresh.t.get(`/bookings/${fresh.booking.id}`)).body.status).toBe('HELD');
  });

  it('TRD 6.3: paid just after expiry re-claims a free seat; with no seat it is cancelled and fully refunded', async () => {
    const svc = app.get(BookingsService);
    const free = await heldAndStarted('a@example.com', 2);
    await prisma.booking.update({ where: { id: free.booking.id }, data: { holdExpiresAt: minutes(-1) } });
    await svc.expireHold(free.booking.id);
    paystack.pay(free.reference);
    expect(await app.get(PaymentsService).verifyByReference(free.reference)).toBe('PAID');
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: free.cohort.id } })).toMatchObject({ seatsTaken: 1, seatsPaid: 1 });

    const taken = await heldAndStarted('b@example.com', 1);
    await prisma.booking.update({ where: { id: taken.booking.id }, data: { holdExpiresAt: minutes(-1) } });
    await svc.expireHold(taken.booking.id);
    const other = await traveller();
    expect((await other.post(`/cohorts/${taken.cohort.id}/reservations`)).status).toBe(201); // someone takes the last seat
    paystack.pay(taken.reference);
    expect(await app.get(PaymentsService).verifyByReference(taken.reference)).toBe('REFUND_REQUIRED');

    const cancelled = await prisma.booking.findUniqueOrThrow({ where: { id: taken.booking.id } });
    expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelReason: 'PAID_AFTER_EXPIRY_NO_SEAT' });
    const refund = await prisma.refund.findFirstOrThrow({ where: { bookingId: taken.booking.id } });
    expect(refund).toMatchObject({ status: 'REQUESTED', amountMinor: 425_000_000n, reason: 'PAID_AFTER_EXPIRY_NO_SEAT', initiatedById: null });
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: taken.cohort.id } })).toMatchObject({ seatsTaken: 1, seatsPaid: 0 });
  });

  it('never marks paid on a wrong amount, refunds a duplicate payment, ignores unknown references', async () => {
    const wrong = await heldAndStarted();
    paystack.pay(wrong.reference, 100);
    expect(await app.get(PaymentsService).verifyByReference(wrong.reference)).toBe('AMOUNT_MISMATCH');
    expect((await wrong.t.get(`/bookings/${wrong.booking.id}`)).body.status).toBe('HELD');

    // Two checkouts for one booking, both paid: the second is refunded in full.
    const first = await heldAndStarted();
    const second = await first.t.post(`/bookings/${first.booking.id}/payments`, { email: 'aisha@example.com' }, { 'idempotency-key': idemKey() });
    paystack.pay(first.reference);
    paystack.pay(second.body.reference);
    expect(await app.get(PaymentsService).verifyByReference(first.reference)).toBe('PAID');
    expect(await app.get(PaymentsService).verifyByReference(second.body.reference)).toBe('REFUND_REQUIRED');
    expect(await prisma.refund.count({ where: { bookingId: first.booking.id, reason: 'DUPLICATE_PAYMENT' } })).toBe(1);

    expect(await app.get(PaymentsService).applyVerified({ reference: 'NOT-OURS-123', status: 'success', amountMinor: 1n, currency: 'NGN', paidAt: null, channel: null, feesMinor: null, raw: {} })).toBe('UNKNOWN_REFERENCE');
  });

  it('marks the payment failed and answers 502 when Paystack is down at checkout', async () => {
    const cohort = await makeCohort();
    const t = await traveller('down@example.com');
    const booking = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    await t.post(`/bookings/${booking.id}/accept-terms`, { termsVersion: booking.termsVersion });
    paystack.down = true;
    const res = await t.post(`/bookings/${booking.id}/payments`, {}, { 'idempotency-key': idemKey() });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('PROVIDER_ERROR');
    expect((await prisma.payment.findFirstOrThrow({ where: { bookingId: booking.id } })).status).toBe('FAILED');
  });

  it('P-05: admins record offline payments only for the exact total, with proof', async () => {
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const cohort = await makeCohort();
    const t = await traveller();
    const booking = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    const proof = Buffer.from('%PDF-1.4 fake bank slip');
    const post = (client: typeof admin, fields: Record<string, string>, withProof = true) => {
      let r = client.agent.post(`/api/v1/staff/bookings/${booking.id}/offline-payments`).set('x-forwarded-for', client.ip).set('x-csrf-token', client.csrf);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return withProof ? r.attach('proof', proof, { filename: 'slip.pdf', contentType: 'application/pdf' }) : r;
    };
    const fields = { amountMinor: '425000000', paidAt: '2026-12-01', bankReference: 'GTB-TRF-0091' };

    expect((await post(agent, fields)).status).toBe(403);
    expect((await post(admin, { ...fields, amountMinor: '400000000' })).status).toBe(422);
    expect((await post(admin, fields, false)).status).toBe(400);

    const ok = await post(admin, fields);
    expect(ok.status).toBe(201);
    expect(ok.body.receiptNumber).toMatch(/^HJL-RCT-/);
    expect((await t.get(`/bookings/${booking.id}`)).body.status).toBe('PAID');
    const p = await prisma.payment.findFirstOrThrow({ where: { bookingId: booking.id } });
    expect(p).toMatchObject({ method: 'OFFLINE_TRANSFER', status: 'SUCCESS', operatorShareMinor: 425_000_000n });
    expect(storage.objects.has(`documents/${p.proofFileKey}`)).toBe(true);
    expect((await post(admin, fields)).status).toBe(409); // already paid
  });

  it('creates an operator subaccount only after the admin confirms the resolved account name', async () => {
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const op = await prisma.operator.create({ data: { name: 'Sample Travels Limited', licenceNumber: 'LIC-S', contactEmail: 's@x.example', contactPhone: '+2348030000000' } });
    expect((await admin.get('/staff/banks')).body).toContainEqual({ name: 'Guaranty Trust Bank', code: '058' });
    expect((await admin.get('/staff/banks/resolve?bankCode=058&accountNumber=0123456789')).body).toEqual({ accountName: 'SAMPLE TRAVELS LIMITED' });
    expect((await admin.post(`/staff/operators/${op.id}/subaccount`, { bankCode: '058', accountNumber: '0123456789', confirmedAccountName: 'Someone Else' })).status).toBe(422);
    const created = await admin.post(`/staff/operators/${op.id}/subaccount`, { bankCode: '058', accountNumber: '0123456789', confirmedAccountName: 'Sample Travels Limited' });
    expect(created.body.paystackSubaccount).toMatch(/^ACCT_fake/);
    expect(paystack.subaccounts.at(-1)).toMatchObject({ business_name: 'Sample Travels Limited', settlement_bank: '058', percentage_charge: 0 });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'OPERATOR_SUBACCOUNT_CREATED', entityId: op.id } });
    expect(JSON.stringify(audit.after)).not.toContain('0123456789'); // only the last 4 digits are kept
  });
});
