import { INestApplication } from '@nestjs/common';
import Redis from 'ioredis';
import request from 'supertest';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, cookieFrom, createTestApp, FakeGoogleAuth, FakeOutbox, signInStaff, totpNow, uniqueEmail } from './helpers';

describe('Staff and operator MFA (email code + TOTP)', () => {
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

  async function codeStep(email: string) {
    await redis.del(`ecode:cooldown:SIGN_IN:${email}`);
    const client = await new Client(app).init();
    const res = await client.signIn(messages, email);
    return { client, res };
  }

  it('enrols an authenticator on first sign-in, then requires it every time', async () => {
    const email = uniqueEmail('admin');
    const admin = await prisma.user.create({ data: { email, role: 'ADMIN', firstName: 'Amina', lastName: 'Admin', emailVerified: true, onboardedAt: new Date() } });

    const { client, res: challenge } = await codeStep(email);
    expect(challenge.status).toBe(200);
    expect(challenge.body).toMatchObject({ kind: 'MFA_REQUIRED', enrolmentRequired: true });
    expect(cookieFrom(challenge, 'hj_at')).toBeUndefined(); // no session after the email code alone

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
    const again = await codeStep(email);
    expect(again.res.body).toMatchObject({ kind: 'MFA_REQUIRED', enrolmentRequired: false });
    const replay = await again.client.post('/auth/mfa/verify', { mfaToken: again.res.body.mfaToken, code: totpNow(secret) });
    expect(replay.body.error.message).toMatch(/already used/);
    const next = await again.client.post('/auth/mfa/verify', { mfaToken: again.res.body.mfaToken, code: totpNow(secret, 1) });
    expect(next.status).toBe(200);

    // The same challenge token cannot complete a second sign-in.
    const reuse = await again.client.post('/auth/mfa/verify', { mfaToken: again.res.body.mfaToken, code: totpNow(secret, -1) });
    expect(reuse.status).toBe(401);
  });

  it('operators keep recovery codes for a lost phone, but cannot turn two-step sign-in off', async () => {
    const email = uniqueEmail('operator');
    const operator = await prisma.operator.create({ data: { name: 'Lost Phone Travels', licenceNumber: `LP-${Date.now()}`, contactEmail: email, contactPhone: '+2348030000009', status: 'ACTIVE' } });
    await prisma.user.create({ data: { email, role: 'OPERATOR', operatorId: operator.id, emailVerified: true, onboardedAt: new Date() } });
    const { client, res: challenge } = await codeStep(email);
    const { mfaToken } = challenge.body;
    const { secret } = (await client.post('/auth/mfa/enrol', { mfaToken })).body;
    expect((await client.post('/auth/mfa/verify', { mfaToken, code: totpNow(secret) })).status).toBe(200);

    expect((await client.get('/me/two-step')).body).toEqual({ enabled: true, recoveryCodesLeft: 0 });
    expect((await client.post('/me/two-step/recovery-codes', { code: totpNow(secret) })).status).toBe(400); // that code signed them in
    const { codes } = (await client.post('/me/two-step/recovery-codes', { code: totpNow(secret, 1) })).body;
    expect(codes).toHaveLength(8);
    expect((await client.post('/me/two-step/off', { code: codes[0] })).status).toBe(403);
    expect((await client.post('/me/two-step/start')).status).toBe(403);

    const lost = await codeStep(email);
    const signIn = await lost.client.post('/auth/mfa/verify', { mfaToken: lost.res.body.mfaToken, code: codes[0] });
    expect(signIn.body).toMatchObject({ kind: 'SESSION', user: { role: 'OPERATOR' } });
    expect((await lost.client.get('/me/two-step')).body).toEqual({ enabled: true, recoveryCodesLeft: 7 });
  });

  it('an MFA challenge token is not a session', async () => {
    const email = uniqueEmail('agent');
    await prisma.user.create({ data: { email, role: 'AGENT', emailVerified: true } });
    const { res } = await codeStep(email);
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
    const { userId, secret } = await signInStaff(app, messages, { role: 'AGENT' });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const { client, res } = await codeStep(user.email!);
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
