import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS } from '@hajjly/shared';
import Redis from 'ioredis';
import request from 'supertest';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, cookieFrom, createTestApp, FakeGoogleAuth, FakeOutbox, uniqueEmail } from './helpers';

describe('Auth and identity (email code & Google SSO)', () => {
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
    const res = await request(app.getHttpServer()).post('/api/v1/auth/code/request').send({ email: uniqueEmail('csrf') });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });

  it('returns the standard error shape for unauthenticated and invalid requests', async () => {
    const client = await new Client(app).init();
    const me = await client.get('/me');
    expect(me.status).toBe(401);
    expect(me.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String), details: {} } });

    const bad = await client.post('/auth/code/verify', { email: 'not-an-email', code: '12' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    expect(bad.body.error.details.fields.email).toBeDefined();
    expect(bad.body.error.details.fields.code).toBeDefined();
  });

  it('signs up a traveller with an emailed code, onboards them and records consent', async () => {
    const client = await new Client(app).init();
    const email = uniqueEmail('aisha');

    const sent = await client.post('/auth/code/request', { email: email.toUpperCase() });
    expect(sent.status).toBe(202);
    expect(sent.body).toEqual({ resendAfterSeconds: 60, expiresInSeconds: 600 });
    expect(await prisma.user.count({ where: { email } })).toBe(0); // no account until the code is verified

    const verified = await client.post('/auth/code/verify', { email, code: messages.lastCodeFor(email) });
    expect(verified.status).toBe(200);
    expect(verified.body.needsOnboarding).toBe(true);
    expect(verified.body.user).toMatchObject({ email, emailVerified: true, role: 'TRAVELLER' });
    expect(cookieFrom(verified, 'hj_at')).toBeDefined();
    expect(cookieFrom(verified, 'hj_rt')).toBeDefined();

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
    const events = (await prisma.outboxEvent.findMany({ where: { aggregateId: userId }, orderBy: { createdAt: 'asc' } })).map((e) => e.eventType);
    expect(events).toEqual(['user.registered', 'user.onboarded']);
  });

  it('signs a returning traveller into the same account, and answers a code request the same way for new and known emails', async () => {
    const client = await new Client(app).init();
    const email = uniqueEmail('returning');
    const first = await client.signIn(messages, email);
    await client.post('/auth/logout');
    await redis.del(`ecode:cooldown:SIGN_IN:${email}`);

    const known = await client.post('/auth/code/request', { email });
    const unknown = await client.post('/auth/code/request', { email: uniqueEmail('stranger') });
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);

    const second = await client.post('/auth/code/verify', { email, code: messages.lastCodeFor(email) });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ kind: 'SESSION', user: { id: first.body.user.id, email } });
    expect(await prisma.outboxEvent.count({ where: { aggregateId: first.body.user.id, eventType: 'user.registered' } })).toBe(1);
  });

  it('a code only works for the email it was sent to', async () => {
    const client = await new Client(app).init();
    const [mine, theirs] = [uniqueEmail('mine'), uniqueEmail('theirs')];
    await client.post('/auth/code/request', { email: mine });
    const res = await client.post('/auth/code/verify', { email: theirs, code: messages.lastCodeFor(mine) });
    expect(res.status).toBe(400);
    expect(cookieFrom(res, 'hj_at')).toBeUndefined();
  });

  it('refuses a suspended account even with the right code', async () => {
    const client = await new Client(app).init();
    const email = uniqueEmail('suspended');
    await prisma.user.create({ data: { email, status: 'SUSPENDED' } });
    const res = await client.signIn(messages, email);
    expect(res.status).toBe(403);
    expect(cookieFrom(res, 'hj_at')).toBeUndefined();
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(false);
  });

  it('has no password routes', async () => {
    const client = await new Client(app).init();
    for (const path of ['/auth/register', '/auth/login', '/auth/verify-email', '/auth/password/forgot', '/auth/password/reset', '/me/password']) {
      expect([path, (await client.post(path, {})).status]).toEqual([path, 404]);
    }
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
    await client.post('/auth/code/request', { email });

    const again = await client.post('/auth/code/request', { email });
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe('OTP_RESEND_TOO_SOON');

    expect(await redis.ttl(`ecode:code:SIGN_IN:${email}`)).toBeGreaterThan(590);

    const code = messages.lastCodeFor(email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 5; i++) {
      const res = await client.post('/auth/code/verify', { email, code: wrong });
      expect(res.body.error.code).toBe('OTP_INVALID');
      expect(res.body.error.details.attemptsRemaining).toBe(5 - i);
    }
    const locked = await client.post('/auth/code/verify', { email, code });
    expect(locked.body.error.code).toBe('OTP_EXPIRED');

    // A fresh code works once only.
    await redis.del(`ecode:cooldown:SIGN_IN:${email}`);
    await client.post('/auth/code/request', { email });
    const fresh = messages.lastCodeFor(email);
    expect((await client.post('/auth/code/verify', { email, code: fresh })).status).toBe(200);
    expect((await client.post('/auth/code/verify', { email, code: fresh })).body.error.code).toBe('OTP_EXPIRED');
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

  it('lists active sessions, revokes other devices, and exports NDPA data', async () => {
    const email = uniqueEmail('sec');
    const device1 = await new Client(app).init();
    const s1 = await device1.signIn(messages, email);
    const device1Access = cookieFrom(s1, 'hj_at')!;

    const device2 = await new Client(app).init();
    await redis.del(`ecode:cooldown:SIGN_IN:${email}`);
    await device2.signIn(messages, email);

    // Both sessions appear in /me/sessions
    const list1 = await device2.get('/me/sessions');
    expect(list1.status).toBe(200);
    expect(list1.body.length).toBe(2);
    expect(list1.body.some((x: { current: boolean }) => x.current)).toBe(true);

    // Signing out other devices keeps device2 alive and revokes device1
    const revoked = await device2.post('/me/sessions/revoke-all');
    expect(revoked.status).toBe(204);
    expect((await device2.get('/me')).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api/v1/me').set('Cookie', `hj_at=${device1Access}`)).status).toBe(401);

    // NDPA DSAR export includes profile + consents, excludes secrets, and writes DATA_EXPORTED audit row
    const exported = await device2.get('/me/export');
    expect(exported.status).toBe(200);
    expect(exported.body.profile).toMatchObject({ email, role: 'TRAVELLER' });
    expect(exported.body.profile.passwordHash).toBeUndefined();
    expect(exported.body.profile.mfaSecret).toBeUndefined();
    expect(Array.isArray(exported.body.consents)).toBe(true);
    expect(Array.isArray(exported.body.bookings)).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: 'DATA_EXPORTED', entityId: exported.body.profile.id } })).toBe(1);
  });

  it('reports health', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health');
    expect(res.body).toEqual({ status: 'ok', database: 'ok', redis: 'ok' });
  });
});
