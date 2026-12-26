import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request, { Response } from 'supertest';
import { AppModule } from '../src/app.module';
import { configureHttp } from '../src/bootstrap';
import { EMAIL_PROVIDER, EmailMessage } from '../src/integrations/email/email.provider';
import { GOOGLE_AUTH_PROVIDER, type GoogleAuthProvider, type GoogleIdentity } from '../src/integrations/google/google-auth.provider';
import { SMS_PROVIDER, SmsMessage } from '../src/integrations/sms/sms.provider';
import { FILE_STORAGE } from '../src/integrations/storage/file-storage';
import { ApiError } from '../src/platform/http/api-error';
import { REDIS } from '../src/platform/redis/redis.module';
import { FieldCipher } from '../src/platform/crypto/field-cipher';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { base32Decode, generateTotpSecret, hotp, totpStep } from '../src/modules/identity/auth/totp';

/** Captures outgoing messages instead of sending them. */
export class FakeOutbox {
  sms: SmsMessage[] = [];
  email: EmailMessage[] = [];

  lastCodeFor(identifier: string): string {
    const all = [...this.sms.filter((m) => m.to === identifier).map((m) => m.body), ...this.email.filter((m) => m.to === identifier).map((m) => m.text)];
    const match = all.at(-1)?.match(/code is (\d{6})/);
    if (!match?.[1]) throw new Error(`No code sent to ${identifier}`);
    return match[1];
  }
}

/** In-memory Google ID token verifier for tests. */
export class FakeGoogleAuth implements GoogleAuthProvider {
  readonly tokens = new Map<string, GoogleIdentity>();

  register(idToken: string, identity: GoogleIdentity): string {
    this.tokens.set(idToken, identity);
    return idToken;
  }

  async verifyIdToken(idToken: string): Promise<GoogleIdentity> {
    const id = this.tokens.get(idToken);
    if (!id) throw new ApiError('INVALID_CREDENTIALS', 'Google sign-in token is invalid or expired.', 401);
    return id;
  }
}

/** In-memory stand-in for S3, including multipart uploads. Tests "upload" with put() and putPart(). */
export class MemoryStorage {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  readonly uploads = new Map<string, { bucket: string; key: string; contentType: string; parts: Map<number, Buffer> }>();
  private uploadSeq = 0;

  async put(bucket: string, key: string, body: Buffer, contentType: string) {
    this.objects.set(`${bucket}/${key}`, { body, contentType });
  }
  async get(bucket: string, key: string) {
    const o = this.objects.get(`${bucket}/${key}`);
    if (!o) throw new Error('NoSuchKey');
    return o.body;
  }
  async head(bucket: string, key: string) {
    const o = this.objects.get(`${bucket}/${key}`);
    return o ? { size: o.body.length, contentType: o.contentType } : null;
  }
  async delete(bucket: string, key: string) {
    this.objects.delete(`${bucket}/${key}`);
  }
  async presignGet(bucket: string, key: string, ttl: number) {
    return `https://files.test/${bucket}/${key}?ttl=${ttl}`;
  }
  async presignPost(bucket: string, key: string, opts: { contentType: string; maxBytes: number; ttlSeconds: number }) {
    return { url: `https://files.test/${bucket}`, fields: { key, 'Content-Type': opts.contentType, 'x-max-bytes': String(opts.maxBytes) } };
  }
  async createMultipart(bucket: string, key: string, contentType: string) {
    const id = `upload-${++this.uploadSeq}`;
    this.uploads.set(id, { bucket, key, contentType, parts: new Map() });
    return id;
  }
  async presignPart(bucket: string, key: string, uploadId: string, partNumber: number, ttl: number) {
    return `https://files.test/${bucket}/${key}?uploadId=${uploadId}&partNumber=${partNumber}&ttl=${ttl}`;
  }
  async listParts(_bucket: string, _key: string, uploadId: string) {
    const u = this.uploads.get(uploadId);
    if (!u) throw new Error('NoSuchUpload');
    return [...u.parts.entries()].map(([partNumber, b]) => ({ partNumber, size: b.length, etag: `"etag-${partNumber}"` }));
  }
  async completeMultipart(bucket: string, key: string, uploadId: string, parts: { partNumber: number }[]) {
    const u = this.uploads.get(uploadId);
    if (!u) throw new Error('NoSuchUpload');
    const body = Buffer.concat([...parts].sort((a, b) => a.partNumber - b.partNumber).map((p) => u.parts.get(p.partNumber)!));
    this.objects.set(`${bucket}/${key}`, { body, contentType: u.contentType });
    this.uploads.delete(uploadId);
  }
  async abortMultipart(_bucket: string, _key: string, uploadId: string) {
    this.uploads.delete(uploadId);
  }
  /** What a browser PUT to a presigned part URL does. */
  putPart(uploadId: string, partNumber: number, body: Buffer) {
    const u = this.uploads.get(uploadId);
    if (!u) throw new Error('NoSuchUpload');
    u.parts.set(partNumber, body);
  }
}

