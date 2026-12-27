import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS, DEFAULT_REFUND_SCHEDULE, type AgreementsView, type BookingView, type ComplaintView, type SiteStatusView, type StaffComplaintView, type StaffSiteNoticeView, type UrgentCaseView } from '@hajjly/shared';
import type { Role } from '@prisma/client';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { ApplicationsService } from '../src/modules/booking/applications.service';
import { BookingsService, HoldSweeper, MovesService, PlansService, PlanSweeper, WaitingListService } from '../src/modules/booking';
import { answerDue } from '../src/modules/engagement/complaints.service';
import { NotificationRules } from '../src/modules/engagement/notification-rules';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { PaymentsService } from '../src/modules/money';
import type { PublishedEvent } from '../src/platform/outbox/outbox.service';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { FakePaystack } from './fake-paystack';
import { createTestApp, FakeOutbox, uniqueEmail } from './helpers';

const DAY = 86_400_000;
const days = (n: number) => new Date(Date.now() + n * DAY);
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;

describe('When something isn’t going to plan: pauses, waiting lists, complaints, urgent help, email and agreements', () => {
  const paystack = new FakePaystack();
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let operatorId: string;
  let seq = 0;

  beforeAll(async () => {
    await paystack.start();
    process.env.PAYSTACK_SECRET_KEY = paystack.secret;
    process.env.PAYSTACK_BASE_URL = paystack.url;
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
    operatorId = (await prisma.operator.create({ data: { name: 'Care', licenceNumber: `CARE-${Date.now()}`, contactEmail: 'd@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: 'ACCT_care' } })).id;
  });
  beforeEach(() => redis.flushdb());
  afterEach(() => prisma.siteNotice.updateMany({ where: { endedAt: null }, data: { endedAt: new Date() } })); // a pause left open would reach other suites
  afterAll(async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_BASE_URL;
    await app.close();
    await paystack.stop();
  });

  async function trip(inDays: number, opts: { capacity?: number; access?: 'OPEN' | 'APPLICATION'; back?: number } = {}) {
    const pkg = await prisma.package.create({ data: { operatorId, name: 'Care', inclusions: [], priceMinor: 355_000_000n, serviceFeeMinor: 5_000_000n, termsMarkdown: 'Terms '.repeat(20), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [] } });
    return prisma.cohort.create({
      data: { packageId: pkg.id, title: `Care ${++seq}`, slug: `care-${Date.now()}-${seq}`, communityTag: `CARE${seq}`, access: opts.access ?? 'OPEN', departureDate: days(inDays), returnDate: days(inDays + (opts.back ?? 11)), capacity: opts.capacity ?? 20, minimumSize: 1, paymentDeadline: days(Math.max(1, inDays - 60)), status: 'OPEN' },
    });
  }

  async function person(role: Role = 'TRAVELLER', extra: object = {}) {
    const user = await prisma.user.create({
      data: { role, email: uniqueEmail('care'), emailVerified: true, firstName: 'Aisha', lastName: 'Bello', city: 'Lagos', onboardedAt: new Date(), consents: { create: { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true } }, ...extra },
    });
    const { accessToken } = await app.get(SessionService).issue(user);
    const call = (method: 'get' | 'post' | 'patch' | 'delete') => (path: string, body?: object) => {
      const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip()).set('idempotency-key', randomUUID());
      return body ? r.send(body) : r;
    };
    return { user, get: call('get'), post: call('post'), patch: call('patch'), delete: call('delete') };
  }
  type P = Awaited<ReturnType<typeof person>>;
  const view = async (t: P, id: string) => (await t.get(`/bookings/${id}`)).body as BookingView;
  const reserve = (t: P, cohortId: string) => t.post(`/cohorts/${cohortId}/reservations`);
  const join = (t: P, cohortId: string) => t.post(`/cohorts/${cohortId}/waiting-list`);
  const notices = (eventType: string, aggregateId: string, payload: object = {}) => app.get(NotificationRules).plan({ eventType, aggregateId, payload } as unknown as PublishedEvent);

  async function paid(cohortId: string, payments = 3, t?: P) {
    t ??= await person();
    const held = (await reserve(t, cohortId)).body as BookingView;
    await t.post(`/bookings/${held.id}/accept-terms`, { termsVersion: held.termsVersion, plan: { payments } });
    const start = await t.post(`/bookings/${held.id}/payments`, { pay: 'NEXT' });
    expect(start.status).toBe(201);
    paystack.pay(start.body.reference);
    expect(await app.get(PaymentsService).verifyByReference(start.body.reference)).toBe('PAID');
    return { t, id: held.id };
  }

  describe('payment pause', () => {
    it('stops payments and seat losses, then moves dates by the length of the pause, once', async () => {
      const admin = await person('ADMIN');
      const cohort = await trip(200);
      const { t, id } = await paid(cohort.id);
      const holder = await person();
      const held = (await reserve(holder, cohort.id)).body as BookingView;

      expect((await (await person('AGENT')).post('/staff/notices', { kind: 'PAYMENT_PAUSE', text: 'Fixing a problem.' })).status).toBe(403);
      expect((await admin.post('/staff/notices', { kind: 'PAYMENT_PAUSE', text: 'Our payment partner is fixing a problem.' })).status).toBe(201);
      expect((await admin.post('/staff/notices', { kind: 'PAYMENT_PAUSE', text: 'Again, by mistake.' })).status).toBe(409);
      expect((await t.post(`/bookings/${id}/payments`, { pay: 'NEXT' })).body.error.code).toBe('PAYMENTS_PAUSED');
      const status = (await t.post('/site-status/tell-me')).body as SiteStatusView;
      expect(status.pause).toMatchObject({ willTellMe: true });

      // Three days in, a payment and a hold are past their dates. Neither seat is lost.
      const pause = await prisma.siteNotice.findFirstOrThrow({ where: { kind: 'PAYMENT_PAUSE', endedAt: null } });
      await prisma.siteNotice.update({ where: { id: pause.id }, data: { startedAt: days(-2.5) } });
      const next = await prisma.instalment.findFirstOrThrow({ where: { bookingId: id, paidAt: null }, orderBy: { sequence: 'asc' } });
      const last = await prisma.instalment.findFirstOrThrow({ where: { bookingId: id }, orderBy: { sequence: 'desc' } });
      await prisma.instalment.update({ where: { id: next.id }, data: { dueAt: days(-1) } });
      await prisma.booking.update({ where: { id: held.id }, data: { holdExpiresAt: days(-1) } });
      expect((await new PlanSweeper(app.get(PlansService), app.get(MovesService)).sweepOnce()).moved).toBe(0);
      await new HoldSweeper(app.get(BookingsService), app.get(WaitingListService)).sweepOnce();
      expect((await view(holder, held.id)).status).toBe('HELD');

      const ended = (await admin.post(`/staff/notices/${pause.id}/end`)).body as StaffSiteNoticeView[];
      expect(ended.find((n) => n.id === pause.id)).toMatchObject({ endedAt: expect.any(String), waiting: 1 });
      const due = (await prisma.instalment.findUniqueOrThrow({ where: { id: next.id } })).dueAt;
      expect(due.getTime()).toBeGreaterThanOrEqual(days(1.9).getTime());
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: held.id } })).holdExpiresAt!.getTime()).toBeGreaterThan(days(1.9).getTime());
      expect((await prisma.instalment.findUniqueOrThrow({ where: { id: last.id } })).dueAt).toEqual(last.dueAt); // far-off dates stay
      await admin.post(`/staff/notices/${pause.id}/end`);
      expect((await prisma.instalment.findUniqueOrThrow({ where: { id: next.id } })).dueAt).toEqual(due);

      expect((await notices('payments.resumed', pause.id)).map((n) => n.userId)).toEqual([t.user.id]);
      expect((await t.post(`/bookings/${id}/payments`, { pay: 'NEXT', channel: 'ussd' })).status).toBe(201);
      expect((await t.get('/site-status')).body.pause).toBeNull();
    });

    it('a failed checkout shows on the booking', async () => {
      const { t, id } = await paid((await trip(200)).id);
      const start = await t.post(`/bookings/${id}/payments`, { pay: 'NEXT' });
      paystack.txns.get(start.body.reference)!.status = 'failed' as never;
      const after = (await t.post(`/bookings/${id}/payments/verify`, { reference: start.body.reference })).body as BookingView;
      expect(after.lastPayment).toMatchObject({ reference: start.body.reference, failed: true });
      expect(after.status).toBe('PAID');
    });
  });

  describe('waiting list', () => {
    it('gives a freed seat to whoever has waited longest; nobody can jump in', async () => {
      const cohort = await trip(200, { capacity: 1 });
      const [first, second, newcomer] = [await person(), await person(), await person()];
      const { t: holder, id } = await paid(cohort.id, 1);
      expect((await join(first, cohort.id)).body).toMatchObject({ status: 'PENDING_APPROVAL', application: null, waiting: { position: 1, of: 1 } });
      expect((await join(first, cohort.id)).status).toBe(409);
      const two = (await join(second, cohort.id)).body as BookingView;
      expect(two.waiting).toMatchObject({ position: 2, of: 2 });
      expect((await newcomer.get(`/cohorts/${cohort.id}/waiting-list`)).body).toEqual({ waiting: 2 });

      const quote = (await holder.get(`/bookings/${id}/refund-quote`)).body;
      expect((await holder.post(`/bookings/${id}/cancel-seat`, { expectedRefundMinor: quote.calculation.amountMinor })).status).toBe(200);
      // The seat is free, but not for someone who just turned up.
      expect((await reserve(newcomer, cohort.id)).body.error.code).toBe('COHORT_FULL');
      expect((await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).seatsTaken).toBe(0);

      expect(await app.get(WaitingListService).sweep()).toMatchObject({ offered: 1 });
      expect(await app.get(WaitingListService).sweep()).toMatchObject({ offered: 0 });
      const offered = (await first.get('/bookings')).body[0] as BookingView;
      expect(offered).toMatchObject({ status: 'HELD', fromWaitingList: true, waiting: null });
      expect((await notices('waitlist.seat_offered', offered.id, { bookingId: offered.id })).map((n) => n.templateKey)).toEqual(['WAITLIST_SEAT']);

      // "No, thank you": it goes to the next person.
      await first.post(`/bookings/${offered.id}/cancel`, {});
      await app.get(WaitingListService).sweep();
      expect((await view(second, two.id)).status).toBe('HELD');
    });

    it('is only for full trips, and lets people go when the trip closes', async () => {
      const cohort = await trip(200, { capacity: 1 });
      const t = await person();
      expect((await join(t, cohort.id)).status).toBe(409);
      await paid(cohort.id, 1);
      const b = (await join(t, cohort.id)).body as BookingView;
      await prisma.cohort.update({ where: { id: cohort.id }, data: { paymentDeadline: days(-1) } });
      await app.get(WaitingListService).sweep();
      expect(await view(t, b.id)).toMatchObject({ status: 'CANCELLED', cancelReason: 'WAITLIST_CLOSED' });
      expect((await notices('booking.cancelled', b.id, { bookingId: b.id, reason: 'WAITLIST_CLOSED' })).map((n) => n.templateKey)).toEqual(['WAITLIST_CLOSED']);
    });

    it('an application accepted while full waits its turn without another review', async () => {
      const agent = await person('AGENT');
      const cohort = await trip(200, { capacity: 1, access: 'APPLICATION' });
      const apply = async () => {
        const t = await person();
        const b = (await t.post(`/cohorts/${cohort.id}/applications`, { profession: 'Designer', motivation: 'I would like to travel with people like me.' })).body as BookingView;
        return { t, b };
      };
      const [a, b, c] = [await apply(), await apply(), await apply()];
      const decide = (x: typeof a) => app.get(ApplicationsService).decide(agent.user.id, x.b.application!.id, 'APPROVE');
      expect((await decide(a)).outcome).toBe('APPROVED');
      expect((await decide(b)).outcome).toBe('WAITLISTED');
      expect((await view(b.t, b.b.id)).waiting).toMatchObject({ position: 1, of: 1 });
      await a.t.post(`/bookings/${a.b.id}/cancel`, {});
      expect((await decide(c)).outcome).toBe('WAITLISTED'); // b is ahead
      await app.get(WaitingListService).sweep();
      expect(await view(b.t, b.b.id)).toMatchObject({ status: 'HELD', application: { status: 'APPROVED' } });
      expect((await view(c.t, c.b.id)).waiting).toMatchObject({ position: 1 });
    });
  });

  describe('complaints', () => {
    it('counts five working days', () => {
      expect(answerDue(new Date('2027-04-09T10:00:00Z')).toISOString()).toBe('2027-04-16T22:59:00.000Z'); // Friday to Friday
      expect(answerDue(new Date('2027-04-10T10:00:00Z')).toISOString()).toBe('2027-04-16T22:59:00.000Z'); // Saturday
    });

    it('agents see only what they may; one second look goes to an admin', async () => {
      const [admin, agent, other] = [await person('ADMIN'), await person('AGENT', { firstName: 'Maryam' }), await person('AGENT')];
      const { t, id } = await paid((await trip(200)).id);
      await prisma.booking.update({ where: { id }, data: { assignedAgentId: agent.user.id } });
      const make = async (about: string) => (await t.post('/complaints', { about, body: 'Two reminders on the same day.', bookingId: id })).body as ComplaintView;
      const [hajjly, operator, asked] = [await make('HAJJLY'), await make('OPERATOR'), await make('ASKED_FOR_MONEY')];
      expect(hajjly).toMatchObject({ number: expect.stringMatching(/^HC-\d{4}$/), state: 'OPEN' });
      expect((await (await person()).post('/complaints', { about: 'HAJJLY', body: 'Not mine.', bookingId: id })).status).toBe(400);

      const seen = async (p: P) => ((await p.get('/staff/complaints')).body as StaffComplaintView[]).map((c) => c.id).filter((x) => [hajjly.id, operator.id, asked.id].includes(x)).sort();
      expect(await seen(admin)).toEqual([hajjly.id, operator.id, asked.id].sort());
      expect(await seen(agent)).toEqual([operator.id]); // it may be about them
      expect(await seen(other)).toEqual([hajjly.id, operator.id].sort());
      expect((await other.post(`/staff/complaints/${asked.id}/answer`, { answer: 'Let me look.' })).status).toBe(404);
      const told = (await notices('complaint.made', asked.id)).filter((n) => n.templateKey === 'STAFF_COMPLAINT').map((n) => n.userId);
      expect(told).toContain(admin.user.id);
      expect(told).not.toContain(agent.user.id);

      expect((await t.post(`/complaints/${operator.id}/review`, {})).status).toBe(409); // nothing to look at again yet
      expect((await agent.post(`/staff/complaints/${operator.id}/answer`, { answer: 'You’re right, and we’ve fixed it.' })).status).toBe(200);
      expect((await agent.post(`/staff/complaints/${operator.id}/answer`, { answer: 'Changed my mind.' })).status).toBe(409);
      expect((await (await person()).post(`/complaints/${operator.id}/review`, {})).status).toBe(404);
      expect((await t.post(`/complaints/${operator.id}/review`, { reason: 'Still happening.' })).body).toMatchObject({ state: 'REVIEW', answer: { by: 'Maryam' } });
      expect((await agent.post(`/staff/complaints/${operator.id}/answer`, { answer: 'It is fine.' })).status).toBe(404);
      expect((await admin.post(`/staff/complaints/${operator.id}/answer`, { answer: 'I have looked again.' })).body.state).toBe('CLOSED');
      expect((await t.post(`/complaints/${operator.id}/review`, {})).status).toBe(409);
    });
  });

  describe('urgent help', () => {
    it('tells everyone on duty once, however often the phone sends it, and keeps what happened private', async () => {
      const admin = await person('ADMIN', { firstName: 'Musa' });
      const [mine, rival] = [await person('OPERATOR', { operatorId }), await person('OPERATOR', { operatorId: (await prisma.operator.create({ data: { name: 'Rival', licenceNumber: `R-${Date.now()}`, contactEmail: 'r@x.example', contactPhone: '+2348030000001', status: 'ACTIVE' } })).id })];
      const cohort = await trip(100);
      const { t, id } = await paid(cohort.id, 1);
      const body = { requestId: randomUUID(), kind: 'ILL', where: 'Room 2, third floor', wantsWoman: true, askedAt: new Date(Date.now() - 60_000).toISOString() };
      expect((await t.post(`/bookings/${id}/urgent-help`, body)).status).toBe(409); // not travelling yet
      await prisma.cohort.update({ where: { id: cohort.id }, data: { departureDate: days(-2), returnDate: days(5) } });
      const sent = await t.post(`/bookings/${id}/urgent-help`, body);
      expect(sent.status).toBe(201);
      expect((await t.post(`/bookings/${id}/urgent-help`, body)).body.id).toBe(sent.body.id);
      expect(await prisma.urgentCase.count({ where: { bookingId: id } })).toBe(1);
      expect((await (await person()).post(`/bookings/${id}/urgent-help`, { ...body, requestId: randomUUID() })).status).toBe(404);
      expect((await prisma.urgentCase.findUniqueOrThrow({ where: { id: sent.body.id } })).where).not.toContain('Room');

      const told = await notices('urgent.asked', sent.body.id, { bookingId: id });
      expect(told.map((n) => n.userId)).toEqual(expect.arrayContaining([admin.user.id, mine.user.id]));
      expect(told.map((n) => n.userId)).not.toContain(rival.user.id);
      expect(JSON.stringify(told)).not.toMatch(/ILL|ill or hurt|Room 2/);

      expect((await rival.get('/urgent-cases')).body).toEqual([]);
      expect((await rival.post(`/urgent-cases/${sent.body.id}/take`)).status).toBe(404);
      expect((await mine.get('/urgent-cases')).body as UrgentCaseView[]).toEqual([expect.objectContaining({ id: sent.body.id, where: 'Room 2, third floor', wantsWoman: true })]);
      expect((await admin.post(`/urgent-cases/${sent.body.id}/take`)).body.takenBy).toBe('Musa');
      expect((await t.get(`/bookings/${id}/urgent-help`)).body.help).toMatchObject({ takenBy: 'Musa', closedAt: null });
      expect((await mine.post(`/urgent-cases/${sent.body.id}/close`, { note: 'Seen by a doctor.' })).status).toBe(200);
      expect((await admin.post(`/urgent-cases/${sent.body.id}/take`)).status).toBe(409);
    });
  });

  describe('changing the sign-in email', () => {
    it('needs a code from the new address, tells the old one and signs other devices out', async () => {
      const t = await person();
      const old = t.user.email!;
      const other = await app.get(SessionService).issue(t.user);
      const email = uniqueEmail('new');
      expect((await t.post('/me/email/start', { email: old })).status).toBe(400);
      expect((await t.post('/me/email/start', { email })).status).toBe(200);
      const code = messages.lastCodeFor(email);
      const wrong = code === '000000' ? '111111' : '000000';
      expect((await t.post('/me/email/confirm', { email, code: wrong })).body.error.code).toBe('OTP_INVALID');
      // The code only works for the account that asked for it.
      expect((await (await person()).post('/me/email/confirm', { email, code })).body.error.code).toBe('OTP_EXPIRED');
      expect((await t.post('/me/email/confirm', { email, code })).body.email).toBe(email);
      expect((await t.post('/me/email/confirm', { email, code })).status).toBe(400);
      expect(messages.email.filter((m) => m.to === old).at(-1)!.subject).toMatch(/has changed/);
      expect(messages.email.filter((m) => m.to === old).at(-1)!.text).not.toContain(email);
      const live = await prisma.refreshToken.count({ where: { userId: t.user.id, revokedAt: null } });
      expect(live).toBe(1);
      expect(other).toBeDefined();
    });

    it('never says that an address is taken, and never sends a code there', async () => {
      const [t, owner] = [await person(), await person()];
      const free = await t.post('/me/email/start', { email: uniqueEmail('free') });
      const taken = await t.post('/me/email/start', { email: owner.user.email! });
      expect(taken.status).toBe(free.status);
      expect(taken.body).toEqual(free.body);
      expect(() => messages.lastCodeFor(owner.user.email!)).toThrow();
      expect((await t.post('/me/email/confirm', { email: owner.user.email!, code: '123456' })).body.error.code).toBe('OTP_EXPIRED');
    });
  });

  describe('what they agreed to, and closing the account', () => {
    it('shows the exact terms and plan, and takes no closing request while there is a seat', async () => {
      const { t, id } = await paid((await trip(200)).id, 3);
      const agreed = (await t.get('/me/agreements')).body as AgreementsView;
      expect(agreed.trips).toEqual([expect.objectContaining({ bookingId: id, terms: 'Terms '.repeat(20), plan: expect.arrayContaining([expect.objectContaining({ dueDate: expect.any(String) })]), planChosenAt: expect.any(String), reviewShared: null })]);
      expect(agreed.trips[0]!.plan).toHaveLength(3);
      expect((await t.post('/me/close-account')).status).toBe(409);

      const free = await person();
      expect((await free.post('/me/close-account')).body.closingAskedAt).toEqual(expect.any(String));
      await free.post('/me/close-account');
      expect(await prisma.supportThread.count({ where: { userId: free.user.id } })).toBe(1);
      expect((await free.delete('/me/close-account')).body.closingAskedAt).toBeNull();
    });

    it('a review can be taken off the website, and new-trip emails are a clear yes', async () => {
      const cohort = await trip(100);
      const { t, id } = await paid(cohort.id, 1);
      await prisma.cohort.update({ where: { id: cohort.id }, data: { departureDate: days(-12), returnDate: days(-1) } });
      const scores = { guide: 5, hotels: 4, transport: 4, hajjly: 5 };
      expect((await t.post(`/bookings/${id}/feedback`, { ...scores, comment: 'Thank you.', mayShare: true, contactMe: true, emailMe: true })).status).toBe(201);
      expect((await t.get('/me/agreements')).body).toMatchObject({ newTripsByEmail: true, hasSeat: false, trips: [{ reviewShared: true }] });
      expect((await t.patch(`/bookings/${id}/feedback`, { mayShare: false })).status).toBe(200);
      expect((await t.get('/me/agreements')).body.trips[0].reviewShared).toBe(false);
      const row = (await (await person('ADMIN')).get('/staff/feedback')).body.find((f: { contactMe: boolean; email: string }) => f.email === t.user.email);
      expect(row).toMatchObject({ contactMe: true, mayShare: false });
    });
  });
});
