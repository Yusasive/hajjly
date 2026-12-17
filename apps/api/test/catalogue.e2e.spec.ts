import { INestApplication } from '@nestjs/common';
import { DEFAULT_REFUND_SCHEDULE } from '@hajjly/shared';
import Redis from 'ioredis';
import request from 'supertest';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, createTestApp, FakeOutbox, signInStaff, uniqueEmail } from './helpers';

const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

const packageBody = (name = 'Standard Umrah, 10 nights') => ({
  name,
  inclusions: [{ label: 'Return flights Lagos to Jeddah' }, { label: 'Makkah hotel, 7 nights', detail: '5-star, 300 m from Haram' }],
  priceMinor: '450000000', // ₦4,500,000.00
  termsMarkdown: 'Full package terms. Visa fees are non-refundable once submitted. Hotel changes may occur with notice.',
  refundSchedule: DEFAULT_REFUND_SCHEDULE,
});

const cohortBody = (packageId: string, overrides: Record<string, unknown> = {}) => ({
  packageId,
  title: 'Tech Umrah',
  communityTag: 'TECH',
  departureDate: ymd(days(120)),
  returnDate: ymd(days(130)),
  capacity: 30,
  minimumSize: 15,
  paymentDeadline: days(60).toISOString(),
  ...overrides,
});

