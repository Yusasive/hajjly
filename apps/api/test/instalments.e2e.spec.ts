import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS, DEFAULT_REFUND_SCHEDULE, transactionCharge, type BookingView, type MoveOption } from '@hajjly/shared';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { PlanSweeper } from '../src/modules/booking';
import { MovesService, PlansService } from '../src/modules/booking';
import { NotificationRules } from '../src/modules/engagement/notification-rules';
import { DocumentsService } from '../src/modules/fulfilment';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { PaymentsService, ReceiptsService, RefundsService } from '../src/modules/money';
import type { PublishedEvent } from '../src/platform/outbox/outbox.service';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { FakePaystack } from './fake-paystack';
import { createTestApp, FakeOutbox, signInStaff, totpNow, uniqueEmail } from './helpers';

const DAY = 86_400_000;
const days = (n: number) => new Date(Date.now() + n * DAY);
const lagos = (d: Date) => new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10);
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;

describe('Instalments, missed payments and the traveller account', () => {
  const paystack = new FakePaystack();
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let sweeper: PlanSweeper;
  let operatorId: string;
  let otherOperatorId: string;
  let seq = 0;

  beforeAll(async () => {
    await paystack.start();
    process.env.PAYSTACK_SECRET_KEY = paystack.secret;
    process.env.PAYSTACK_BASE_URL = paystack.url;
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
    sweeper = new PlanSweeper(app.get(PlansService), app.get(MovesService));
    const operator = (name: string) => prisma.operator.create({ data: { name, licenceNumber: name, contactEmail: 'i@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: `ACCT_${name}` } });
    operatorId = (await operator('Alpha')).id;
    otherOperatorId = (await operator('Beta')).id;
  });
  beforeEach(() => redis.flushdb());
  afterAll(async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_BASE_URL;
    await app.close();
    await paystack.stop();
  });

  /** ₦3,600,000 all in, unless told otherwise. Each test uses its own community so trips do not mix. */
  async function trip(tag: string, inDays: number, opts: { priceMinor?: bigint; capacity?: number; operator?: string; access?: 'OPEN' | 'APPLICATION'; deadlineIn?: number } = {}) {
    const pkg = await prisma.package.create({
      data: { operatorId: opts.operator ?? operatorId, name: 'Plan package', inclusions: [], priceMinor: opts.priceMinor ?? 355_000_000n, serviceFeeMinor: 5_000_000n, termsMarkdown: 'Terms '.repeat(20), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [{ type: 'PASSPORT', label: 'International passport', required: true }] },
    });
    return prisma.cohort.create({
      data: { packageId: pkg.id, title: `${tag} in ${inDays}`, slug: `plan-${Date.now()}-${++seq}`, communityTag: tag, access: opts.access ?? 'OPEN', departureDate: days(inDays), returnDate: days(inDays + 11), capacity: opts.capacity ?? 20, minimumSize: 1, paymentDeadline: days(opts.deadlineIn ?? inDays - 60), status: 'OPEN' },
    });
  }

  async function traveller() {
    const user = await prisma.user.create({
      data: { email: uniqueEmail('plan'), emailVerified: true, firstName: 'Aisha', lastName: 'Bello', onboardedAt: new Date(), consents: { create: { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true } } },
    });
    const { accessToken } = await app.get(SessionService).issue(user);
    const call = (method: 'get' | 'post', path: string, body?: object) => {
      const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip()).set('idempotency-key', randomUUID());
      return body ? r.send(body) : r;
    };
    return { user, get: (p: string) => call('get', p), post: (p: string, b: object = {}) => call('post', p, b) };
  }
  type T = Awaited<ReturnType<typeof traveller>>;

  async function pay(t: T, bookingId: string, which: 'NEXT' | 'ALL' = 'NEXT') {
    const start = await t.post(`/bookings/${bookingId}/payments`, { pay: which });
    expect(start.status).toBe(201);
    paystack.pay(start.body.reference);
    expect(await app.get(PaymentsService).verifyByReference(start.body.reference)).toBe('PAID');
    return start.body.reference as string;
  }

  /** Books, picks a plan and makes the first payment. */
  async function onPlan(cohortId: string, plan: object, t?: T) {
    t ??= await traveller();
    const held = (await t.post(`/cohorts/${cohortId}/reservations`)).body as BookingView;
    const accepted = await t.post(`/bookings/${held.id}/accept-terms`, { termsVersion: held.termsVersion, plan });
    expect(accepted.status).toBe(200);
    await pay(t, held.id);
    const view = (await t.get(`/bookings/${held.id}`)).body as BookingView;
    return { t, view, id: held.id };
  }

  /** The next payment date passed two hours ago. */
  const missNext = async (bookingId: string) => {
    const next = await prisma.instalment.findFirstOrThrow({ where: { bookingId, paidAt: null }, orderBy: { sequence: 'asc' } });
    await prisma.instalment.update({ where: { id: next.id }, data: { dueAt: new Date(Date.now() - 2 * 3_600_000) } });
    await prisma.payment.updateMany({ where: { bookingId, status: 'INITIATED' }, data: { createdAt: days(-1) } });
  };
  const noticesFor = async (eventType: string, aggregateId: string) => {
    const rows = await prisma.outboxEvent.findMany({ where: { eventType, aggregateId } });
    const out = [];
    for (const r of rows) out.push(...(await app.get(NotificationRules).plan({ eventId: String(r.id), eventType, aggregateType: r.aggregateType, aggregateId, payload: r.payload, occurredAt: r.createdAt.toISOString() } as PublishedEvent)));
    return out;
  };

  it('pays by instalments: seat confirmed on the first, split and charge on each, receipts for all, fully paid at the end', async () => {
    const c = await trip('Tech', 200);
    const { t, view, id } = await onPlan(c.id, { payments: 6 });
    expect(view.status).toBe('PAID');
    expect(view.fullyPaidAt).toBeNull();
    expect(view.plan.instalments).toHaveLength(6);
    expect(view.plan.instalments.map((i) => Number(i.amount.amountMinor))).toEqual(Array(6).fill(60_000_000));
    expect(view.plan.instalments.at(-1)!.dueDate).toBe(lagos(c.paymentDeadline));
    expect(view.plan).toMatchObject({ paid: { amountMinor: '60000000' }, left: { amountMinor: '300000000' } });

    // The operator is paid as each instalment lands; Hajjly's fee follows in proportion and adds up exactly.
    const first = await prisma.payment.findFirstOrThrow({ where: { bookingId: id } });
    expect(first).toMatchObject({ amountMinor: 60_000_000n, chargeMinor: 200_000n, hajjlyFeeMinor: 833_333n, operatorShareMinor: 59_166_667n });
    expect(paystack.txns.get(first.providerReference!)).toMatchObject({ amount: 60_200_000, transaction_charge: 1_033_333 });

    await pay(t, id);
    await pay(t, id, 'ALL');
    const done = (await t.get(`/bookings/${id}`)).body as BookingView;
    expect(done.plan.left.amountMinor).toBe('0');
    expect(done.fullyPaidAt).toBeTruthy();
    expect(done.payments).toHaveLength(3);
    const sums = await prisma.payment.aggregate({ where: { bookingId: id, status: 'SUCCESS' }, _sum: { amountMinor: true, hajjlyFeeMinor: true, operatorShareMinor: true } });
    expect(sums._sum).toEqual({ amountMinor: 360_000_000n, hajjlyFeeMinor: 5_000_000n, operatorShareMinor: 355_000_000n });
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ seatsTaken: 1, seatsPaid: 1 });
    expect((await t.post(`/bookings/${id}/payments`)).status).toBe(409);

    for (const p of done.payments) await app.get(ReceiptsService).generate(p.id);
    const oldest = done.payments.at(-1)!;
    expect((await t.get(`/bookings/${id}/receipt?payment=${oldest.id}`)).body.receiptNumber).toBe(oldest.receiptNumber);
    const mails = messages.email.filter((m) => m.to === t.user.email && m.subject.includes('receipt'));
    expect(mails.map((m) => /seat is confirmed|next payment|fully paid/i.exec(m.text)?.[0].toLowerCase()).sort()).toEqual(['fully paid', 'next payment', 'seat is confirmed']);
    const stranger = await traveller();
    expect((await stranger.get(`/bookings/${id}/receipt?payment=${oldest.id}`)).status).toBe(404);
  });

  it('keeps every kobo right when the plan changes mid-checkout or two checkouts overlap', async () => {
    const c = await trip('Doctors', 200);
    const t = await traveller();
    const held = (await t.post(`/cohorts/${c.id}/reservations`)).body as BookingView;
    const accept = (plan: object) => t.post(`/bookings/${held.id}/accept-terms`, { termsVersion: held.termsVersion, plan });
    await accept({ payments: 6 });
    const start = (await t.post(`/bookings/${held.id}/payments`)).body.reference;
    await accept({ payments: 1 }); // changes their mind, then finishes the first checkout
    paystack.pay(start);
    expect(await app.get(PaymentsService).verifyByReference(start)).toBe('PAID');
    let b = (await t.get(`/bookings/${held.id}`)).body as BookingView;
    expect(b.plan.instalments.map((i) => [i.amount.amountMinor, !!i.paidAt])).toEqual([['60000000', true], ['300000000', false]]);
    expect(b.plan.instalments[1]!.dueDate).toBe(lagos(c.paymentDeadline)); // not due at once

    const one = (await t.post(`/bookings/${held.id}/payments`, { pay: 'ALL' })).body.reference;
    const two = (await t.post(`/bookings/${held.id}/payments`, { pay: 'ALL' })).body.reference;
    paystack.pay(one);
    paystack.pay(two);
    await app.get(PaymentsService).verifyByReference(one);
    expect(await app.get(PaymentsService).verifyByReference(two)).toBe('REFUND_REQUIRED');
    b = (await t.get(`/bookings/${held.id}`)).body;
    expect(b.plan.left.amountMinor).toBe('0');
    expect((await prisma.refund.findFirstOrThrow({ where: { bookingId: held.id } })).amountMinor).toBe(300_000_000n);
  });

  it('refuses plans that do not fit, and unpaid terms', async () => {
    const c = await trip('Students', 200);
    const t = await traveller();
    const held = (await t.post(`/cohorts/${c.id}/reservations`)).body as BookingView;
    for (const plan of [{ payments: 11 }, { payments: 0 }, { everyDays: 5 }, { payments: 2, everyDays: 7 }]) expect((await t.post(`/bookings/${held.id}/accept-terms`, { termsVersion: held.termsVersion, plan })).status).toBe(400);
    expect((await t.post(`/bookings/${held.id}/payments`)).body.error.code).toBe('TERMS_NOT_ACCEPTED');
    const weekly = (await t.post(`/bookings/${held.id}/accept-terms`, { termsVersion: held.termsVersion, plan: { everyDays: 7 } })).body as BookingView;
    expect(weekly.plan.instalments.length).toBeGreaterThan(15);
    expect(weekly.plan.instalments.reduce((a, i) => a + Number(i.amount.amountMinor), 0)).toBe(360_000_000);
  });

  it('reminds 7, 3 and 1 day before, once each', async () => {
    const c = await trip('Tech', 210);
    const { id } = await onPlan(c.id, { payments: 3 });
    const next = await prisma.instalment.findFirstOrThrow({ where: { bookingId: id, paidAt: null }, orderBy: { sequence: 'asc' } });
    const plans = app.get(PlansService);
    const at = (before: number) => new Date(next.dueAt.getTime() - before * DAY - 3_600_000);
    const sentFor = () => prisma.outboxEvent.findMany({ where: { eventType: 'instalment.due_soon', aggregateId: next.id } });
    for (const d of [9, 7, 7, 5, 3, 2, 1, 1, 0]) await plans.remind(at(d));
    expect((await sentFor()).map((e) => (e.payload as { daysLeft: number }).daysLeft)).toEqual([7, 3, 1]);
    const [notice] = await noticesFor('instalment.due_soon', next.id);
    expect(notice).toMatchObject({ templateKey: 'INSTALMENT_DUE', vars: { amount: '₦1,200,000', dueIn: 'in 7 days', path: `/bookings/${id}/pay` } });
  });

  it('more time: asked once before the date, the seat waits for the answer, staff decide', async () => {
    const c = await trip('Tech', 220);
    const { t, id, view } = await onPlan(c.id, { payments: 3 });
    const due = view.plan.instalments[1]!.dueDate;
    const later = new Date(Date.parse(due) + 7 * DAY).toISOString().slice(0, 10);
    const ask = (payBy: string) => t.post(`/bookings/${id}/time-requests`, { reason: 'My salary is late this month', payBy });
    expect((await ask(due)).status).toBe(400);
    expect((await ask(lagos(days(219)))).status).toBe(400);
    const asked = await ask(later);
    expect(asked.body.plan.timeRequest).toMatchObject({ status: 'PENDING', payBy: later });
    expect((await ask(later)).status).toBe(409);

    await missNext(id);
    expect((await sweeper.sweepOnce()).moved).toBe(0); // nobody loses a seat while we are deciding

    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const r = (await agent.get('/staff/time-requests')).body.find((x: { bookingId: string }) => x.bookingId === id);
    expect(r).toMatchObject({ status: 'PENDING', reason: 'My salary is late this month', amount: { amountMinor: '120000000' } });
    expect((await agent.post(`/staff/time-requests/${r.id}/decision`, { decision: 'APPROVE' })).body.status).toBe('APPROVED');
    expect((await agent.post(`/staff/time-requests/${r.id}/decision`, { decision: 'DECLINE' })).status).toBe(409);
    const after = (await t.get(`/bookings/${id}`)).body as BookingView;
    expect(after.plan.instalments[1]!.dueDate).toBe(later);
    expect((await sweeper.sweepOnce()).moved).toBe(0);
    expect((await noticesFor('time_request.approved', r.id))[0]!.templateKey).toBe('MORE_TIME_APPROVED');
  });

  it('a missed payment moves the seat and everything paid to the next batch; the traveller confirms new dates', async () => {
    const tag = 'Creatives';
    const from = await trip(tag, 200, { capacity: 1 });
    const next = await trip(tag, 260, { priceMinor: 370_000_000n, operator: otherOperatorId });
    const { t, id } = await onPlan(from.id, { payments: 6 });
    const doc = await prisma.document.create({ data: { bookingId: id, type: 'PASSPORT', status: 'APPROVED', scannedAt: new Date() } });
    await missNext(id);
    expect((await sweeper.sweepOnce()).moved).toBe(1);
    expect((await sweeper.sweepOnce()).moved).toBe(0);

    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: from.id } })).toMatchObject({ seatsTaken: 0, seatsPaid: 0, status: 'OPEN' });
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: next.id } })).toMatchObject({ seatsTaken: 1, seatsPaid: 1 });
    const old = (await t.get(`/bookings/${id}`)).body as BookingView;
    const moved = (await t.get(`/bookings/${old.movedToId}`)).body as BookingView;
    expect(moved).toMatchObject({ status: 'PAID', move: { state: 'CONFIRM', fromTitle: from.title, previousTotal: { amountMinor: '360000000' } }, plan: { carried: { amountMinor: '60000000' }, left: { amountMinor: '315000000' } } });
    expect(moved.payments).toHaveLength(1); // the receipt from before the move is still there

    const notices = await noticesFor('booking.moved', moved.id);
    expect(notices.map((n) => n.templateKey)).toContain('SEAT_MOVED');
    if (await prisma.user.count({ where: { role: 'ADMIN', status: 'ACTIVE' } })) expect(notices.map((n) => n.templateKey)).toContain('ADMIN_MOVE_TO_SETTLE'); // the money is with the first operator

    expect(await app.get(DocumentsService).followMove(id, moved.id)).toBe(1);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })).bookingId).toBe(moved.id);
    expect((await t.get(`/bookings/${moved.id}`)).body.stage).toBe('SUBMITTED');

    // No payment before the new price and terms are accepted.
    expect((await t.post(`/bookings/${moved.id}/payments`)).body.error.code).toBe('TERMS_NOT_ACCEPTED');
    const options = (await t.get(`/bookings/${moved.id}/move-options`)).body as MoveOption[];
    expect(options[0]).toMatchObject({ cohortId: next.id, current: true });
    const confirmed = await t.post(`/bookings/${moved.id}/move`, { cohortId: next.id, termsVersion: moved.termsVersion, plan: { payments: 4 } });
    expect(confirmed.body).toMatchObject({ id: moved.id, move: { state: 'DONE' } });
    expect(confirmed.body.plan.instalments).toHaveLength(4);
    await pay(t, moved.id, 'ALL');
    expect((await t.get(`/bookings/${moved.id}`)).body.plan).toMatchObject({ paid: { amountMinor: '375000000' }, left: { amountMinor: '0' } });

    // Cancelling refunds both payments, each to where it came from: 90% of the package and the fee.
    const quote = (await t.get(`/bookings/${moved.id}/refund-quote`)).body;
    expect(quote).toMatchObject({ paid: { amountMinor: '375000000' }, calculation: { amountMinor: '338000000' }, charges: { amountMinor: '400000' } });
    expect((await t.post(`/bookings/${moved.id}/cancel-seat`, { expectedRefundMinor: '1' })).status).toBe(409);
    expect((await t.post(`/bookings/${moved.id}/cancel-seat`, { expectedRefundMinor: '338000000' })).body.status).toBe('CANCELLED');
    const refunds = await prisma.refund.findMany({ where: { bookingId: moved.id }, include: { payment: true } });
    expect(refunds.map((r) => r.amountMinor).sort((a, b) => Number(a - b))).toEqual([23_000_000n, 315_000_000n]);
    expect(refunds.every((r) => r.status === 'REQUESTED' && r.amountMinor <= r.payment.amountMinor)).toBe(true);
    expect(await prisma.outboxEvent.count({ where: { eventType: 'refund.requested', payload: { path: ['bookingId'], equals: moved.id } } })).toBe(1);
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: next.id } })).toMatchObject({ seatsTaken: 0, seatsPaid: 0 });
  });

  it('next batch full: the traveller chooses, a cheaper trip refunds the difference, and nobody else can use the choice', async () => {
    const tag = 'Entrepreneurs';
    const from = await trip(tag, 200);
    const full = await trip(tag, 230, { capacity: 1 });
    await onPlan(full.id, { payments: 1 });
    const cheap = await trip(tag, 290, { priceMinor: 55_000_000n });
    const closed = await trip('Finance', 290, { access: 'APPLICATION' }); // another community: needs an application
    const { t, id } = await onPlan(from.id, { payments: 5 }); // ₦720,000 paid
    await missNext(id);
    await sweeper.sweepOnce();
    const waiting = (await t.get(`/bookings/${id}`)).body as BookingView;
    expect(waiting).toMatchObject({ status: 'TRANSFERRED', movedToId: null, move: { state: 'CHOOSE' }, plan: { paid: { amountMinor: '72000000' } } });
    expect((await noticesFor('booking.choose_trip', id))[0]).toMatchObject({ templateKey: 'CHOOSE_NEXT_TRIP', vars: { amount: '₦720,000' } });

    const options = (await t.get(`/bookings/${id}/move-options`)).body as MoveOption[];
    const offered = options.map((o) => o.cohortId);
    expect(offered).toContain(cheap.id);
    for (const c of [from, full, closed]) expect(offered).not.toContain(c.id);
    const choose = (cohortId: string, who = t) => who.post(`/bookings/${id}/move`, { cohortId, termsVersion: 1, plan: { payments: 1 } });
    expect((await choose(closed.id)).status).toBe(409);
    expect((await choose(cheap.id, await traveller())).status).toBe(404);
    const chosen = (await choose(cheap.id)).body as BookingView;
    expect(chosen).toMatchObject({ status: 'PAID', move: { state: 'DONE' }, plan: { left: { amountMinor: '0' } } });
    expect(chosen.fullyPaidAt).toBeTruthy();
    expect((await choose(cheap.id)).status).toBe(409); // once

    const refunds = app.get(RefundsService);
    expect(await refunds.refundDifference(chosen.id)).toHaveLength(1);
    expect(await refunds.refundDifference(chosen.id)).toHaveLength(0);
    expect((await prisma.refund.findFirstOrThrow({ where: { bookingId: chosen.id } })).amountMinor).toBe(12_000_000n);

    // The new cohort is cancelled: what is left comes back, from a payment made on the first booking.
    expect(await refunds.handleCohortCancelled(from.id, null)).toMatchObject({ refunds: 0 });
    expect(await refunds.handleCohortCancelled(cheap.id, null)).toEqual({ cancelled: 1, refunds: 0 });
    expect(await refunds.refundUnanswered(days(8))).toBe(1);
    expect((await prisma.refund.aggregate({ where: { bookingId: chosen.id }, _sum: { amountMinor: true } }))._sum.amountMinor).toBe(72_000_000n);
  });

  it('no trip suits: the refund follows the terms, and a late payment on the old booking goes back', async () => {
    const from = await trip('Healthcare', 200, { access: 'OPEN' });
    const { t, id } = await onPlan(from.id, { payments: 2 });
    const late = (await t.post(`/bookings/${id}/payments`)).body.reference;
    await prisma.instalment.updateMany({ where: { bookingId: id, paidAt: null }, data: { dueAt: new Date(Date.now() - 1000) } });
    expect((await sweeper.sweepOnce()).moved).toBe(0); // a checkout is open
    await missNext(id);
    expect((await sweeper.sweepOnce()).moved).toBe(1);
    paystack.pay(late);
    expect(await app.get(PaymentsService).verifyByReference(late)).toBe('REFUND_REQUIRED');
    const quote = (await t.get(`/bookings/${id}/refund-quote`)).body;
    // Half was paid; 10% of the package (₦355,000) is the operator's to keep.
    expect(quote).toMatchObject({ paid: { amountMinor: '180000000' }, calculation: { amountMinor: '144500000', keptMinor: '35500000' } });
    expect((await t.post(`/bookings/${id}/cancel-seat`, { expectedRefundMinor: '144500000' })).body.status).toBe('CANCELLED');
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: from.id } })).toMatchObject({ seatsTaken: 0, seatsPaid: 0 }); // released once
  });

  it('two missed payments racing for the last seat in the next batch: one moves, one chooses', async () => {
    const from = await trip('Legal', 200);
    const next = await trip('Legal', 240, { capacity: 1 });
    const a = await onPlan(from.id, { payments: 3 });
    const b = await onPlan(from.id, { payments: 3 });
    await missNext(a.id);
    await missNext(b.id);
    const moves = app.get(MovesService);
    await Promise.all([moves.moveOverdue(), moves.moveOverdue()]);
    await moves.moveOverdue();
    const rows = await prisma.booking.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(rows.map((r) => r.status)).toEqual(['TRANSFERRED', 'TRANSFERRED']);
    expect(rows.filter((r) => r.transferredToId)).toHaveLength(1);
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: next.id } })).toMatchObject({ seatsTaken: 1, seatsPaid: 1 });
  });

  it('admins record a bank transfer for one instalment', async () => {
    const { t, id } = await onPlan((await trip('Tech', 205)).id, { payments: 3 });
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const send = (amountMinor: string) =>
      admin.agent.post(`/api/v1/staff/bookings/${id}/offline-payments`).set('x-forwarded-for', admin.ip).set('x-csrf-token', admin.csrf).field('amountMinor', amountMinor).field('paidAt', '2026-12-01').field('bankReference', 'GTB-1').attach('proof', Buffer.from('%PDF-1.4'), { filename: 'p.pdf', contentType: 'application/pdf' });
    expect((await send('119999999')).status).toBe(422);
    expect((await send('120000000')).status).toBe(201);
    expect((await t.get(`/bookings/${id}`)).body.plan.left.amountMinor).toBe('120000000');
  });

  it('two-step sign-in for travellers: set up, used at sign-in and before cancelling, recovery codes work once', async () => {
    const { t, id } = await onPlan((await trip('Tech', 215)).id, { payments: 1 });
    const start = (await t.post('/me/two-step/start')).body;
    expect((await t.post('/me/two-step/confirm', { code: '000000' })).status).toBe(400);
    const { codes } = (await t.post('/me/two-step/confirm', { code: totpNow(start.secret) })).body;
    expect(codes).toHaveLength(8);
    expect((await t.get('/me/two-step')).body).toEqual({ enabled: true, recoveryCodesLeft: 8 });
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: t.user.id } });
    expect(stored.mfaRecovery.join()).not.toContain(codes[0]);

    const { Client } = await import('./helpers');
    const signIn = async () => (await (await new Client(app).init()).signIn(messages, t.user.email!)).body;
    const browser = await new Client(app).init();
    const challenge = (await browser.signIn(messages, t.user.email!)).body;
    expect(challenge).toMatchObject({ kind: 'MFA_REQUIRED', enrolmentRequired: false });
    expect((await browser.post('/auth/mfa/verify', { mfaToken: challenge.mfaToken, code: 'AAAA-AAAA' })).status).toBe(400);
    expect((await browser.post('/auth/mfa/verify', { mfaToken: challenge.mfaToken, code: codes[0] })).body.kind).toBe('SESSION');
    await redis.del(`ecode:cooldown:SIGN_IN:${t.user.email}`);
    const again = await signIn();
    expect((await browser.post('/auth/mfa/verify', { mfaToken: again.mfaToken, code: codes[0] })).status).toBe(400); // used

    const quote = (await t.get(`/bookings/${id}/refund-quote`)).body.calculation.amountMinor;
    expect((await t.post(`/bookings/${id}/cancel-seat`, { expectedRefundMinor: quote })).body.error.code).toBe('MFA_REQUIRED');
    expect((await t.post(`/bookings/${id}/cancel-seat`, { expectedRefundMinor: quote, code: codes[1] })).body.status).toBe('CANCELLED');

    // The other device can be signed out on its own.
    const other = (await t.get('/me/sessions')).body.find((s: { current: boolean }) => !s.current);
    const stranger = await traveller();
    expect((await stranger.post(`/me/sessions/${other.familyId}/revoke`)).status).toBe(404);
    expect((await t.post(`/me/sessions/${other.familyId}/revoke`)).status).toBe(204);
    expect((await browser.get('/me')).status).toBe(401);
    expect((await t.post('/me/two-step/off', { code: totpNow(start.secret, 1) })).status).toBe(204);
    expect((await t.get('/me/two-step')).body.enabled).toBe(false);
  });

  it('activity shows the traveller only their own account, in plain words, page by page', async () => {
    const { t, id } = await onPlan((await trip('Tech', 225)).id, { payments: 2 });
    await pay(t, id);
    await onPlan((await trip('Tech', 226)).id, { payments: 2 }); // someone else
    const page = (await t.get('/me/activity')).body;
    const texts = page.entries.map((e: { text: string }) => e.text);
    expect(texts.filter((x: string) => x.startsWith('Payment received, ₦1,800,000'))).toHaveLength(2);
    expect(texts).toEqual(expect.arrayContaining(['Seat held', 'Plan of 2 payments set', 'Seat confirmed']));
    expect(texts.filter((x: string) => x === 'Seat held')).toHaveLength(1);
    expect(page.next).toBeNull();
    const payments = (await t.get('/me/activity?kind=PAYMENT')).body.entries;
    expect(payments.every((e: { kind: string }) => e.kind === 'PAYMENT')).toBe(true);
    const older = (await t.get(`/me/activity?before=${page.entries[0].id}`)).body.entries;
    expect(older).toHaveLength(page.entries.length - 1);
  });

  it('trip feedback opens once home and is given once', async () => {
    const c = await trip('Tech', 230);
    const { t, id } = await onPlan(c.id, { payments: 1 });
    const answers = { guide: 5, hotels: 4, transport: 3, hajjly: 5, comment: 'More time in Madinah', mayShare: true };
    expect((await t.get(`/bookings/${id}/feedback`)).body).toEqual({ open: false, given: false });
    expect((await t.post(`/bookings/${id}/feedback`, answers)).status).toBe(409);
    await prisma.cohort.update({ where: { id: c.id }, data: { departureDate: days(-14), returnDate: days(-2) } });
    expect((await t.post(`/bookings/${id}/feedback`, { ...answers, guide: 6 })).status).toBe(400);
    expect((await t.post(`/bookings/${id}/feedback`, answers)).body).toEqual({ open: true, given: true });
    expect((await t.post(`/bookings/${id}/feedback`, answers)).status).toBe(409);
    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    expect((await agent.get('/staff/feedback')).body[0]).toMatchObject({ traveller: 'Aisha Bello', guide: 5, mayShare: true });
  });

  it('the charge matches what Paystack is asked for', () => {
    expect(transactionCharge(60_000_000n)).toBe(200_000n);
  });
});
