import { INestApplication } from '@nestjs/common';
import Redis from 'ioredis';
import request from 'supertest';
import { hashPassword } from '../src/modules/identity';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, cookieFrom, createTestApp, FakeGoogleAuth, FakeOutbox, signInStaff, totpNow, uniqueEmail } from './helpers';

describe('Staff and operator MFA (Email+Password + TOTP)', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let google: FakeGoogleAuth;

  beforeAll(async () => {
    ({ app, messages, redis, google } = await createTestApp());
    prisma = app.get(PrismaService);
  });
  beforeEach(() => redis.flushdb());
  afterAll(() => app.close());

  async function passwordStep(email: string, password = 'StaffPass123!') {
    const client = await new Client(app).init();
    const res = await client.post('/auth/login', { email, password });
    return { client, res };
  }

  it('enrols an authenticator on first sign-in, then requires it every time', async () => {
    const email = uniqueEmail('admin');
    const passwordHash = await hashPassword('StaffPass123!');
    const admin = await prisma.user.create({ data: { email, passwordHash, role: 'ADMIN', firstName: 'Amina', lastName: 'Admin', emailVerified: true, onboardedAt: new Date() } });

    const { client, res: challenge } = await passwordStep(email);
    expect(challenge.status).toBe(200);
    expect(challenge.body).toMatchObject({ kind: 'MFA_REQUIRED', enrolmentRequired: true });
    expect(cookieFrom(challenge, 'hj_at')).toBeUndefined(); // no session after password alone

    const enrol = await client.post('/auth/mfa/enrol', { mfaToken: challenge.body.mfaToken });
    expect(enrol.status).toBe(200);
    expect(enrol.body.otpauthUrl).toContain('otpauth://totp/Hajjly');
    const secret: string = enrol.body.secret;

    const wrong = await client.post('/auth/mfa/verify', { mfaToken: challenge.body.mfaToken, code: totpNow(secret) === '000000' ? '111111' : '000000' });
    expect(wrong.body.error.code).toBe('MFA_INVALID');

    const ok = await client.post('/auth/mfa/verify', { mfaToken: challenge.body.mfaToken, code: totpNow(secret) });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ kind: 'SESSION', user: { role: 'ADMIN' } });
    expect(cookieFrom(ok, 'hj_at')).toBeDefined();

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(stored.mfaSecret).toMatch(/^v1\.k1\./);
    expect(stored.mfaSecret).not.toContain(secret);
    expect(await prisma.auditLog.count({ where: { action: 'MFA_ENROLLED', entityId: admin.id } })).toBe(1);

    // Next sign-in: no enrolment; the code just used is refused (replay), the next one works.
    const again = await passwordStep(email);
    expect(again.res.body).toMatchObject({ kind: 'MFA_REQUIRED', enrolmentRequired: false });
    const replay = await again.client.post('/auth/mfa/verify', { mfaToken: again.res.body.mfaToken, code: totpNow(secret) });
    expect(replay.body.error.message).toMatch(/already used/);
    const next = await again.client.post('/auth/mfa/verify', { mfaToken: again.res.body.mfaToken, code: totpNow(secret, 1) });
    expect(next.status).toBe(200);

    // The same challenge token cannot complete a second sign-in.
    const reuse = await again.client.post('/auth/mfa/verify', { mfaToken: again.res.body.mfaToken, code: totpNow(secret, -1) });
    expect(reuse.status).toBe(401);
  });

  it('an MFA challenge token is not a session', async () => {
    const email = uniqueEmail('agent');
    await prisma.user.create({ data: { email, passwordHash: await hashPassword('StaffPass123!'), role: 'AGENT', emailVerified: true } });
    const { res } = await passwordStep(email);
    const me = await request(app.getHttpServer()).get('/api/v1/me').set('Authorization', `Bearer ${res.body.mfaToken}`);
    expect(me.status).toBe(401);
  });

  it('staff cannot bypass MFA using Google SSO', async () => {
    const email = uniqueEmail('agent.google');
    await prisma.user.create({ data: { email, role: 'AGENT', emailVerified: true } });
    const token = google.register('google-staff-bypass-token-1234567890', { sub: `sub-${Date.now()}`, email });
    const client = await new Client(app).init();
    const res = await client.post('/auth/google', { idToken: token });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('GOOGLE_SSO_NOT_ALLOWED');
  });

  it('locks the challenge after 5 wrong codes', async () => {
    const { userId, secret, password } = await signInStaff(app, messages, { role: 'AGENT' });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const { client, res } = await passwordStep(user.email!, password);
    const bad = totpNow(secret) === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await client.post('/auth/mfa/verify', { mfaToken: res.body.mfaToken, code: bad });
    const locked = await client.post('/auth/mfa/verify', { mfaToken: res.body.mfaToken, code: totpNow(secret, 1) });
    expect(locked.body.error.message).toMatch(/Too many/);
  });

  it('admins manage staff: create, suspend (signs them out), reset MFA', async () => {
    const { client: admin } = await signInStaff(app, messages, { role: 'ADMIN' });
    const { client: agentClient, userId: agentId } = await signInStaff(app, messages, { role: 'AGENT' });

    const created = await admin.post('/staff/staff-users', { email: uniqueEmail('new.agent'), firstName: 'Ibrahim', lastName: 'Musa', role: 'AGENT' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ role: 'AGENT', mfaEnrolled: false });

    // Agents cannot manage staff.
    expect((await agentClient.get('/staff/staff-users')).status).toBe(403);

    const suspended = await admin.post(`/staff/staff-users/${agentId}/status`, { status: 'SUSPENDED' });
    expect(suspended.body.status).toBe('SUSPENDED');
    expect((await agentClient.get('/staff/cohorts')).status).toBe(401); // session revoked

    const reset = await admin.post(`/staff/staff-users/${created.body.id}/reset-mfa`);
    expect(reset.status).toBe(204);
  });
});
