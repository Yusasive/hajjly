import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS, DEFAULT_REFUND_SCHEDULE, type BookingView, type GroupView, type MoveOption, type NeedsView, type PaymentLinkView, type PublicPaymentLinkView, type TripView } from '@hajjly/shared';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { sampleTripInfo } from '../src/cli/sample-trip';
import { NeedsService } from '../src/modules/fulfilment';
import { StageStateMachine } from '../src/modules/fulfilment/stage.state-machine';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { PaymentsService, RefundsService } from '../src/modules/money';
import { FieldCipher } from '../src/platform/crypto/field-cipher';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { FakePaystack } from './fake-paystack';
import { createTestApp, FakeOutbox, signInStaff, uniqueEmail } from './helpers';

const DAY = 86_400_000;
const days = (n: number) => new Date(Date.now() + n * DAY);
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;

describe('Traveller dashboard: cancelled trips, refused visas, family, links, group and support', () => {
  const paystack = new FakePaystack();
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let refunds: RefundsService;
  let operatorId: string;
  let otherOperatorId: string;
  let seq = 0;

  beforeAll(async () => {
    await paystack.start();
    process.env.PAYSTACK_SECRET_KEY = paystack.secret;
    process.env.PAYSTACK_BASE_URL = paystack.url;
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
    refunds = app.get(RefundsService);
    const operator = (name: string) => prisma.operator.create({ data: { name, licenceNumber: name, contactEmail: 'd@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: `ACCT_${name}` } });
    operatorId = (await operator('Dash')).id;
    otherOperatorId = (await operator('Rival')).id;
  });
  beforeEach(() => redis.flushdb());
  afterAll(async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.PAYSTACK_BASE_URL;
    await app.close();
    await paystack.stop();
  });

  /** ₦3,600,000 all in. Each test uses its own community so trips do not mix. */
  async function trip(tag: string, inDays: number, priceMinor = 355_000_000n) {
    const pkg = await prisma.package.create({
      data: { operatorId, name: 'Dash package', inclusions: [], priceMinor, serviceFeeMinor: 5_000_000n, termsMarkdown: 'Terms '.repeat(20), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [{ type: 'PASSPORT', label: 'International passport', required: true }] },
    });
    return prisma.cohort.create({
      data: { packageId: pkg.id, title: `${tag} in ${inDays}`, slug: `dash-${Date.now()}-${++seq}`, communityTag: tag, access: 'OPEN', departureDate: days(inDays), returnDate: days(inDays + 11), capacity: 20, minimumSize: 1, paymentDeadline: days(Math.max(1, inDays - 60)), status: 'OPEN' },
    });
  }

  async function traveller(email = uniqueEmail('dash'), firstName = 'Aisha') {
    const user = await prisma.user.create({
      data: { email, emailVerified: true, firstName, lastName: 'Bello', profession: 'Product designer', city: 'Lagos', onboardedAt: new Date(), consents: { create: { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true } } },
    });
    const { accessToken } = await app.get(SessionService).issue(user);
    const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object) => {
      const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip()).set('idempotency-key', randomUUID());
      return body ? r.send(body) : r;
    };
    return {
      user,
      get: (p: string) => call('get', p),
      post: (p: string, b: object = {}) => call('post', p, b),
      put: (p: string, b: object = {}) => call('put', p, b),
      patch: (p: string, b: object = {}) => call('patch', p, b),
      delete: (p: string) => call('delete', p),
    };
  }
  type T = Awaited<ReturnType<typeof traveller>>;
  const anyone = (method: 'get' | 'post', path: string, body?: object) => {
    const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('x-forwarded-for', ip()).set('Cookie', 'hj_csrf=visitor-token').set('x-csrf-token', 'visitor-token');
    return body ? r.send(body) : r;
  };

  async function pay(t: T, bookingId: string, which: 'NEXT' | 'ALL' = 'NEXT') {
    const start = await t.post(`/bookings/${bookingId}/payments`, { pay: which });
    expect(start.status).toBe(201);
    paystack.pay(start.body.reference);
    expect(await app.get(PaymentsService).verifyByReference(start.body.reference)).toBe('PAID');
  }
  const view = async (t: T, id: string) => (await t.get(`/bookings/${id}`)).body as BookingView;
  async function onPlan(cohortId: string, payments: number, t?: T) {
    t ??= await traveller();
    const held = (await t.post(`/cohorts/${cohortId}/reservations`)).body as BookingView;
    expect((await t.post(`/bookings/${held.id}/accept-terms`, { termsVersion: held.termsVersion, plan: { payments } })).status).toBe(200);
    await pay(t, held.id);
    return { t, id: held.id };
  }
  const refunded = async (bookingId: string) => (await prisma.refund.aggregate({ where: { bookingId }, _sum: { amountMinor: true } }))._sum.amountMinor;
  const cancelTrip = async (cohortId: string) => {
    await prisma.$executeRaw`UPDATE "Cohort" SET status = 'CANCELLED' WHERE id = ${cohortId}::uuid`;
    return refunds.handleCohortCancelled(cohortId, null);
  };
  const setStage = (id: string, stage: string) => prisma.$executeRaw`UPDATE "Booking" SET "currentStage" = ${stage}::"Stage" WHERE id = ${id}::uuid`;

  it('cancelled trip: the traveller picks another trip with their money, or a full refund; no fee either way', async () => {
    const doomed = await trip('Cancelled', 200);
    const next = await trip('Cancelled', 260);
    const mover = await onPlan(doomed.id, 3);
    const leaver = await onPlan(doomed.id, 3);
    await prisma.booking.update({ where: { id: leaver.id }, data: { visaCostMinor: 20_000_000n } }); // everything comes back, whatever was spent
    expect(await cancelTrip(doomed.id)).toEqual({ cancelled: 2, refunds: 0 });
    expect(await cancelTrip(doomed.id)).toEqual({ cancelled: 0, refunds: 0 });

    const waiting = await view(mover.t, mover.id);
    expect(waiting).toMatchObject({ status: 'TRANSFERRED', move: { state: 'CHOOSE', reason: 'COHORT_CANCELLED', chooseBy: expect.any(String) } });
    const options = (await mover.t.get(`/bookings/${mover.id}/move-options`)).body as MoveOption[];
    expect(options.map((o) => o.cohortId)).toContain(next.id);
    expect(options.map((o) => o.cohortId)).not.toContain(doomed.id);
    const moved = (await mover.t.post(`/bookings/${mover.id}/move`, { cohortId: next.id, termsVersion: 1, plan: { payments: 2 } })).body as BookingView;
    expect(moved).toMatchObject({ status: 'PAID', cohort: { id: next.id }, plan: { paid: { amountMinor: '120000000' } } });

    const quote = (await leaver.t.get(`/bookings/${leaver.id}/refund-quote`)).body;
    expect(quote.calculation.amountMinor).toBe('120000000');
    expect((await leaver.t.post(`/bookings/${leaver.id}/cancel-seat`, { expectedRefundMinor: '120000000' })).body.status).toBe('CANCELLED');
    expect(await refunded(leaver.id)).toBe(120_000_000n);
    expect(await refunds.refundUnanswered(days(30))).toBe(0); // both have chosen
    expect(await refunded(mover.id)).toBeNull();
  });

  it('refused visa: try again while there is time, or move with the visa cost taken off', async () => {
    const from = await trip('Visa', 200);
    const next = await trip('Visa', 260);
    const { t, id } = await onPlan(from.id, 1);
    expect((await t.post(`/bookings/${id}/visa-retry`)).status).toBe(409);
    await setStage(id, 'VISA_REFUSED');
    await prisma.booking.update({ where: { id }, data: { visaCostMinor: 20_000_000n } });
    // Only the traveller can reopen a refused visa: staff have no next stage to set.
    await expect(app.get(StageStateMachine).transition(prisma as never, id, 'UNDER_REVIEW', { kind: 'USER', id, role: 'ADMIN' })).rejects.toMatchObject({ status: 403 });
    expect((await (await traveller()).post(`/bookings/${id}/visa-retry`)).status).toBe(404);
    expect((await t.post(`/bookings/${id}/visa-retry`)).body).toMatchObject({ retrying: true });
    expect((await view(t, id)).stage).toBe('UNDER_REVIEW');

    await setStage(id, 'VISA_REFUSED');
    expect(await view(t, id)).toMatchObject({ canMove: true, visaCost: { amountMinor: '20000000' } });
    const moved = (await t.post(`/bookings/${id}/move`, { cohortId: next.id, termsVersion: 1, plan: { payments: 1 } })).body as BookingView;
    expect(moved).toMatchObject({ status: 'PAID', plan: { left: { amountMinor: '20000000' } } });

    const soon = await onPlan((await trip('Visa soon', 15)).id, 1);
    await setStage(soon.id, 'VISA_REFUSED');
    expect((await soon.t.post(`/bookings/${soon.id}/visa-retry`)).status).toBe(409); // too close to the flight
  });

  it('payment links: show little, take one payment, close, and share a refund with whoever paid', async () => {
    const { t, id } = await onPlan((await trip('Links', 200)).id, 3);
    const parts = (await view(t, id)).plan.instalments;
    const open = parts.filter((p) => !p.paidAt);
    const make = (instalmentId: string, who = t) => who.post(`/bookings/${id}/payment-links`, { instalmentId, forName: 'Uncle Sani', note: 'Jazakallahu khairan' });
    expect((await make(open[0]!.id, await traveller())).status).toBe(404);
    expect((await make(parts.find((p) => p.paidAt)!.id)).status).toBe(409);
    const link = (await make(open[0]!.id)).body as PaymentLinkView;
    const off = (await make(open[1]!.id)).body as PaymentLinkView;
    const token = (l: PaymentLinkView) => l.url.split('/').at(-1)!;

    const seen = await anyone('get', `/pay/${token(link)}`);
    expect(seen.body).toMatchObject({ state: 'OPEN', travellerFirstName: 'Aisha', amount: { amountMinor: '120000000' } } satisfies Partial<PublicPaymentLinkView> | object);
    for (const secret of [t.user.email!, 'Bello', id, t.user.id]) expect(JSON.stringify(seen.body)).not.toContain(secret);
    expect((await anyone('get', `/pay/${'x'.repeat(24)}`)).status).toBe(404);

    expect((await t.delete(`/payment-links/${off.id}`)).status).toBe(204);
    expect((await anyone('get', `/pay/${token(off)}`)).body.state).toBe('CLOSED');
    expect((await anyone('post', `/pay/${token(off)}/payments`, { name: 'Sani', email: 'sani@x.example' })).status).toBe(409);

    const start = await anyone('post', `/pay/${token(link)}/payments`, { name: 'Sani Musa', email: 'sani@x.example' });
    expect(start.status).toBe(201);
    paystack.pay(start.body.reference);
    expect((await anyone('post', `/pay/${token(off)}/verify`, { reference: start.body.reference })).status).toBe(404);
    expect((await anyone('post', `/pay/${token(link)}/verify`, { reference: start.body.reference })).body.state).toBe('PAID');
    expect((await anyone('post', `/pay/${token(link)}/payments`, { name: 'Sani', email: 'sani@x.example' })).status).toBe(409);
    expect((await t.get(`/bookings/${id}/payment-links`)).body).toEqual([expect.objectContaining({ state: 'PAID', paidBy: 'Sani Musa' })]);
    expect((await view(t, id)).plan.paid.amountMinor).toBe('240000000');

    // Half was paid by each, so half of the refund goes to each.
    const quote = (await t.get(`/bookings/${id}/refund-quote`)).body;
    await t.post(`/bookings/${id}/cancel-seat`, { expectedRefundMinor: quote.calculation.amountMinor });
    const rows = await prisma.refund.findMany({ where: { bookingId: id }, include: { payment: true } });
    expect(rows).toHaveLength(2);
    expect(rows[0]!.amountMinor).toBe(rows[1]!.amountMinor);
    expect(rows.reduce((a, r) => a + r.amountMinor, 0n)).toBe(BigInt(quote.calculation.amountMinor));
  });

  it('family: staff confirm the seat, the carer pays for it, and its owner can take over by email', async () => {
    const { t, id } = await onPlan((await trip('Family', 200)).id, 3);
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const email = uniqueEmail('mum');
    const person = { firstName: 'Hauwa', lastName: 'Bello', relation: 'Mother', email };
    expect((await t.post(`/bookings/${id}/family`, person)).status).toBe(400); // they have to know
    expect((await (await traveller()).post(`/bookings/${id}/family`, { ...person, agreed: true })).status).toBe(404);
    expect((await t.post(`/bookings/${id}/family`, { ...person, agreed: true })).status).toBe(201);
    const list = async (who: T) => (await who.get('/bookings')).body as BookingView[];
    const seat = (await list(t)).find((b) => b.id !== id)!;
    expect(seat).toMatchObject({ status: 'PENDING_APPROVAL', traveller: { name: 'Hauwa Bello', mine: false, relation: 'Mother' } });

    const application = await prisma.application.findFirstOrThrow({ where: { booking: { id: seat.id } } });
    expect((await admin.post(`/staff/applications/${application.id}/decision`, { decision: 'APPROVE' })).status).toBeLessThan(300);
    expect((await t.post(`/bookings/${seat.id}/accept-terms`, { termsVersion: 1, plan: { payments: 3 } })).status).toBe(200);
    await pay(t, seat.id);
    expect((await view(t, seat.id)).status).toBe('PAID');
    expect((await t.get(`/bookings/${seat.id}/documents`)).status).toBe(200);
    expect((await t.put(`/bookings/${id}/keep-together`, { keepTogether: false })).status).toBeLessThan(300);
    expect((await view(t, seat.id)).keepTogether).toBe(false);

    // She signs in with that address: the seat is hers, and her papers stop being the carer's to open.
    const mum = await traveller(email, 'Hauwa');
    expect((await list(mum)).find((b) => b.id === seat.id)).toMatchObject({ traveller: { mine: true } });
    expect((await mum.get(`/bookings/${seat.id}/documents`)).status).toBe(200);
    expect((await t.get(`/bookings/${seat.id}/documents`)).status).toBe(404);
    expect((await list(await traveller())).length).toBe(0);
  });

  it('support and room: encrypted, answered by this trip’s operator, private to everyone else, and deleted in the end', async () => {
    const cohort = await trip('Needs', 200);
    const { t, id } = await onPlan(cohort.id, 1);
    const { client: mine } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId });
    const { client: rival } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: otherOperatorId });
    const needs = { support: ['WHEELCHAIR'], about: 'My knee is weak', lowerFloor: true };
    expect((await t.put(`/bookings/${id}/needs`, needs)).status).toBe(400);
    expect((await t.put(`/bookings/${id}/needs`, { ...needs, agreed: true })).status).toBe(200);
    const row = await prisma.travellerNeeds.findUniqueOrThrow({ where: { bookingId: id } });
    expect(row.data).not.toContain('knee');
    expect(JSON.stringify(await prisma.auditLog.findMany({ where: { entityId: id } }), (_, v) => (typeof v === 'bigint' ? String(v) : v))).not.toContain('knee');

    expect((await rival.get(`/operator/bookings/${id}/needs`)).status).toBe(404);
    expect((await (await traveller()).get(`/bookings/${id}/needs`)).status).toBe(404);
    expect((await mine.get(`/operator/bookings/${id}/needs`)).body.needs.about).toBe('My knee is weak');
    expect((await mine.post(`/operator/bookings/${id}/needs-reply`, { text: 'A chair will meet you.', room: '204', arranged: true })).status).toBe(200);
    expect(((await t.get(`/bookings/${id}/needs`)).body as NeedsView).reply).toMatchObject({ room: '204', arranged: true });
    expect(((await t.get(`/bookings/${id}/trip`)).body as TripView).room).toBe('204');

    await app.get(NeedsService).purge(days(200 + 11 + 80));
    expect(await prisma.travellerNeeds.count({ where: { bookingId: id } })).toBe(1);
    await app.get(NeedsService).purge(days(200 + 11 + 92));
    expect(await prisma.travellerNeeds.count({ where: { bookingId: id } })).toBe(0);
    await t.put(`/bookings/${id}/needs`, { ...needs, agreed: true });
    expect((await t.delete(`/bookings/${id}/needs`)).status).toBe(204);
    expect((await t.get(`/bookings/${id}/needs`)).body).toEqual({ needs: null, reply: null });
  });

  it('group: hellos carry a first name, and the invite waits for a yes and the visa', async () => {
    const cohort = await trip('Group', 200);
    const cipher = app.get(FieldCipher);
    await prisma.cohort.update({ where: { id: cohort.id }, data: { groupInviteUrl: cipher.encrypt('https://chat.whatsapp.com/Main1'), womensInviteUrl: cipher.encrypt('https://chat.whatsapp.com/Women1') } });
    const a = await onPlan(cohort.id, 1);
    const b = await onPlan(cohort.id, 1);
    await a.t.put(`/bookings/${a.id}/hello`, { body: 'Salaam, my first Umrah!' });
    const seen = (await b.t.get(`/bookings/${b.id}/group`)).body as GroupView;
    expect(seen).toMatchObject({ hellos: [{ name: 'Aisha', work: 'Product designer, Lagos', mine: false }], hasWomensGroup: true, inviteUrl: null });
    expect(JSON.stringify(seen)).not.toContain('Bello');
    expect((await b.t.put(`/bookings/${b.id}/group`, { group: 'WOMEN' })).status).toBe(400);
    expect((await b.t.put(`/bookings/${b.id}/group`, { group: 'WOMEN', agreed: true })).body.inviteUrl).toBeNull();
    await setStage(b.id, 'VISA_APPROVED');
    expect((await b.t.get(`/bookings/${b.id}/group`)).body.inviteUrl).toBe('https://chat.whatsapp.com/Women1');
    expect((await b.t.delete(`/bookings/${b.id}/group`)).body.inviteUrl).toBeNull();

    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const [hello] = (await agent.get(`/staff/cohorts/${cohort.id}/hellos`)).body;
    expect((await agent.delete(`/staff/hellos/${hello.id}`)).status).toBe(204);
    expect((await a.t.get(`/bookings/${a.id}/group`)).body.hellos).toEqual([]);
  });

  it('trip details: an admin writes them, travellers with a confirmed seat read them, and packing is kept', async () => {
    const cohort = await trip('Info', 200);
    const { t, id } = await onPlan(cohort.id, 1);
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const info = sampleTripInfo(11);
    expect((await agent.put(`/staff/cohorts/${cohort.id}/trip-info`, info)).status).toBe(403);
    expect((await admin.put(`/staff/cohorts/${cohort.id}/trip-info`, info)).status).toBe(200);
    expect(((await t.get(`/bookings/${id}/trip`)).body as TripView).info).toMatchObject({ sample: true, hotels: info.hotels });
    expect((await (await traveller()).get(`/bookings/${id}/trip`)).status).toBe(404);
    expect((await t.put(`/bookings/${id}/packing`, { items: ['PASSPORT', 'PASSPORT', 'IHRAM'] })).body.packing).toEqual(['PASSPORT', 'IHRAM']);
    expect((await t.put(`/bookings/${id}/packing`, { items: ['GOLD'] })).status).toBe(400);
  });

  it('profile: language, text size, WhatsApp and next of kin stay with the account', async () => {
    const t = await traveller();
    const preferences = { language: 'ha', textSize: 'LARGE', lessData: true, listen: false };
    expect((await t.put('/me/preferences', preferences)).status).toBeLessThan(300);
    expect((await t.patch('/me/details', { whatsapp: '+234 803 111 2222', nextOfKin: { fullName: 'Fatima Bello', relationship: 'Sister', phone: '+234 803 111 2223' } })).status).toBeLessThan(300);
    expect((await t.get('/me')).body).toMatchObject({ preferences, nextOfKin: { fullName: 'Fatima Bello' }, whatsapp: expect.stringContaining('803') });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: t.user.id } })).nextOfKin).not.toContain('Fatima');
    expect((await t.put('/me/preferences', { ...preferences, language: 'fr' })).status).toBe(400);
    expect((await t.get('/me/passport')).body).toEqual({ passport: null });
  });
});