export async function createTestApp(): Promise<{ app: INestApplication; messages: FakeOutbox; redis: Redis; storage: MemoryStorage; google: FakeGoogleAuth }> {
  const messages = new FakeOutbox();
  const storage = new MemoryStorage();
  const google = new FakeGoogleAuth();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_PROVIDER)
    .useValue({ send: async (m: SmsMessage) => (messages.sms.push(m), {}) })
    .overrideProvider(EMAIL_PROVIDER)
    .useValue({ send: async (m: EmailMessage) => (messages.email.push(m), {}) })
    .overrideProvider(FILE_STORAGE)
    .useValue(storage)
    .overrideProvider(GOOGLE_AUTH_PROVIDER)
    .useValue(google)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  configureHttp(app);
  await app.init();
  return { app, messages, redis: app.get(REDIS), storage, google };
}

/** A unique valid Nigerian mobile number per call, so tests never collide. */
let seq = Math.floor(Math.random() * 1_000_000);
export const uniquePhone = () => `+23480${String(++seq).padStart(8, '0')}`;

/** Reads a cookie value from a response's Set-Cookie headers. */
export function cookieFrom(res: Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const line = raw?.find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0]?.slice(name.length + 1) || undefined;
}

/**
 * A browser-like client: keeps cookies and echoes the CSRF cookie in the header,
 * as the web app does.
 */
export class Client {
  readonly agent: ReturnType<typeof request.agent>;
  csrf = '';

  /** Each client gets its own IP so per-IP rate limits behave as they would for real users. */
  readonly ip = `10.${rand()}.${rand()}.${rand()}`;

  constructor(app: INestApplication) {
    this.agent = request.agent(app.getHttpServer());
  }

  async init(): Promise<this> {
    const res = await this.agent.get('/api/v1/auth/csrf').set('x-forwarded-for', this.ip);
    this.csrf = res.body.csrfToken;
    return this;
  }

  private track(res: Response): Response {
    this.csrf = cookieFrom(res, 'hj_csrf') ?? this.csrf;
    return res;
  }

  get(path: string) {
    return this.agent.get(`/api/v1${path}`).set('x-forwarded-for', this.ip);
  }

  async post(path: string, body?: object, headers: Record<string, string> = {}): Promise<Response> {
    return this.track(await this.agent.post(`/api/v1${path}`).set('x-forwarded-for', this.ip).set('x-csrf-token', this.csrf).set(headers).send(body ?? {}));
  }

  async put(path: string, body?: object): Promise<Response> {
    return this.track(await this.agent.put(`/api/v1${path}`).set('x-forwarded-for', this.ip).set('x-csrf-token', this.csrf).send(body ?? {}));
  }

  async patch(path: string, body?: object): Promise<Response> {
    return this.track(await this.agent.patch(`/api/v1${path}`).set('x-forwarded-for', this.ip).set('x-csrf-token', this.csrf).send(body ?? {}));
  }

  async delete(path: string): Promise<Response> {
    return this.track(await this.agent.delete(`/api/v1${path}`).set('x-forwarded-for', this.ip).set('x-csrf-token', this.csrf));
  }

  /**
   * Signs in with an emailed code, creating a traveller account for a new address.
   * The same address must wait out (or clear) the 60-second resend cooldown.
   */
  async signIn(messages: FakeOutbox, email = uniqueEmail('traveller')): Promise<Response> {
    const sent = await this.post('/auth/code/request', { email });
    if (sent.status !== 202) throw new Error(`No code sent: ${JSON.stringify(sent.body)}`);
    return this.post('/auth/code/verify', { email, code: messages.lastCodeFor(email) });
  }
}

function rand(): number {
  return Math.floor(Math.random() * 250) + 1;
}

/** Current TOTP code for a base32 secret, optionally offset by whole steps. */
export function totpNow(secret: string, offsetSteps = 0): string {
  return hotp(base32Decode(secret), totpStep(Date.now()) + offsetSteps);
}

let emailSeq = 0;
export const uniqueEmail = (prefix: string) => `${prefix}.${Date.now()}.${++emailSeq}@example.com`;

/**
 * Creates a staff or operator user with MFA already enrolled and signs them in
 * through the real email-code and TOTP flow. Returns the signed-in client.
 */
export async function signInStaff(
  app: INestApplication,
  messages: FakeOutbox,
  opts: { role: 'ADMIN' | 'AGENT' | 'OPERATOR'; operatorId?: string; email?: string },
): Promise<{ client: Client; userId: string; secret: string }> {
  const prisma = app.get(PrismaService);
  const secret = generateTotpSecret();
  const email = opts.email ?? uniqueEmail(opts.role.toLowerCase());
  const user = await prisma.user.create({
    data: { email, role: opts.role, operatorId: opts.operatorId ?? null, firstName: 'Test', lastName: opts.role, emailVerified: true, onboardedAt: new Date(), mfaSecret: app.get(FieldCipher).encrypt(secret) },
  });
  const client = await new Client(app).init();
  const challenge = await client.signIn(messages, email);
  if (challenge.body.kind !== 'MFA_REQUIRED') throw new Error(`Expected MFA challenge, got ${JSON.stringify(challenge.body)}`);
  const session = await client.post('/auth/mfa/verify', { mfaToken: challenge.body.mfaToken, code: totpNow(secret) });
  if (session.status !== 200) throw new Error(`MFA failed: ${JSON.stringify(session.body)}`);
  return { client, userId: user.id, secret };
}