describe('Cohort catalogue (M2)', () => {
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

  it('runs the M2 demo: onboard operator, package, proposal, publish, browse', async () => {
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });

    // 1. Admin onboards an operator (PENDING) and invites one of its staff.
    const op = await admin.post('/staff/operators', { name: 'Sample Operator Ltd', licenceNumber: 'NAHCON/TO/0001', licenceExpiresAt: ymd(days(400)), contactEmail: 'ops@sample.example', contactPhone: '+2348030000001' });
    expect(op.status).toBe(201);
    expect(op.body.status).toBe('PENDING');
    const opUserEmail = uniqueEmail('operator');
    const withUser = await admin.post(`/staff/operators/${op.body.id}/users`, { email: opUserEmail, firstName: 'Bilal', lastName: 'Operator' });
    expect(withUser.body.users).toHaveLength(1);

    // 2. The operator signs in (email + TOTP), creates a package and proposes a departure.
    const opUser = await prisma.user.findUniqueOrThrow({ where: { email: opUserEmail } });
    expect(opUser).toMatchObject({ role: 'OPERATOR', operatorId: op.body.id });
    await prisma.user.delete({ where: { id: opUser.id } }); // re-create with a known MFA secret for the test
    const { client: operator } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: op.body.id, email: opUserEmail });

    const pkg = await operator.post('/operator/packages', packageBody());
    expect(pkg.status).toBe(201);
    expect(pkg.body).toMatchObject({ serviceFeeMinor: '0', version: 1, locked: false });
    expect(pkg.body.documentChecklist.map((d: { type: string }) => d.type)).toContain('MENINGITIS');

    const proposal = await operator.post('/operator/cohort-proposals', cohortBody(pkg.body.id));
    expect(proposal.status).toBe(201);
    expect(proposal.body.status).toBe('DRAFT');
    expect(proposal.body.publishBlockers.join(' ')).toMatch(/not an active operator.*no Paystack subaccount.*service fee/s);

    // Draft is invisible to the public.
    expect((await request(app.getHttpServer()).get(`/api/v1/cohorts/${proposal.body.slug}`)).status).toBe(404);

    // 3. Admin tries to publish: refused with every reason listed.
    const refused = await admin.post(`/staff/cohorts/${proposal.body.id}/publish`);
    expect(refused.status).toBe(422);
    expect(refused.body.error).toMatchObject({ code: 'PRECONDITION_FAILED' });
    expect(refused.body.error.details.blockers).toHaveLength(3);

    // 4. Admin fixes them: subaccount, activation, service fee. Then publishes.
    await admin.patch(`/staff/operators/${op.body.id}`, { paystackSubaccount: 'ACCT_test123' });
    expect((await admin.post(`/staff/operators/${op.body.id}/status`, { status: 'ACTIVE' })).body.status).toBe('ACTIVE');
    const fee = await admin.patch(`/staff/packages/${pkg.body.id}/service-fee`, { serviceFeeMinor: '2500000' }); // ₦25,000
    expect(fee.body).toMatchObject({ serviceFeeMinor: '2500000', version: 2 });

    const published = await admin.post(`/staff/cohorts/${proposal.body.id}/publish`);
    expect(published.status).toBe(200);
    expect(published.body.status).toBe('OPEN');
    expect(await prisma.auditLog.count({ where: { action: 'COHORT_OPEN', entityId: proposal.body.id } })).toBe(1);
    expect(await prisma.outboxEvent.count({ where: { eventType: 'cohort.open', aggregateId: proposal.body.id } })).toBe(1);

    // 5. A traveller finds it by month and community and reads the full price and terms.
    const month = ymd(days(120)).slice(0, 7);
    const list = await request(app.getHttpServer()).get(`/api/v1/cohorts?month=${month}&community=TECH`);
    const found = list.body.items.find((c: { id: string }) => c.id === proposal.body.id);
    expect(found).toMatchObject({
      seatsLeft: 30,
      operatorName: 'Sample Operator Ltd',
      price: { packagePrice: { amountMinor: '450000000' }, serviceFee: { amountMinor: '2500000' }, total: { amountMinor: '452500000', currency: 'NGN' } },
    });

    const detail = await request(app.getHttpServer()).get(`/api/v1/cohorts/${proposal.body.slug}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ termsVersion: 2, operator: { licenceNumber: 'NAHCON/TO/0001' }, holdHours: 48 });
    expect(detail.body.refundPolicy[0]).toMatch(/^Cancel 61 days or more before departure: 90% of the package price is refunded/);
    expect(detail.body).not.toHaveProperty('groupInviteUrl');

    const seats = await request(app.getHttpServer()).get(`/api/v1/cohorts/${proposal.body.id}/seats`);
    expect(seats.headers['cache-control']).toBe('no-store');
    expect(seats.body).toMatchObject({ seatsLeft: 30, status: 'OPEN' });

    // 6. Once published: operator can no longer edit the package; structure is frozen; title and invite link can change.
    const locked = await operator.patch(`/operator/packages/${pkg.body.id}`, { name: 'Changed' });
    expect(locked.status).toBe(409);
    const frozen = await admin.patch(`/staff/cohorts/${proposal.body.id}`, { capacity: 40 });
    expect(frozen.status).toBe(409);
    const retitled = await admin.patch(`/staff/cohorts/${proposal.body.id}`, { title: 'Tech Umrah (Ramadan)', groupInviteUrl: 'https://chat.whatsapp.com/AbCdEf123' });
    expect(retitled.body).toMatchObject({ title: 'Tech Umrah (Ramadan)', hasGroupInvite: true });
    const raw = await prisma.cohort.findUniqueOrThrow({ where: { id: proposal.body.id } });
    expect(raw.groupInviteUrl).toMatch(/^v1\./); // encrypted at rest

    // 7. Confirming needs the minimum paid; a published cohort can be cancelled (M6: refunds follow), and not reopened.
    expect((await admin.post(`/staff/cohorts/${proposal.body.id}/confirm`, {})).status).toBe(422);
    const cancelOpen = await admin.post(`/staff/cohorts/${proposal.body.id}/cancel`, { reason: 'Testing cancellation rules' });
    expect(cancelOpen.body.status).toBe('CANCELLED');
    expect((await admin.post(`/staff/cohorts/${proposal.body.id}/publish`, {})).status).toBe(409);
  });

  it('keeps operators inside their own data and enforces roles', async () => {
    const [opA, opB] = await Promise.all(
      ['A', 'B'].map((n) => prisma.operator.create({ data: { name: `Operator ${n}`, licenceNumber: `LIC-${n}`, contactEmail: `${n}@x.example`, contactPhone: '+2348030000000' } })),
    );
    const { client: a } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: opA!.id });
    const { client: b } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: opB!.id });
    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const traveller = await new Client(app).init();
    await traveller.signIn(messages);

    const pkgA = (await a.post('/operator/packages', packageBody('A package'))).body;
    const cohortA = (await a.post('/operator/cohort-proposals', cohortBody(pkgA.id))).body;

    // B cannot read, edit or propose against A's package, nor see A's cohort (404, so IDs cannot be probed).
    expect((await b.get(`/operator/packages/${pkgA.id}`)).status).toBe(404);
    expect((await b.patch(`/operator/packages/${pkgA.id}`, { name: 'hijack' })).status).toBe(404);
    expect((await b.post('/operator/cohort-proposals', cohortBody(pkgA.id))).status).toBe(404);
    expect((await b.get(`/operator/cohorts/${cohortA.id}`)).status).toBe(404);
    expect((await b.get('/operator/packages')).body).toEqual([]);

    // Operators cannot set the Hajjly fee or use staff routes.
    expect((await a.patch(`/staff/packages/${pkgA.id}/service-fee`, { serviceFeeMinor: '1' })).status).toBe(403);
    expect((await a.get('/staff/cohorts')).status).toBe(403);

    // Agents can view, not publish or create.
    expect((await agent.get('/staff/cohorts')).status).toBe(200);
    expect((await agent.post(`/staff/cohorts/${cohortA.id}/publish`)).status).toBe(403);
    expect((await agent.post('/staff/operators', { name: 'X' })).status).toBe(403);

    // Travellers and anonymous users stay out.
    expect((await traveller.get('/operator/packages')).status).toBe(403);
    expect((await traveller.get('/staff/operators')).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/api/v1/staff/cohorts')).status).toBe(401);
  });

  it('filters and pages the public list', async () => {
    const op = await prisma.operator.create({ data: { name: 'Filter Ops', licenceNumber: 'LIC-F', contactEmail: 'f@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: 'ACCT_f' } });
    const pkg = await prisma.package.create({
      data: { operatorId: op.id, name: 'Budget Umrah', inclusions: [], priceMinor: 300_000_00n, serviceFeeMinor: 20_000_00n, termsMarkdown: 'x'.repeat(60), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: [{ type: 'PASSPORT', label: 'Passport', required: true }] },
    });
    const base = { packageId: pkg.id, departureDate: days(200), returnDate: days(210), capacity: 10, minimumSize: 5, paymentDeadline: days(150), status: 'OPEN' as const };
    const ids = [];
    for (const [i, tag] of ['STUDENTS', 'STUDENTS', null].entries()) {
      const c = await prisma.cohort.create({ data: { ...base, title: `Filter ${i}`, slug: `filter-${Date.now()}-${i}`, communityTag: tag, departureDate: days(200 + i) } });
      ids.push(c.id);
    }
    await prisma.cohort.update({ where: { id: ids[1]! }, data: { seatsTaken: 10, status: 'FULL' } });
    const month = ymd(days(200)).slice(0, 7);
    const q = (s: string) => request(app.getHttpServer()).get(`/api/v1/cohorts?month=${month}&${s}`).then((r) => r.body);

    const students = await q('community=STUDENTS');
    expect(students.items.map((c: { id: string }) => c.id)).toEqual(expect.arrayContaining([ids[0], ids[1]]));
    expect(students.items.map((c: { id: string }) => c.id)).not.toContain(ids[2]);

    const open = await q('community=OPEN');
    expect(open.items.map((c: { id: string }) => c.id)).toContain(ids[2]);

    const withSeats = await q('community=STUDENTS&hasSeats=true');
    expect(withSeats.items.map((c: { id: string }) => c.id)).not.toContain(ids[1]);

    // Total is ₦320,000 (32,000,000 kobo): a min price above it excludes these cohorts.
    expect((await q('community=STUDENTS&minPrice=32000001')).items.map((c: { id: string }) => c.id)).not.toContain(ids[0]);
    expect((await q('community=STUDENTS&maxPrice=32000000')).items.map((c: { id: string }) => c.id)).toContain(ids[0]);

    const page1 = await q('community=STUDENTS&limit=1');
    expect(page1.items).toHaveLength(1);
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await q(`community=STUDENTS&limit=1&cursor=${page1.nextCursor}`);
    expect(page2.items[0].id).not.toBe(page1.items[0].id);

    expect((await request(app.getHttpServer()).get('/api/v1/cohorts?month=2027-13')).status).toBe(400);
  });
});
