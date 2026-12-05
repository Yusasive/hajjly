import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CONSENT_VERSIONS, DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import Redis from 'ioredis';
import request from 'supertest';
import { IntegrationsModule } from '../src/integrations/integrations.module';
import { BookingModule, BookingsService, BookingTimers, HoldSweeper } from '../src/modules/booking';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { APP_CONFIG, loadConfig } from '../src/platform/config/config';
import { DomainEventHandlers } from '../src/platform/outbox/domain-event-handlers';
import { PlatformModule } from '../src/platform/platform.module';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, createTestApp, FakeOutbox, signInStaff, uniquePhone } from './helpers';

const hours = (n: number) => new Date(Date.now() + n * 3_600_000);
const days = (n: number) => hours(n * 24);
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;

describe('Booking engine (M3)', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let sessions: SessionService;
  let operatorId: string;

  beforeAll(async () => {
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
    sessions = app.get(SessionService);
    operatorId = (await prisma.operator.create({ data: { name: 'Booking Ops', licenceNumber: 'LIC-B', contactEmail: 'b@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: 'ACCT_b' } })).id;
  });
  beforeEach(() => redis.flushdb());
  afterAll(() => app.close());

  async function makeCohort(opts: { capacity?: number; access?: 'OPEN' | 'APPLICATION'; holdHours?: number; paymentDeadline?: Date; priceMinor?: bigint } = {}) {
    const pkg = await prisma.package.create({
      data: { operatorId, name: 'Booking test package', inclusions: [], priceMinor: opts.priceMinor ?? 420_000_000n, serviceFeeMinor: 5_000_000n, termsMarkdown: 'x'.repeat(60), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [{ type: 'PASSPORT', label: 'Passport', required: true }] },
    });
    return prisma.cohort.create({
      data: {
        packageId: pkg.id,
        title: 'Booking test cohort',
        slug: `booking-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        access: opts.access ?? 'OPEN',
        departureDate: days(120),
        returnDate: days(130),
        capacity: opts.capacity ?? 30,
        minimumSize: 1,
        holdHours: opts.holdHours ?? 48,
        applicationDeadline: opts.access === 'APPLICATION' ? days(50) : null,
        paymentDeadline: opts.paymentDeadline ?? days(60),
        status: 'OPEN',
      },
      include: { package: true },
    });
  }

  /** An onboarded traveller with a Bearer token (native-app style: no cookies, no CSRF). */
  async function traveller(onboarded = true) {
    const user = await prisma.user.create({
      data: { phone: uniquePhone(), phoneVerified: true, firstName: 'T', lastName: 'Raveller', ...(onboarded ? { onboardedAt: new Date(), consents: { create: { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true } } } : {}) },
    });
    const { accessToken } = await sessions.issue(user);
    const as = () => ({
      post: (path: string, body: object = {}) => request(app.getHttpServer()).post(`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip()).send(body),
      get: (path: string) => request(app.getHttpServer()).get(`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip()),
    });
    return { userId: user.id, ...as() };
  }

  const timers = () => new BookingTimers(loadConfig(), new DomainEventHandlers(), app.get(BookingsService));

  it('AC1: a new user signs up, finds the cohort, reserves and sees the hold', async () => {
    const cohort = await makeCohort({ holdHours: 48 });
    const client = await new Client(app).init();
    await client.signIn(messages);

    // Not onboarded yet: booking is refused with a pointer to onboarding.
    const early = await client.post(`/cohorts/${cohort.id}/reservations`);
    expect(early.status).toBe(422);
    expect(early.body.error).toMatchObject({ code: 'PRECONDITION_FAILED', details: { next: '/onboarding' } });

    await client.patch('/me', { firstName: 'Aisha', lastName: 'Bello' });
    await client.post('/me/consents', { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true });

    const listed = await client.get(`/cohorts?limit=50`);
    expect(listed.body.items.map((c: { id: string }) => c.id)).toContain(cohort.id);

    const res = await client.post(`/cohorts/${cohort.id}/reservations`);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'HELD',
      reference: expect.stringMatching(/^HJL-\d{4}-\d{6}$/),
      price: { packagePrice: { amountMinor: '420000000' }, serviceFee: { amountMinor: '5000000' }, total: { amountMinor: '425000000' } },
      termsVersion: 1,
      nextAction: expect.stringMatching(/seat is held/),
    });
    const holdMs = Date.parse(res.body.holdExpiresAt) - Date.now();
    expect(holdMs).toBeGreaterThan(47.9 * 3_600_000);
    expect(holdMs).toBeLessThanOrEqual(48 * 3_600_000);

    expect((await client.get(`/bookings/${res.body.id}`)).body.status).toBe('HELD');
    expect((await client.get(`/cohorts/${cohort.id}/seats`)).body.seatsLeft).toBe(29);

    // One active booking per cohort.
    const again = await client.post(`/cohorts/${cohort.id}/reservations`);
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ code: 'ALREADY_BOOKED', details: { bookingId: res.body.id } });
    expect((await client.get(`/cohorts/${cohort.id}/seats`)).body.seatsLeft).toBe(29); // the failed attempt took no seat

    // The hold event is in the outbox for the worker to schedule expiry and reminders.
    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { eventType: 'booking.held', aggregateId: res.body.id } });
    expect(event.payload).toMatchObject({ holdExpiresAt: res.body.holdExpiresAt });
  });

  it('holds never outlive the payment deadline, and price is frozen at booking time', async () => {
    const cohort = await makeCohort({ holdHours: 48, paymentDeadline: hours(5) });
    const t = await traveller();
    const booking = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    expect(Math.abs(Date.parse(booking.holdExpiresAt) - cohort.paymentDeadline.getTime())).toBeLessThan(1000);

    await prisma.package.update({ where: { id: cohort.packageId }, data: { priceMinor: 999_000_000n, version: { increment: 1 } } });
    const after = (await t.get(`/bookings/${booking.id}`)).body;
    expect(after.price.packagePrice.amountMinor).toBe('420000000');
    expect(after.termsVersion).toBe(1);
  });

  it('AC7: 50 parallel reservations for the last 3 seats: exactly 3 succeed, never oversold', async () => {
    const cohort = await makeCohort({ capacity: 10 });
    await prisma.cohort.update({ where: { id: cohort.id }, data: { seatsTaken: 7 } });
    const people = await Promise.all(Array.from({ length: 50 }, () => traveller()));

    const results = await Promise.all(people.map((p) => p.post(`/cohorts/${cohort.id}/reservations`)));
    const statuses = results.map((r) => r.status);

    expect(statuses.filter((s) => s === 201)).toHaveLength(3);
    expect(statuses.filter((s) => s === 409)).toHaveLength(47);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'COHORT_FULL')).toBe(true);

    const after = await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } });
    expect(after).toMatchObject({ seatsTaken: 10, capacity: 10, status: 'FULL' });
    expect(await prisma.booking.count({ where: { cohortId: cohort.id, status: 'HELD' } })).toBe(3);
    expect(await prisma.auditLog.count({ where: { action: 'COHORT_FULL', entityId: cohort.id } })).toBe(1);
  });

  it('expiry job releases the seat and reopens a full cohort; early or repeated jobs do nothing', async () => {
    const cohort = await makeCohort({ capacity: 1 });
    const t = await traveller();
    const booking = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    expect((await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).status).toBe('FULL');

    const timer = timers();
    await timer.process({ data: { kind: 'expire-hold', bookingId: booking.id } }); // fired early (hold not over)
    expect((await t.get(`/bookings/${booking.id}`)).body.status).toBe('HELD');

    await prisma.booking.update({ where: { id: booking.id }, data: { holdExpiresAt: hours(-1) } });
    await timer.process({ data: { kind: 'expire-hold', bookingId: booking.id } });
    await timer.process({ data: { kind: 'expire-hold', bookingId: booking.id } }); // redelivered
    await timer.onApplicationShutdown();

    const expired = (await t.get(`/bookings/${booking.id}`)).body;
    expect(expired.status).toBe('EXPIRED');
    expect(expired.nextAction).toMatch(/hold ran out/);
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).toMatchObject({ seatsTaken: 0, status: 'OPEN' });
    expect(await prisma.auditLog.count({ where: { action: 'BOOKING_EXPIRED', entityId: booking.id } })).toBe(1);

    // The seat is free again for someone else.
    expect((await (await traveller()).post(`/cohorts/${cohort.id}/reservations`)).status).toBe(201);
  });

  it('schedules the expiry job and 24h/2h reminders from the hold event, once', async () => {
    const timer = timers();
    const bookingId = '01a2432e-071a-7201-9342-000000000001';
    const now = Date.now();
    const event = { eventId: '1', eventType: 'booking.held', aggregateType: 'Booking', aggregateId: bookingId, occurredAt: new Date(now).toISOString(), payload: { bookingId, holdExpiresAt: new Date(now + 48 * 3_600_000).toISOString() } };
    await timer.schedule(event, now);
    await timer.schedule(event, now); // redelivered: no duplicates

    const jobs = await timer.queue.getJobs(['delayed', 'waiting']);
    const mine = jobs.filter((j) => j.data.bookingId === bookingId);
    expect(mine.map((j) => j.name).sort()).toEqual(['expire-hold', 'hold-reminder', 'hold-reminder']);
    const delays = Object.fromEntries(mine.map((j) => [j.name === 'expire-hold' ? 'expire' : `${(j.data as { hoursLeft: number }).hoursLeft}h`, Math.round(j.opts.delay! / 3_600_000)]));
    expect(delays).toEqual({ expire: 48, '24h': 24, '2h': 46 });

    // A 1-hour hold gets no reminders (both windows already passed).
    const short = { ...event, payload: { bookingId: `${bookingId.slice(0, -1)}2`, holdExpiresAt: new Date(now + 3_600_000).toISOString() } };
    await timer.schedule(short, now);
    expect((await timer.queue.getJobs(['delayed'])).filter((j) => j.data.bookingId === short.payload.bookingId).map((j) => j.name)).toEqual(['expire-hold']);
    await timer.onApplicationShutdown();
  });

  it('a reminder is recorded only for the current, still-held hold', async () => {
    const cohort = await makeCohort();
    const t = await traveller();
    const booking = (await t.post(`/cohorts/${cohort.id}/reservations`)).body;
    const svc = app.get(BookingsService);
    expect(await svc.recordHoldReminder(booking.id, 24, booking.holdExpiresAt)).toBe(true);
    expect(await svc.recordHoldReminder(booking.id, 24, new Date(0).toISOString())).toBe(false); // stale schedule
    await t.post(`/bookings/${booking.id}/cancel`);
    expect(await svc.recordHoldReminder(booking.id, 2, booking.holdExpiresAt)).toBe(false); // no longer held
    expect(await prisma.outboxEvent.count({ where: { eventType: 'booking.hold_reminder', aggregateId: booking.id } })).toBe(1);
  });

  it('AC3: the sweeper expires holds with Redis unreachable', async () => {
    const cohort = await makeCohort({ capacity: 2 });
    const [a, b] = [await traveller(), await traveller()];
    const ba = (await a.post(`/cohorts/${cohort.id}/reservations`)).body;
    const bb = (await b.post(`/cohorts/${cohort.id}/reservations`)).body;
    await prisma.booking.updateMany({ where: { id: { in: [ba.id, bb.id] } }, data: { holdExpiresAt: hours(-2) } });

    // A worker whose Redis is down: delayed jobs are gone, the sweeper must still work.
    const worker = await Test.createTestingModule({ imports: [PlatformModule, IntegrationsModule, BookingModule], providers: [HoldSweeper] })
      .overrideProvider(APP_CONFIG)
      .useValue({ ...loadConfig(), REDIS_URL: 'redis://127.0.0.1:1' })
      .compile();
    const ctx = await worker.init();
    try {
      expect(await ctx.get(HoldSweeper).sweepOnce()).toBe(2);
      expect(await ctx.get(HoldSweeper).sweepOnce()).toBe(0);
    } finally {
      await ctx.close();
    }
    expect(await prisma.booking.count({ where: { id: { in: [ba.id, bb.id] }, status: 'EXPIRED' } })).toBe(2);
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).toMatchObject({ seatsTaken: 0, status: 'OPEN' });
  });

  it('travellers cancel a held seat (seat returns) and cannot see others’ bookings', async () => {
    const cohort = await makeCohort({ capacity: 1 });
    const [a, b] = [await traveller(), await traveller()];
    const booking = (await a.post(`/cohorts/${cohort.id}/reservations`)).body;
    expect((await b.get(`/bookings/${booking.id}`)).status).toBe(404);
    expect((await b.post(`/bookings/${booking.id}/cancel`)).status).toBe(404);

    const cancelled = await a.post(`/bookings/${booking.id}/cancel`, { reason: 'Dates no longer work' });
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'TRAVELLER: Dates no longer work' });
    expect(await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).toMatchObject({ seatsTaken: 0, status: 'OPEN' });
    // Cancelling frees the one-active-booking rule too.
    expect((await a.post(`/cohorts/${cohort.id}/reservations`)).status).toBe(201);
  });

  it('refuses bookings after the payment deadline and on the wrong cohort type', async () => {
    const closed = await makeCohort();
    await prisma.cohort.update({ where: { id: closed.id }, data: { paymentDeadline: hours(-1) } });
    const t = await traveller();
    expect((await t.post(`/cohorts/${closed.id}/reservations`)).body.error.code).toBe('COHORT_CLOSED');

    const community = await makeCohort({ access: 'APPLICATION' });
    expect((await t.post(`/cohorts/${community.id}/reservations`)).status).toBe(409);
    const open = await makeCohort();
    expect((await t.post(`/cohorts/${open.id}/applications`, { profession: 'Engineer', motivation: 'I would like to travel with peers.' })).status).toBe(409);
  });

  it('A-03: applications are approved into holds, waitlisted when full, declined or withdrawn', async () => {
    const cohort = await makeCohort({ access: 'APPLICATION', capacity: 1, holdHours: 72 });
    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const answers = { profession: 'Software engineer', organisation: 'Paystack', motivation: 'I want to travel with other people in tech for my first Umrah.' };
    const [a, b, c, d] = await Promise.all([traveller(), traveller(), traveller(), traveller()]);

    const applied = await a.post(`/cohorts/${cohort.id}/applications`, answers);
    expect(applied.status).toBe(201);
    expect(applied.body).toMatchObject({ status: 'PENDING_APPROVAL', application: { status: 'PENDING' }, nextAction: expect.stringMatching(/being reviewed/) });
    for (const t of [b, c, d]) expect((await t.post(`/cohorts/${cohort.id}/applications`, answers)).status).toBe(201);
    expect((await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } })).seatsTaken).toBe(0); // applying takes no seat

    const queue = (await agent.get(`/staff/applications?status=PENDING&cohortId=${cohort.id}`)).body;
    expect(queue).toHaveLength(4);
    expect(queue[0]).toMatchObject({ answers: { organisation: 'Paystack' }, traveller: { firstName: 'T' }, cohort: { seatsLeft: 1 } });
    const appOf = (userId: string) => queue.find((q: { traveller: { id: string } }) => q.traveller.id === userId).id;

    // Approve A: seat held for 72 hours.
    const approved = await agent.post(`/staff/applications/${appOf(a.userId)}/decision`, { decision: 'APPROVE' });
    expect(approved.body.outcome).toBe('APPROVED');
    const aBooking = (await a.get(`/bookings/${applied.body.id}`)).body;
    expect(aBooking.status).toBe('HELD');
    expect(Math.round((Date.parse(aBooking.holdExpiresAt) - Date.now()) / 3_600_000)).toBe(72);

    // Approve B: cohort is full, so B is waitlisted and keeps the pending booking.
    const waitlisted = await agent.post(`/staff/applications/${appOf(b.userId)}/decision`, { decision: 'APPROVE' });
    expect(waitlisted.body.outcome).toBe('WAITLISTED');
    const bBooking = (await b.get('/bookings')).body[0];
    expect(bBooking).toMatchObject({ status: 'PENDING_APPROVAL', application: { status: 'WAITLISTED' }, nextAction: expect.stringMatching(/waitlist/) });

    // Decline C with a reason the traveller can read.
    await agent.post(`/staff/applications/${appOf(c.userId)}/decision`, { decision: 'DECLINE', note: 'This cohort is for people working in tech.' });
    const cBooking = (await c.get('/bookings')).body[0];
    expect(cBooking).toMatchObject({ status: 'CANCELLED', cancelReason: 'APPLICATION_DECLINED', application: { status: 'DECLINED', reviewNote: 'This cohort is for people working in tech.' } });

    // D withdraws; a decision afterwards is refused.
    const dBooking = (await d.get('/bookings')).body[0];
    expect((await d.post(`/bookings/${dBooking.id}/cancel`)).body.application.status).toBe('WITHDRAWN');
    expect((await agent.post(`/staff/applications/${appOf(d.userId)}/decision`, { decision: 'APPROVE' })).status).toBe(409);

    // A's hold expires: the seat frees and B can now be approved from the waitlist.
    await prisma.booking.update({ where: { id: aBooking.id }, data: { holdExpiresAt: hours(-1) } });
    await app.get(BookingsService).expireHold(aBooking.id);
    expect((await agent.post(`/staff/applications/${appOf(b.userId)}/decision`, { decision: 'APPROVE' })).body.outcome).toBe('APPROVED');

    // Travellers cannot review applications.
    expect((await a.get('/staff/applications')).status).toBe(403);
    const staffView = (await agent.get(`/staff/cohorts/${cohort.id}/bookings`)).body;
    expect(staffView.map((r: { status: string }) => r.status).sort()).toEqual(['CANCELLED', 'CANCELLED', 'EXPIRED', 'HELD']);
  });
});
