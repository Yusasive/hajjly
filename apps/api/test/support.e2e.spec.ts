import { INestApplication } from '@nestjs/common';
import { DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import Redis from 'ioredis';
import request from 'supertest';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { createTestApp, FakeOutbox, signInStaff, uniquePhone } from './helpers';

const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;

describe('Support (M6: T-11, A-06)', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
  });
  beforeEach(() => redis.flushdb());
  afterAll(() => app.close());

  async function traveller() {
    const user = await prisma.user.create({ data: { phone: uniquePhone(), firstName: 'Musa', lastName: 'Ali', onboardedAt: new Date() } });
    const { accessToken } = await app.get(SessionService).issue(user);
    const call = (method: 'get' | 'post', path: string, body?: object) => {
      const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip());
      return method === 'get' ? r : r.send(body ?? {});
    };
    return { user, get: (p: string) => call('get', p), post: (p: string, b?: object) => call('post', p, b) };
  }

  it('a traveller writes, staff reply from the inbox, the thread moves between statuses, and only its owner sees it', async () => {
    const t = await traveller();
    const intruder = await traveller();
    const op = await prisma.operator.create({ data: { name: 'Sup Ops', licenceNumber: `LIC-S-${Date.now()}`, contactEmail: 's@x.example', contactPhone: '+2348030000000', status: 'ACTIVE' } });
    const pkg = await prisma.package.create({ data: { operatorId: op.id, name: 'p', inclusions: [], priceMinor: 1n, serviceFeeMinor: 0n, termsMarkdown: 'x'.repeat(60), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [] } });
    const cohort = await prisma.cohort.create({ data: { packageId: pkg.id, title: 'Sup cohort', slug: `sup-${Date.now()}`, departureDate: new Date('2027-05-01'), returnDate: new Date('2027-05-10'), capacity: 5, minimumSize: 1, paymentDeadline: new Date('2027-03-01') } });
    const mine = await prisma.booking.create({ data: { reference: `HJL-S-${Date.now()}`, userId: t.user.id, cohortId: cohort.id, status: 'PAID', packagePriceMinor: 1n, serviceFeeMinor: 0n, totalMinor: 1n, currency: 'NGN', refundScheduleSnapshot: [], termsVersion: 1 } });

    expect((await intruder.post('/support/threads', { subject: 'Their booking', body: 'About their booking', bookingId: mine.id })).body.error.details.fields.bookingId).toBeDefined();
    const created = await t.post('/support/threads', { subject: 'Room sharing', body: 'Can I share a room with my sister?', bookingId: mine.id });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'OPEN', booking: { reference: mine.reference }, awaitingStaff: true, messages: [{ fromStaff: false, senderName: 'Musa Ali', body: 'Can I share a room with my sister?' }] });
    const id = created.body.id;

    // IDOR: other travellers get "not found"; operators cannot reach support at all.
    expect((await intruder.get(`/support/threads/${id}`)).status).toBe(404);
    expect((await intruder.post(`/support/threads/${id}/messages`, { body: 'hello' })).status).toBe(404);
    expect((await intruder.get('/support/threads')).body).toEqual([]);
    const { client: operator } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: op.id });
    expect((await operator.get('/staff/support/threads')).status).toBe(403);

    const { client: agent, userId: agentId } = await signInStaff(app, messages, { role: 'AGENT' });
    const inbox = (await agent.get('/staff/support/threads?unassigned=true')).body;
    expect(inbox.find((x: { id: string }) => x.id === id)).toMatchObject({ awaitingStaff: true, assignee: null, traveller: { name: 'Musa Ali' } });

    const replied = await agent.post(`/staff/support/threads/${id}/messages`, { body: 'Yes. We will ask the operator for a twin room.' });
    expect(replied.body).toMatchObject({ status: 'PENDING_TRAVELLER', awaitingStaff: false, assignee: { id: agentId } }); // first replier takes it
    expect(await prisma.outboxEvent.count({ where: { eventType: 'support.staff_replied', aggregateId: id } })).toBe(1);
    expect((await t.get(`/support/threads/${id}`)).body.messages.map((m: { fromStaff: boolean; senderName: string }) => [m.fromStaff, m.senderName])).toEqual([[false, 'Musa Ali'], [true, 'Test AGENT (Hajjly)']]);

    expect((await t.post(`/support/threads/${id}/messages`, { body: 'Thank you!' })).body).toMatchObject({ status: 'OPEN', awaitingStaff: true });
    expect((await agent.patch(`/staff/support/threads/${id}`, { status: 'RESOLVED' })).body.status).toBe('RESOLVED');
    expect((await agent.get('/staff/support/threads')).body.map((x: { id: string }) => x.id)).not.toContain(id); // resolved threads leave the default inbox
    expect((await agent.patch(`/staff/support/threads/${id}`, { assigneeId: t.user.id })).status).toBe(400); // travellers cannot be assignees
    expect((await t.post(`/support/threads/${id}/messages`, { body: 'One more question' })).body.status).toBe('OPEN'); // writing again reopens it
    expect(await prisma.auditLog.count({ where: { entityId: id, action: { in: ['SUPPORT_PENDING_TRAVELLER', 'SUPPORT_OPEN', 'SUPPORT_RESOLVED'] } } })).toBe(4);
  });
});
