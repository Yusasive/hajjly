import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS, DEFAULT_REFUND_SCHEDULE, TEMPLATES, type TemplateDefinition } from '@hajjly/shared';
import { createHmac, randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import request from 'supertest';
import type { WhatsAppMessage } from '../src/integrations/messaging/whatsapp.provider';
import { BookingsService, MovesService, PlansService, WaitingListService } from '../src/modules/booking';
import { NotificationJobs, NotificationsService } from '../src/modules/engagement';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { RefundsService } from '../src/modules/money';
import { RefundStateMachine } from '../src/modules/money/refund.state-machine';
import { loadConfig } from '../src/platform/config/config';
import { DomainEventHandlers } from '../src/platform/outbox/domain-event-handlers';
import type { PublishedEvent } from '../src/platform/outbox/outbox.service';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, createTestApp, FakeOutbox, signInStaff, uniqueEmail, uniquePhone } from './helpers';

const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;
const WHATSAPP_SECRET = 'whatsapp-app-secret-test';
const TERMII_SECRET = 'termii-webhook-secret-test';

describe('Notifications (M6)', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let notifications: NotificationsService;
  let jobs: NotificationJobs;
  const whatsapp: WhatsAppMessage[] = [];
  let failSms = false;
  let operatorId: string;
  let seq = 0;

  beforeAll(async () => {
    process.env.WHATSAPP_APP_SECRET = WHATSAPP_SECRET;
    process.env.WHATSAPP_VERIFY_TOKEN = 'verify-token-123';
    process.env.TERMII_WEBHOOK_SECRET = TERMII_SECRET;
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
    notifications = app.get(NotificationsService);
    const internals = notifications as unknown as { whatsapp: unknown; sms: { send: (m: unknown) => Promise<unknown> } };
    internals.whatsapp = { enabled: true, send: async (m: WhatsAppMessage) => (whatsapp.push(m), { providerRef: `wamid.${whatsapp.length}` }) };
    const realSms = internals.sms.send.bind(internals.sms);
    internals.sms = { send: async (m) => (failSms ? Promise.reject(new Error('Termii is down')) : realSms(m).then(() => ({ providerRef: `termii-${randomUUID()}` }))) };
    jobs = new NotificationJobs(loadConfig(), notifications, new DomainEventHandlers());
    operatorId = (await prisma.operator.create({ data: { name: 'Notify Ops', licenceNumber: 'LIC-N', contactEmail: 'n@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: 'ACCT_n' } })).id;
  });
  beforeEach(async () => {
    await redis.flushdb();
    failSms = false;
  });
  afterAll(async () => {
    for (const k of ['WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN', 'TERMII_WEBHOOK_SECRET']) delete process.env[k];
    await jobs.queue.close();
    await app.close();
  });

  async function makeCohort(access: 'OPEN' | 'APPLICATION' = 'OPEN') {
    const pkg = await prisma.package.create({
      data: {
        operatorId,
        name: 'Notify pkg',
        inclusions: [],
        priceMinor: 420_000_000n,
        serviceFeeMinor: 5_000_000n,
        termsMarkdown: 'x'.repeat(60),
        refundSchedule: DEFAULT_REFUND_SCHEDULE as never,
        documentChecklist: [
          { type: 'NEXT_OF_KIN', label: 'Next of kin details', required: true, kind: 'FORM' },
          { type: 'PASSPORT', label: 'International passport', required: false, kind: 'UPLOAD' },
        ],
      },
    });
    return prisma.cohort.create({
      data: { packageId: pkg.id, title: `Notify cohort ${++seq}`, slug: `notify-${Date.now()}-${seq}`, access, departureDate: days(100), returnDate: days(110), capacity: access === 'APPLICATION' ? 1 : 30, minimumSize: 1, holdHours: 48, applicationDeadline: access === 'APPLICATION' ? days(40) : null, paymentDeadline: days(50), status: 'OPEN' },
    });
  }

  /** An onboarded traveller with both phone and email, talking with a Bearer token. */
  async function traveller() {
    const user = await prisma.user.create({
      data: {
        phone: uniquePhone(),
        email: uniqueEmail('traveller'),
        phoneVerified: true,
        emailVerified: true,
        firstName: 'Aisha',
        lastName: 'Bello',
        onboardedAt: new Date(),
        consents: { create: [{ type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true }, { type: 'DOCUMENT_STORAGE', version: CONSENT_VERSIONS.DOCUMENT_STORAGE, granted: true }] },
      },
    });
    const { accessToken } = await app.get(SessionService).issue(user);
    const call = (method: 'get' | 'post' | 'put' | 'patch', path: string, body?: object) => {
      const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip());
      return method === 'get' ? r : r.send(body ?? {});
    };
    return { user, get: (p: string) => call('get', p), post: (p: string, b?: object) => call('post', p, b), put: (p: string, b?: object) => call('put', p, b), patch: (p: string, b?: object) => call('patch', p, b) };
  }

  /** P-05 as the real admin endpoint does it: emits payment.succeeded and booking.paid. */
  async function payOffline(admin: Client, bookingId: string, amountMinor = '425000000') {
    const res = await admin.agent
      .post(`/api/v1/staff/bookings/${bookingId}/offline-payments`)
      .set('x-forwarded-for', admin.ip)
      .set('x-csrf-token', admin.csrf)
      .field('amountMinor', amountMinor)
      .field('paidAt', new Date().toISOString().slice(0, 10))
      .field('bankReference', `TRF-${randomUUID().slice(0, 8)}`)
      .attach('proof', Buffer.from('%PDF-1.4 proof'), { filename: 'slip.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
  }

  let marker = 0n;
  /** Runs every outbox event since the last call through the dispatcher, then sends every queued message. */
  async function deliverAll(): Promise<PublishedEvent[]> {
    const rows = await prisma.outboxEvent.findMany({ where: { id: { gt: marker } }, orderBy: { id: 'asc' } });
    const events: PublishedEvent[] = rows.map((r) => ({ eventId: r.id.toString(), eventType: r.eventType, aggregateType: r.aggregateType, aggregateId: r.aggregateId, payload: r.payload, occurredAt: r.createdAt.toISOString() }) as PublishedEvent);
    if (rows.length) marker = rows.at(-1)!.id;
    for (const e of events) await jobs.dispatch(e);
    await sendQueued();
    return events;
  }

  async function sendQueued() {
    for (const j of await jobs.queue.getJobs(['waiting'])) {
      try {
        await jobs.process(j);
        await j.remove();
      } catch {
        /* left for the retry test */
      }
    }
  }

  beforeAll(async () => {
    marker = (await prisma.outboxEvent.aggregate({ _max: { id: true } }))._max.id ?? 0n;
  });

  it('AC9: every P0 trigger in PRD Section 9 sends on its channels', async () => {
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: admin2 } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { userId: operatorUserId } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId });
    const bookings = app.get(BookingsService);

    // Seat held, payment due soon, payment received (+ operator), document received/approved/needs fixing, stage, cohort confirmed.
    const cohort = await makeCohort();
    const t = await traveller();
    const held = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    await deliverAll(); // the worker delivers within a second; notices describe the booking as it is then
    await bookings.recordHoldReminder(held.id, 24, held.holdExpiresAt);
    await deliverAll();
    await payOffline(admin, held.id);
    await t.put(`/bookings/${held.id}/next-of-kin`, { fullName: 'Fatima Bello', relationship: 'Sister', phone: '+234 803 111 2222' });
    const nok = await prisma.document.findFirstOrThrow({ where: { bookingId: held.id, type: 'NEXT_OF_KIN' } });
    await admin.post(`/staff/documents/${nok.id}/review`, { decision: 'APPROVE' });
    await admin.post(`/staff/documents/${nok.id}/review`, { decision: 'NEEDS_FIXING', reason: 'Add a phone number we can reach' });
    expect((await admin.post(`/staff/cohorts/${cohort.id}/confirm`, {})).body.status).toBe('CONFIRMED');

    await jobs.dispatch({ eventId: `visa-${held.id}`, eventType: 'booking.stage_changed', aggregateType: 'Booking', aggregateId: held.id, payload: { bookingId: held.id, to: 'VISA_APPROVED' }, occurredAt: new Date().toISOString() } as PublishedEvent);

    // Seat released.
    const other = await traveller();
    const second = (await other.post(`/cohorts/${(await makeCohort()).id}/reservations`)).body;
    await deliverAll();
    expect(await bookings.expireHold(second.id, days(3))).toBe(true);

    // Applications: received, approved, waitlisted (cohort of one seat), declined.
    const appCohort = await makeCohort('APPLICATION');
    const applicants = [await traveller(), await traveller(), await traveller()];
    const apps = [];
    for (const a of applicants) apps.push((await a.post(`/cohorts/${appCohort.id}/applications`, { profession: 'Engineer', motivation: 'I have wanted to perform Umrah with my peers for years.' })).body);
    await admin.post(`/staff/applications/${apps[0].application.id}/decision`, { decision: 'APPROVE' });
    await admin.post(`/staff/applications/${apps[1].application.id}/decision`, { decision: 'APPROVE' }); // full: waitlisted
    await admin.post(`/staff/applications/${apps[2].application.id}/decision`, { decision: 'DECLINE', note: 'This cohort is for doctors only' });

    // Cohort cancelled, refund to approve, refund completed (offline: bank transfer), refund failed.
    const doomed = await makeCohort();
    const c = await traveller();
    const doomedBooking = (await c.post(`/cohorts/${doomed.id}/reservations`)).body;
    await deliverAll();
    await payOffline(admin, doomedBooking.id);
    const unpaid = await traveller();
    await unpaid.post(`/cohorts/${doomed.id}/reservations`);
    await deliverAll();
    await admin.post(`/staff/cohorts/${doomed.id}/cancel`, { reason: 'Hotel block lost' });
    const adminUserId = (await prisma.auditLog.findFirstOrThrow({ where: { action: 'COHORT_CANCELLED', entityId: doomed.id } })).actorId!;
    await app.get(RefundsService).handleCohortCancelled(doomed.id, adminUserId);
    await deliverAll();
    await app.get(RefundsService).refundUnanswered(days(8));
    const refund = await prisma.refund.findFirstOrThrow({ where: { bookingId: doomedBooking.id } });
    await admin2.post(`/staff/refunds/${refund.id}/approve`, {}, { 'idempotency-key': randomUUID() });
    await admin2.post(`/staff/refunds/${refund.id}/complete-manually`, { bankReference: 'GTB-REF-1' });
    const failing = await prisma.refund.create({ data: { bookingId: held.id, paymentId: (await prisma.payment.findFirstOrThrow({ where: { bookingId: held.id } })).id, amountMinor: 1000n, reason: 'test', calculation: { cause: 'PAYMENT_ISSUE' } } });
    const states = app.get(RefundStateMachine);
    await prisma.$transaction(async (tx) => {
      await states.transition(tx, failing.id, 'APPROVED');
      await states.transition(tx, failing.id, 'FAILED', {}, 'Paystack refused');
    });

    // Support reply.
    const thread = (await t.post('/support/threads', { subject: 'Room sharing', body: 'Can I share a room with my sister?' })).body;
    await admin.post(`/staff/support/threads/${thread.id}/messages`, { body: 'Yes, we will ask the operator.' });

    // Instalments: a later payment, the reminder, more time (yes and no), a missed payment that moves the seat, and one with nowhere to go.
    const onPlan = async (communityTag: string) => {
      const co = await makeCohort();
      await prisma.cohort.update({ where: { id: co.id }, data: { communityTag } });
      const who = await traveller();
      const b = (await who.post(`/cohorts/${co.id}/reservations`)).body;
      const plan = (await who.post(`/bookings/${b.id}/accept-terms`, { termsVersion: b.termsVersion, plan: { payments: 3 } })).body.plan;
      await payOffline(admin, b.id, plan.instalments[0].amount.amountMinor);
      return { who, id: b.id as string, plan };
    };
    const askForTime = async (x: Awaited<ReturnType<typeof onPlan>>, decision: string) => {
      const payBy = new Date(Date.parse(x.plan.instalments[1].dueDate) + 5 * 86_400_000).toISOString().slice(0, 10);
      expect((await x.who.post(`/bookings/${x.id}/time-requests`, { reason: 'My salary is late', payBy })).status).toBeLessThan(300);
      await deliverAll();
      const r = await prisma.timeRequest.findFirstOrThrow({ where: { bookingId: x.id } });
      expect((await admin.post(`/staff/time-requests/${r.id}/decision`, { decision })).status).toBeLessThan(300);
      await deliverAll();
    };
    const miss = (bookingId: string) => prisma.instalment.updateMany({ where: { bookingId, paidAt: null }, data: { dueAt: new Date(Date.now() - 1000) } });
    const [mover, chooser] = [await onPlan('NOTIFY-A'), await onPlan('NOTIFY-B')];
    const elsewhere = await prisma.operator.create({ data: { name: 'Other Ops', licenceNumber: 'LIC-O', contactEmail: 'o@x.example', contactPhone: '+2348030000001', status: 'ACTIVE', paystackSubaccount: 'ACCT_o' } });
    const later = await makeCohort();
    const otherPkg = await prisma.package.create({ data: { ...(await prisma.package.findUniqueOrThrow({ where: { id: later.packageId }, select: { name: true, inclusions: true, priceMinor: true, serviceFeeMinor: true, termsMarkdown: true, refundSchedule: true, documentChecklist: true } })), operatorId: elsewhere.id } as never });
    await prisma.cohort.update({ where: { id: later.id }, data: { communityTag: 'NOTIFY-A', packageId: otherPkg.id, departureDate: days(150), returnDate: days(160), paymentDeadline: days(90) } });
    await askForTime(mover, 'APPROVE');
    await askForTime(chooser, 'DECLINE');
    await payOffline(admin, mover.id, mover.plan.instalments[1].amount.amountMinor);
    await deliverAll();
    const last = await prisma.instalment.findFirstOrThrow({ where: { bookingId: mover.id, paidAt: null } });
    await app.get(PlansService).remind(new Date(last.dueAt.getTime() - 3 * 86_400_000 - 3_600_000));
    await deliverAll();
    await miss(mover.id);
    await miss(chooser.id);
    await app.get(MovesService).moveOverdue();

    // Support, a refused visa tried again, a payment by link, and a relative's seat that moves alone.
    await t.put(`/bookings/${held.id}/needs`, { support: ['WHEELCHAIR'], agreed: true });
    expect((await admin.post(`/staff/bookings/${held.id}/needs-reply`, { text: 'A wheelchair will meet you.', arranged: true })).status).toBe(200);
    await prisma.$executeRaw`UPDATE "Booking" SET "currentStage" = 'VISA_REFUSED' WHERE id = ${held.id}::uuid`;
    expect((await t.post(`/bookings/${held.id}/visa-retry`)).status).toBe(200);
    const helped = await onPlan('NOTIFY-C');
    await payOffline(admin, helped.id, helped.plan.instalments[1].amount.amountMinor);
    await prisma.payment.updateMany({ where: { bookingId: helped.id, amountMinor: BigInt(helped.plan.instalments[1].amount.amountMinor) }, data: { payerName: 'Uncle Sani' } });
    const carer = await onPlan('NOTIFY-D');
    const relative = await onPlan('NOTIFY-D');
    await prisma.booking.update({ where: { id: relative.id }, data: { managerId: carer.who.user.id, cohortId: (await prisma.booking.findUniqueOrThrow({ where: { id: carer.id } })).cohortId } });
    const nextD = await makeCohort();
    await prisma.cohort.update({ where: { id: nextD.id }, data: { communityTag: 'NOTIFY-D', departureDate: days(150), returnDate: days(160), paymentDeadline: days(90) } });
    await deliverAll();
    await miss(relative.id);
    await app.get(MovesService).moveOverdue();
    await deliverAll();

    // A full trip’s waiting list, a payment pause, a complaint, urgent help, and an account someone wants closed.
    const small = await makeCohort();
    await prisma.cohort.update({ where: { id: small.id }, data: { capacity: 1 } });
    const [seated, waiter, tooLate] = [await traveller(), await traveller(), await traveller()];
    const taken = (await seated.post(`/cohorts/${small.id}/reservations`)).body;
    for (const w of [waiter, tooLate]) expect((await w.post(`/cohorts/${small.id}/waiting-list`)).status).toBe(201);
    await deliverAll();
    await seated.post(`/bookings/${taken.id}/cancel`, {});
    await app.get(WaitingListService).sweep();
    await deliverAll();
    await prisma.cohort.update({ where: { id: small.id }, data: { paymentDeadline: new Date(Date.now() - 1000) } });
    await app.get(WaitingListService).sweep();
    await admin.post('/staff/notices', { kind: 'PAYMENT_PAUSE', text: 'Our payment partner is fixing a problem.' });
    await waiter.post('/site-status/tell-me');
    const pause = await prisma.siteNotice.findFirstOrThrow({ where: { kind: 'PAYMENT_PAUSE', endedAt: null } });
    await admin.post(`/staff/notices/${pause.id}/end`);
    await deliverAll();
    const complaint = (await waiter.post('/complaints', { about: 'HAJJLY', body: 'Two reminders on the same day.' })).body;
    expect((await admin.post(`/staff/complaints/${complaint.id}/answer`, { answer: 'You’re right, and we’ve fixed it.' })).status).toBe(200);
    await tooLate.post('/me/close-account');
    const away = helped.who;
    await prisma.cohort.update({ where: { id: (await prisma.booking.findUniqueOrThrow({ where: { id: helped.id } })).cohortId }, data: { departureDate: days(-1), returnDate: days(9) } });
    const urgent = await away.post(`/bookings/${helped.id}/urgent-help`, { requestId: randomUUID(), kind: 'OTHER', askedAt: new Date().toISOString() });
    expect(urgent.status).toBe(201);
    expect((await admin.post(`/urgent-cases/${urgent.body.id}/take`)).status).toBe(200);
    await deliverAll();

    const ours = [seated, waiter, tooLate, t, other, c, unpaid, helped.who, carer.who, mover.who, chooser.who, ...applicants].map((x) => x.user.id).concat([operatorUserId, adminUserId]);
    const sent = await prisma.notification.findMany({ where: { userId: { in: ours } } });
    const recipients: Record<string, string> = {
      SEAT_HELD: t.user.id,
      PAYMENT_DUE_SOON: t.user.id,
      PAYMENT_RECEIVED: t.user.id,
      DOCUMENT_RECEIVED: t.user.id,
      DOCUMENT_APPROVED: t.user.id,
      DOCUMENT_NEEDS_FIXING: t.user.id,
      STAGE_CHANGED: t.user.id,
      VISA_APPROVED: t.user.id,
      COHORT_CONFIRMED: t.user.id,
      SUPPORT_REPLY: t.user.id,
      SEAT_RELEASED: other.user.id,
      APPLICATION_RECEIVED: applicants[0]!.user.id,
      APPLICATION_APPROVED: applicants[0]!.user.id,
      APPLICATION_WAITLISTED: applicants[1]!.user.id,
      APPLICATION_DECLINED: applicants[2]!.user.id,
      COHORT_CANCELLED: unpaid.user.id,
      COHORT_CHOICE: c.user.id,
      LINK_PAID: helped.who.user.id,
      FAMILY_SEAT_MOVED: carer.who.user.id,
      NEEDS_REPLY: t.user.id,
      OPERATOR_NEEDS: operatorUserId,
      OPERATOR_VISA_RETRY: operatorUserId,
      REFUND_COMPLETED: c.user.id,
      OPERATOR_NEW_BOOKING: operatorUserId,
      OPERATOR_DOCUMENT_UPLOADED: operatorUserId,
      ADMIN_REFUND_TO_APPROVE: adminUserId,
      ADMIN_REFUND_FAILED: adminUserId,
      INSTALMENT_RECEIVED: mover.who.user.id,
      INSTALMENT_DUE: mover.who.user.id,
      MORE_TIME_APPROVED: mover.who.user.id,
      SEAT_MOVED: mover.who.user.id,
      MORE_TIME_DECLINED: chooser.who.user.id,
      CHOOSE_NEXT_TRIP: chooser.who.user.id,
      OPERATOR_BOOKING_MOVED: operatorUserId,
      ADMIN_MOVE_TO_SETTLE: adminUserId,
      ADMIN_TIME_REQUEST: adminUserId,
      WAITLIST_JOINED: waiter.user.id,
      WAITLIST_SEAT: waiter.user.id,
      WAITLIST_CLOSED: tooLate.user.id,
      PAYMENTS_RESUMED: waiter.user.id,
      COMPLAINT_RECEIVED: waiter.user.id,
      COMPLAINT_ANSWERED: waiter.user.id,
      URGENT_TAKEN: away.user.id,
      STAFF_URGENT: adminUserId,
      STAFF_COMPLAINT: adminUserId,
      ADMIN_CLOSE_ACCOUNT: adminUserId,
    };
    for (const def of TEMPLATES as readonly TemplateDefinition[]) {
      const who = recipients[def.key];
      expect(who).toBeDefined();
      for (const channel of Object.keys(def.channels)) {
        const n = sent.find((x) => x.templateKey === def.key && x.channel === channel && x.userId === who);
        // Operators and admins have no phone in these fixtures, so only their email and in-app notices apply.
        if (!n && (channel === 'SMS' || channel === 'WHATSAPP') && def.audience !== 'TRAVELLER') continue;
        expect({ template: def.key, channel, status: n?.status }).toEqual({ template: def.key, channel, status: 'SENT' });
      }
    }

    // What actually reached the providers, rendered.
    expect(messages.sms.find((m) => m.to === t.user.phone && /Pay .* to keep it/.test(m.body))?.body).toMatch(/^Hajjly: seat on Notify cohort \d+ held until .+ Pay ₦4,250,000 to keep it: http:\/\/localhost:3000\/bookings\//);
    const mail = (start: string) => messages.email.find((m) => m.to === t.user.email && m.subject.startsWith(start))!;
    expect(mail('Please fix your').text).toContain('Add a phone number we can reach');
    expect(mail('Please fix your').text).not.toContain('clear photo'); // next of kin is a form, not a photo
    // The email design carries this booking's own figures and links to it.
    const heldHtml = mail('Your seat on').html!;
    for (const part of ['Notify Ops', '₦4,200,000', '₦50,000', '₦4,250,000', `href="http://localhost:3000/bookings/${held.id}"`]) expect(heldHtml).toContain(part);
    // No invite is set for this cohort, so the email does not promise a group.
    expect(mail('Alhamdulillah').html).toContain('See my trip');
    expect(whatsapp.filter((m) => m.template === 'visa_approved')).toHaveLength(0); // uses the wording Meta approved for stage changes
    expect(whatsapp.find((m) => m.template === 'payment_received')).toMatchObject({ params: ['Aisha', '₦4,250,000', expect.stringMatching(/^Notify cohort/), held.reference] });
    expect(messages.email.find((m) => m.subject === `Refund failed: ${held.reference}`)).toBeDefined();
    // One notice per event: the reservation of an approved applicant does not also send SEAT_HELD.
    expect(sent.filter((n) => n.userId === applicants[0]!.user.id && n.templateKey === 'SEAT_HELD')).toHaveLength(0);
    // A decline caused by a cohort cancellation is covered by COHORT_CANCELLED, not APPLICATION_DECLINED.
    expect(sent.filter((n) => n.templateKey === 'APPLICATION_DECLINED')).toHaveLength(Object.keys(TEMPLATES.find((x) => x.key === 'APPLICATION_DECLINED')!.channels).length);
  });

  it('publishing the same outbox event twice sends one message', async () => {
    const cohort = await makeCohort();
    const t = await traveller();
    await t.post(`/cohorts/${cohort.id}/reservations`);
    const [event] = (await deliverAll()).filter((e) => e.eventType === 'booking.held');
    const smsBefore = messages.sms.length;
    const emailBefore = messages.email.length;
    expect(await jobs.dispatch(event!)).toEqual([]); // nothing new to send
    await sendQueued();
    expect(messages.sms.length).toBe(smsBefore);
    expect(messages.email.length).toBe(emailBefore);
    expect(await prisma.notification.count({ where: { eventId: event!.eventId } })).toBe(4); // email, SMS, WhatsApp, in-app: once each
  });

  it('preferences: switched-off channels are skipped, except for essential notices', async () => {
    const t = await traveller();
    expect((await t.get('/notifications/preferences')).body).toEqual({ channels: ['EMAIL', 'SMS', 'WHATSAPP'], available: ['EMAIL', 'SMS', 'WHATSAPP'] });
    expect((await t.patch('/notifications/preferences', { channels: ['EMAIL'] })).body.channels).toEqual(['EMAIL']);
    expect((await t.patch('/notifications/preferences', { channels: ['PIGEON'] })).status).toBe(400);

    const cohort = await makeCohort();
    const held = (await t.post(`/cohorts/${cohort.id}/reservations`)).body; // SEAT_HELD is essential
    await deliverAll();
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    await payOffline(admin, held.id);
    await t.put(`/bookings/${held.id}/next-of-kin`, { fullName: 'Fatima Bello', relationship: 'Sister', phone: '+234 803 111 2222' }); // STAGE_CHANGED is not
    await deliverAll();
    const mine = await prisma.notification.findMany({ where: { userId: t.user.id } });
    expect(mine.filter((n) => n.templateKey === 'SEAT_HELD').map((n) => n.channel).sort()).toEqual(['EMAIL', 'IN_APP', 'SMS', 'WHATSAPP']);
    expect(mine.filter((n) => n.templateKey === 'STAGE_CHANGED').map((n) => n.channel).sort()).toEqual(['EMAIL', 'IN_APP']);
  });

  it('A-10: an admin edits a template and the next message uses it, without a deploy', async () => {
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    expect((await agent.get('/staff/templates')).status).toBe(403);
    const list = (await admin.get('/staff/templates')).body;
    expect(list.find((x: { key: string; channel: string }) => x.key === 'SEAT_HELD' && x.channel === 'SMS')).toMatchObject({ customised: false, essential: true, variables: expect.arrayContaining(['holdExpiresAt']) });

    const bad = await admin.patch('/staff/templates/SEAT_HELD/SMS', { body: 'Hi {{firstName}}, your PIN is {{password}}' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatchObject({ details: { unknown: ['password'] } });
    expect((await admin.patch('/staff/templates/SEAT_HELD/EMAIL', { body: 'No subject' })).body.error.details.fields.subject).toBeDefined();
    expect((await admin.patch('/staff/templates/SEAT_HELD/PIGEON', { body: 'x' })).status).toBe(400);
    expect((await admin.patch('/staff/templates/NOT_A_TEMPLATE/SMS', { body: 'x' })).status).toBe(404);

    const preview = await admin.post('/staff/templates/SEAT_HELD/SMS/preview', { body: 'Hajjly: {{firstName}}, {{cohortTitle}} seat is yours till {{holdExpiresAt}}.' });
    expect(preview.body.body).toBe('Hajjly: Aisha, Tech Professionals Umrah, March 2027 seat is yours till Fri 12 Feb, 18:00.');
    const saved = await admin.patch('/staff/templates/SEAT_HELD/SMS', { body: 'Hajjly: {{firstName}}, {{cohortTitle}} seat is yours till {{holdExpiresAt}}.' });
    expect(saved.body).toMatchObject({ customised: true, version: 1 });
    expect(await prisma.auditLog.count({ where: { action: 'TEMPLATE_UPDATED' } })).toBeGreaterThanOrEqual(1);

    const t = await traveller();
    await t.post(`/cohorts/${(await makeCohort()).id}/reservations`);
    await deliverAll();
    expect(messages.sms.filter((m) => m.to === t.user.phone).at(-1)?.body).toMatch(/^Hajjly: Aisha, Notify cohort \d+ seat is yours till /);
    await prisma.notificationTemplate.deleteMany({ where: { key: 'SEAT_HELD', channel: 'SMS' } }); // back to the default for other tests
  });

  it('essential SMS that keeps failing falls back to email; delivery reports update status', async () => {
    const t = await traveller();
    const cohort = await makeCohort();
    failSms = true;
    await t.post(`/cohorts/${cohort.id}/reservations`);
    await deliverAll(); // the SMS send throws and stays queued
    const sms = await prisma.notification.findFirstOrThrow({ where: { userId: t.user.id, templateKey: 'SEAT_HELD', channel: 'SMS' } });
    expect(sms.status).toBe('QUEUED');
    const emailsBefore = messages.email.filter((m) => m.to === t.user.email).length;

    // After the last retry the queue gives up. SEAT_HELD already had an email for this event, so no duplicate.
    await jobs.giveUp(sms.id, 'Termii is down');
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: sms.id } })).status).toBe('FAILED');
    await sendQueued();
    expect(messages.email.filter((m) => m.to === t.user.email).length).toBe(emailsBefore);

    // A phone-and-email traveller who switched email off still gets the essential email fallback.
    const u = await traveller();
    await u.patch('/notifications/preferences', { channels: ['SMS'] });
    await prisma.user.update({ where: { id: u.user.id }, data: { notificationChannels: ['SMS'] } });
    failSms = false;
    await u.post(`/cohorts/${(await makeCohort()).id}/reservations`);
    await deliverAll();
    const sent = await prisma.notification.findFirstOrThrow({ where: { userId: u.user.id, templateKey: 'SEAT_HELD', channel: 'SMS' } });
    expect(sent.status).toBe('SENT');

    // Termii reports it undelivered: the email goes out instead (here it already exists: essential emails ignore preferences).
    const termii = JSON.stringify({ message_id: sent.providerRef, status: 'Message Failed' });
    const badSig = await request(app.getHttpServer()).post('/api/v1/webhooks/termii').set('x-termii-signature', 'ab'.repeat(64)).set('content-type', 'application/json').send(termii);
    expect(badSig.status).toBe(401);
    const sig = createHmac('sha512', TERMII_SECRET).update(termii).digest('hex');
    expect((await request(app.getHttpServer()).post('/api/v1/webhooks/termii').set('x-termii-signature', sig).set('content-type', 'application/json').send(termii)).status).toBe(200);
    await jobs.applyReports([{ providerRef: sent.providerRef!, status: 'FAILED', error: 'Message Failed' }]);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: sent.id } })).status).toBe('FAILED');

    // WhatsApp: Meta's verify handshake, signature check, then DELIVERED.
    expect((await request(app.getHttpServer()).get('/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-token-123&hub.challenge=4242')).text).toBe('4242');
    expect((await request(app.getHttpServer()).get('/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=4242')).status).toBe(403);
    const wa = await prisma.notification.findFirstOrThrow({ where: { userId: u.user.id, channel: 'WHATSAPP', templateKey: 'SEAT_HELD' } });
    const body = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: wa.providerRef, status: 'delivered' }] } }] }] });
    expect((await request(app.getHttpServer()).post('/api/v1/webhooks/whatsapp').set('x-hub-signature-256', 'sha256=00').set('content-type', 'application/json').send(body)).status).toBe(401);
    const good = `sha256=${createHmac('sha256', WHATSAPP_SECRET).update(body).digest('hex')}`;
    expect((await request(app.getHttpServer()).post('/api/v1/webhooks/whatsapp').set('x-hub-signature-256', good).set('content-type', 'application/json').send(body)).status).toBe(200);
    await jobs.applyReports([{ providerRef: wa.providerRef!, status: 'DELIVERED' }]);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: wa.id } })).status).toBe('DELIVERED');
  });

  it('an essential SMS that fails falls back to email when no email went out for that event', async () => {
    // Essential notices already go by email too (preferences do not apply), so the fallback
    // is a safety net: it only adds an email when none exists for the event.
    const t = await traveller();
    const held = (await t.post(`/cohorts/${(await makeCohort()).id}/reservations`)).body;
    await deliverAll();
    failSms = true;
    await app.get(BookingsService).recordHoldReminder(held.id, 2, held.holdExpiresAt);
    await deliverAll();
    const sms = await prisma.notification.findFirstOrThrow({ where: { userId: t.user.id, templateKey: 'PAYMENT_DUE_SOON', channel: 'SMS' } });
    expect(sms.status).toBe('QUEUED');
    await prisma.notification.deleteMany({ where: { eventId: sms.eventId, channel: 'EMAIL' } }); // no email for this event
    await jobs.giveUp(sms.id, 'Termii is down');
    await sendQueued();
    const fallback = await prisma.notification.findFirstOrThrow({ where: { fallbackFor: sms.id } });
    expect(fallback).toMatchObject({ channel: 'EMAIL', status: 'SENT', templateKey: 'PAYMENT_DUE_SOON' });
    expect(messages.email.find((m) => m.to === t.user.email && m.subject.startsWith('2 hours left'))).toBeDefined();
    await jobs.giveUp(sms.id, 'again');
    expect(await prisma.notification.count({ where: { fallbackFor: sms.id } })).toBe(1); // never twice
  });

  it('in-app notices: list, unread count and mark as read, for the owner only', async () => {
    const t = await traveller();
    const other = await traveller();
    await t.post(`/cohorts/${(await makeCohort()).id}/reservations`);
    await deliverAll();
    const inbox = (await t.get('/notifications')).body;
    expect(inbox.unread).toBe(1);
    expect(inbox.items[0]).toMatchObject({ templateKey: 'SEAT_HELD', subject: 'Seat held', body: expect.stringMatching(/^Your seat on Notify cohort/), link: expect.stringMatching(/^\/bookings\//), read: false });
    expect((await other.post(`/notifications/${inbox.items[0].id}/read`)).body.unread).toBe(0); // not theirs: no effect
    expect((await t.get('/notifications')).body.unread).toBe(1);
    expect((await t.post(`/notifications/${inbox.items[0].id}/read`)).body).toMatchObject({ unread: 0, items: [expect.objectContaining({ read: true })] });
    expect((await request(app.getHttpServer()).get('/api/v1/notifications')).status).toBe(401);
  });
});
