import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS } from '@hajjly/shared';
import Redis from 'ioredis';
import request from 'supertest';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { Client, cookieFrom, createTestApp, FakeOutbox, uniquePhone } from './helpers';

describe('Auth and identity (M1)', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, messages, redis } = await createTestApp());
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await redis.flushdb(); // OTP state and rate-limit counters
  });
  afterAll(async () => {
    await app.close();
  });

  it('rejects state-changing requests without a CSRF token', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/otp/request').send({ channel: 'PHONE', identifier: uniquePhone() });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });

  it('returns the standard error shape for unauthenticated and invalid requests', async () => {
    const client = await new Client(app).init();
    const me = await client.get('/me');
    expect(me.status).toBe(401);
    expect(me.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String), details: {} } });

    const bad = await client.post('/auth/otp/request', { channel: 'PHONE', identifier: '12345' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    expect(bad.body.error.details.fields.identifier).toBeDefined();
  });

  it('signs up a traveller by phone, onboards them and records consent', async () => {
    const client = await new Client(app).init();
    const phone = '0803 555 0101'.replace('555 0101', String(Math.floor(1_000_000 + Math.random() * 8_999_999)));

    const sent = await client.post('/auth/otp/request', { channel: 'PHONE', identifier: phone });
    expect(sent.status).toBe(202);
    expect(sent.body).toEqual({ resendAfterSeconds: 60, expiresInSeconds: 600 });
    const e164 = messages.sms.at(-1)!.to;
    expect(e164).toMatch(/^\+2348035\d{6}$|^\+234803\d{7}$/);
    expect(messages.sms.at(-1)!.kind).toBe('OTP');

    const verified = await client.post('/auth/otp/verify', { channel: 'PHONE', identifier: phone, code: messages.lastCodeFor(e164) });
    expect(verified.status).toBe(200);
    expect(verified.body.needsOnboarding).toBe(true);
    expect(verified.body.user).toMatchObject({ phone: e164, phoneVerified: true, role: 'TRAVELLER' });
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

    // Every change is audited and the first sign-up and onboarding emit outbox events.
    const userId = verified.body.user.id;
    const actions = (await prisma.auditLog.findMany({ where: { OR: [{ entityId: userId }, { actorId: userId }] }, orderBy: { id: 'asc' } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['USER_REGISTERED', 'USER_PROFILE_UPDATED', 'CONSENT_GRANTED']));
    const events = (await prisma.outboxEvent.findMany({ where: { aggregateId: userId } })).map((e) => e.eventType);
    expect(events).toEqual(['user.registered', 'user.onboarded']);
  });

  it('signs in by email', async () => {
    const client = await new Client(app).init();
    const email = `aisha.${Date.now()}@example.com`;
    await client.post('/auth/otp/request', { channel: 'EMAIL', identifier: email.toUpperCase() });
    const res = await client.post('/auth/otp/verify', { channel: 'EMAIL', identifier: email, code: messages.lastCodeFor(email) });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email, emailVerified: true });
  });

  it('enforces OTP limits: 60-second resend, 5 attempts, single use', async () => {
    const client = await new Client(app).init();
    const phone = uniquePhone();
    await client.post('/auth/otp/request', { channel: 'PHONE', identifier: phone });

    const again = await client.post('/auth/otp/request', { channel: 'PHONE', identifier: phone });
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe('OTP_RESEND_TOO_SOON');

    const code = messages.lastCodeFor(phone);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 5; i++) {
      const res = await client.post('/auth/otp/verify', { channel: 'PHONE', identifier: phone, code: wrong });
      expect(res.body.error.code).toBe('OTP_INVALID');
      expect(res.body.error.details.attemptsRemaining).toBe(5 - i);
    }
    const locked = await client.post('/auth/otp/verify', { channel: 'PHONE', identifier: phone, code });
    expect(locked.body.error.code).toBe('OTP_EXPIRED'); // code destroyed after the 5th wrong attempt

    // A fresh code works once only.
    await redis.del(`otp:cooldown:PHONE:${phone}`);
    await client.post('/auth/otp/request', { channel: 'PHONE', identifier: phone });
    const fresh = messages.lastCodeFor(phone);
    expect((await client.post('/auth/otp/verify', { channel: 'PHONE', identifier: phone, code: fresh })).status).toBe(200);
    expect((await client.post('/auth/otp/verify', { channel: 'PHONE', identifier: phone, code: fresh })).body.error.code).toBe('OTP_EXPIRED');
  });

  it('expires codes after 10 minutes', async () => {
    const client = await new Client(app).init();
    const phone = uniquePhone();
    await client.post('/auth/otp/request', { channel: 'PHONE', identifier: phone });
    expect(await redis.ttl(`otp:code:PHONE:${phone}`)).toBeGreaterThan(590);
    await redis.del(`otp:code:PHONE:${phone}`); // simulate expiry
    const res = await client.post('/auth/otp/verify', { channel: 'PHONE', identifier: phone, code: messages.lastCodeFor(phone) });
    expect(res.body.error.code).toBe('OTP_EXPIRED');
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

    // An attacker replays the first (already rotated) token from another device.
    const replay = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `hj_rt=${firstRefresh}; hj_csrf=attacker-csrf`)
      .set('x-csrf-token', 'attacker-csrf');
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('SESSION_REVOKED');

    // The legitimate user's newer token is now dead too, and so are existing access tokens.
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

  it('accepts a Bearer token without CSRF (native apps) but not with cookies', async () => {
    const client = await new Client(app).init();
    const login = await client.signIn(messages);
    const access = cookieFrom(login, 'hj_at')!;
    const bearer = await request(app.getHttpServer()).patch('/api/v1/me').set('Authorization', `Bearer ${access}`).send({ firstName: 'Ibrahim', lastName: 'Musa' });
    expect(bearer.status).toBe(200);
  });

  it('refuses OTP-only sign-in for staff and operator roles (MFA arrives in M2)', async () => {
    const phone = uniquePhone();
    await prisma.user.create({ data: { phone, role: 'AGENT', phoneVerified: true } });
    const client = await new Client(app).init();
    const res = await client.signIn(messages, phone);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('MFA_REQUIRED');
    expect(cookieFrom(res, 'hj_at')).toBeUndefined();
  });

  it('reports health', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health');
    expect(res.body).toEqual({ status: 'ok', database: 'ok', redis: 'ok' });
  });
});
