import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS } from '@hajjly/shared';
import Redis from 'ioredis';
import request from 'supertest';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, cookieFrom, createTestApp, FakeGoogleAuth, FakeOutbox, uniqueEmail } from './helpers';

describe('Auth and identity (Email+Password & Google SSO)', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;
  let google: FakeGoogleAuth;

  beforeAll(async () => {
    ({ app, messages, redis, google } = await createTestApp());
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await redis.flushdb();
  });
  afterAll(async () => {
    await app.close();
  });

  it('rejects state-changing requests without a CSRF token', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: uniqueEmail('csrf'), password: 'Password1' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });

  it('returns the standard error shape for unauthenticated and invalid requests', async () => {
    const client = await new Client(app).init();
    const me = await client.get('/me');
    expect(me.status).toBe(401);
    expect(me.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String), details: {} } });

    const bad = await client.post('/auth/register', { email: 'not-an-email', password: 'short' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    expect(bad.body.error.details.fields.email).toBeDefined();
    expect(bad.body.error.details.fields.password).toBeDefined();
  });

  it('signs up a traveller with email+password, verifies email, onboards them and records consent', async () => {
    const client = await new Client(app).init();
    const email = uniqueEmail('aisha');

    const reg = await client.post('/auth/register', { email: email.toUpperCase(), password: 'Password1!', firstName: 'Aisha', lastName: 'Bello' });
    expect(reg.status).toBe(201);
    expect(reg.body).toMatchObject({ email, verificationRequired: true, resendAfterSeconds: 60, expiresInSeconds: 600 });

    // Login before email verification is blocked.
    const unverifiedLogin = await client.post('/auth/login', { email, password: 'Password1!' });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const verified = await client.post('/auth/verify-email', { email, code: messages.lastCodeFor(email) });
    expect(verified.status).toBe(200);
    expect(verified.body.needsOnboarding).toBe(true);
    expect(verified.body.user).toMatchObject({ email, emailVerified: true, role: 'TRAVELLER' });
    expect(cookieFrom(verified, 'hj_at')).toBeDefined();
    expect(cookieFrom(verified, 'hj_rt')).toBeDefined();

    // Duplicate registration of verified email is rejected.
    const dup = await client.post('/auth/register', { email, password: 'AnotherPassword1!' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');

    const profile = await client.patch('/me', { firstName: 'Aisha', lastName: 'Bello', profession: 'Product designer', city: 'Lagos', communityTags: ['TECH'] });
    expect(profile.status).toBe(200);
    expect(profile.body.onboardedAt).not.toBeNull();

    const staleConsent = await client.post('/me/consents', { type: 'PRIVACY_NOTICE', version: '1999-01-01', granted: true });
    expect(staleConsent.status).toBe(400);

    const consent = await client.post('/me/consents', { type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true });
    expect(consent.status).toBe(201);
    expect(consent.body.consents).toEqual([{ type: 'PRIVACY_NOTICE', version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true }]);

    const refreshed = await client.post('/auth/refresh');
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.needsOnboarding).toBe(false);

    // Every change is audited and registration + onboarding emit outbox events.
    const userId = verified.body.user.id;
    const actions = (await prisma.auditLog.findMany({ where: { OR: [{ entityId: userId }, { actorId: userId }] }, orderBy: { id: 'asc' } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['USER_REGISTERED', 'USER_PROFILE_UPDATED', 'CONSENT_GRANTED']));
    const events = (await prisma.outboxEvent.findMany({ where: { aggregateId: userId } })).map((e) => e.eventType);
    expect(events).toEqual(['user.registered', 'user.onboarded']);
  });

  it('logs in with email and password, and rejects wrong credentials', async () => {
    const client = await new Client(app).init();
    const email = uniqueEmail('login');
    await client.signIn(messages, email, 'CorrectPass1!');
    await client.post('/auth/logout');

    const wrong = await client.post('/auth/login', { email, password: 'WrongPassword1!' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    const ok = await client.post('/auth/login', { email, password: 'CorrectPass1!' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ kind: 'SESSION', user: { email, emailVerified: true } });
  });

  it('supports forgot password and reset password, revoking active sessions', async () => {
    const client = await new Client(app).init();
    const email = uniqueEmail('reset');
    const session = await client.signIn(messages, email, 'OldPassword1!');
    const oldAccess = cookieFrom(session, 'hj_at')!;

    const forgot = await client.post('/auth/password/forgot', { email });
    expect(forgot.status).toBe(202);
    const resetCode = messages.lastCodeFor(email);

    const reset = await client.post('/auth/password/reset', { email, code: resetCode, newPassword: 'NewPassword2!' });
    expect(reset.status).toBe(204);

    // Old session is revoked after password reset.
    const staleMe = await request(app.getHttpServer()).get('/api/v1/me').set('Cookie', `hj_at=${oldAccess}`);
    expect(staleMe.status).toBe(401);

    // Old password fails; new password succeeds.
    expect((await client.post('/auth/login', { email, password: 'OldPassword1!' })).status).toBe(401);
    const relogin = await client.post('/auth/login', { email, password: 'NewPassword2!' });
    expect(relogin.status).toBe(200);
    expect(relogin.body.kind).toBe('SESSION');
  });

  it('signs up and signs in travellers with Google SSO, and blocks staff from Google SSO', async () => {
    const client = await new Client(app).init();
    const email = uniqueEmail('google');
    const token = google.register('google-id-token-traveller-1234567890', {
      sub: `google-sub-${Date.now()}`,
      email,
      firstName: 'Zainab',
      lastName: 'Yusuf',
    });

    const first = await client.post('/auth/google', { idToken: token });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      kind: 'SESSION',
      needsOnboarding: true,
      user: { email, emailVerified: true, firstName: 'Zainab', lastName: 'Yusuf', role: 'TRAVELLER' },
    });

    // Returning sign-in reuses the same user.
    const second = await client.post('/auth/google', { idToken: token });
    expect(second.status).toBe(200);
    expect(second.body.user.id).toBe(first.body.user.id);

    // Staff/Operator accounts cannot use Google SSO.
    const staffEmail = uniqueEmail('staff.google');
    await prisma.user.create({ data: { email: staffEmail, role: 'AGENT', emailVerified: true } });
    const staffToken = google.register('google-id-token-staff-1234567890', { sub: `google-sub-staff-${Date.now()}`, email: staffEmail });
    const denied = await client.post('/auth/google', { idToken: staffToken });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('GOOGLE_SSO_NOT_ALLOWED');
  });

  it('enforces verification code limits: 60-second resend, 5 attempts, single use, 10-minute expiry', async () => {
    const client = await new Client(app).init();
    const email = uniqueEmail('limits');
    await client.post('/auth/register', { email, password: 'Password1!' });

    const again = await client.post('/auth/verify-email/resend', { email });
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe('OTP_RESEND_TOO_SOON');

    expect(await redis.ttl(`ecode:code:VERIFY_EMAIL:${email}`)).toBeGreaterThan(590);

    const code = messages.lastCodeFor(email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 5; i++) {
      const res = await client.post('/auth/verify-email', { email, code: wrong });
      expect(res.body.error.code).toBe('OTP_INVALID');
      expect(res.body.error.details.attemptsRemaining).toBe(5 - i);
    }
    const locked = await client.post('/auth/verify-email', { email, code });
    expect(locked.body.error.code).toBe('OTP_EXPIRED');

    // A fresh code works once only.
    await redis.del(`ecode:cooldown:VERIFY_EMAIL:${email}`);
    await client.post('/auth/verify-email/resend', { email });
    const fresh = messages.lastCodeFor(email);
    expect((await client.post('/auth/verify-email', { email, code: fresh })).status).toBe(200);
    expect((await client.post('/auth/verify-email', { email, code: fresh })).body.error.code).toBe('OTP_EXPIRED');
  });

  it('revokes the whole token family when a rotated refresh token is reused', async () => {
    const client = await new Client(app).init();
    const login = await client.signIn(messages);
    const firstRefresh = cookieFrom(login, 'hj_rt')!;
    const firstAccess = cookieFrom(login, 'hj_at')!;

    const rotated = await client.post('/auth/refresh');
    expect(rotated.status).toBe(200);
    const secondRefresh = cookieFrom(rotated, 'hj_rt')!;
    expect(secondRefresh).not.toBe(firstRefresh);

    const replay = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `hj_rt=${firstRefresh}; hj_csrf=attacker-csrf`)
      .set('x-csrf-token', 'attacker-csrf');
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('SESSION_REVOKED');

    const legit = await client.post('/auth/refresh');
    expect(legit.status).toBe(401);
    const me = await request(app.getHttpServer()).get('/api/v1/me').set('Cookie', `hj_at=${firstAccess}`);
    expect(me.status).toBe(401);

    const userId = login.body.user.id;
    const tokens = await prisma.refreshToken.findMany({ where: { userId } });
    expect(tokens).toHaveLength(2);
    expect(tokens.every((t) => t.revokedAt)).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: 'SESSION_REUSE_DETECTED', actorId: userId } })).toBeGreaterThan(0);
  });

  it('logout revokes the session', async () => {
    const client = await new Client(app).init();
    const login = await client.signIn(messages);
    const access = cookieFrom(login, 'hj_at')!;
    expect((await client.post('/auth/logout')).status).toBe(204);
    const me = await request(app.getHttpServer()).get('/api/v1/me').set('Cookie', `hj_at=${access}`);
    expect(me.status).toBe(401);
  });

  it('accepts a Bearer token without CSRF (native apps)', async () => {
    const client = await new Client(app).init();
    const login = await client.signIn(messages);
    const access = cookieFrom(login, 'hj_at')!;
    const bearer = await request(app.getHttpServer()).patch('/api/v1/me').set('Authorization', `Bearer ${access}`).send({ firstName: 'Ibrahim', lastName: 'Musa' });
    expect(bearer.status).toBe(200);
  });

  it('reports health', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health');
    expect(res.body).toEqual({ status: 'ok', database: 'ok', redis: 'ok' });
  });
});
