import { INestApplication } from '@nestjs/common';
import { CONSENT_VERSIONS, DEFAULT_REFUND_SCHEDULE, type ChecklistItem } from '@hajjly/shared';
import { createHash } from 'node:crypto';
import Redis from 'ioredis';
import request from 'supertest';
import { DocumentJobs, DocumentsService, NeedsService, REJECTED_FILE_REASON, SCAN_ATTEMPTS } from '../src/modules/fulfilment';
import { loadConfig } from '../src/platform/config/config';
import { DomainEventHandlers } from '../src/platform/outbox/domain-event-handlers';
import { SessionService } from '../src/modules/identity/auth/session.service';
import { FieldCipher } from '../src/platform/crypto/field-cipher';
import { PrismaService } from '../src/platform/prisma/prisma.service';
import { jpegWithExif, pngWithText } from './fixtures/images';
import { Client, createTestApp, FakeOutbox, MemoryStorage, signInStaff, uniquePhone } from './helpers';

const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const ip = () => `10.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}.${(Math.random() * 250) | 0}`;
const pdf = (size: number) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(size - 9, 0x20)]);

const CHECKLIST: ChecklistItem[] = [
  { type: 'PASSPORT', label: 'International passport', required: true, kind: 'UPLOAD' },
  { type: 'PHOTO', label: 'Passport photograph', required: true, kind: 'UPLOAD' },
  { type: 'NEXT_OF_KIN', label: 'Next of kin details', required: true, kind: 'FORM' },
  { type: 'MAHRAM', label: 'Mahram documents', required: false, kind: 'UPLOAD' },
];
const NOK = { fullName: 'Fatima Bello', relationship: 'Sister', phone: '+234 803 111 2222' };

describe('Documents and tracking (M5)', () => {
  let app: INestApplication;
  let messages: FakeOutbox;
  let redis: Redis;
  let storage: MemoryStorage;
  let prisma: PrismaService;
  let sessions: SessionService;
  let documents: DocumentsService;

  beforeAll(async () => {
    ({ app, messages, redis, storage } = await createTestApp());
    prisma = app.get(PrismaService);
    sessions = app.get(SessionService);
    documents = app.get(DocumentsService);
  });
  beforeEach(() => redis.flushdb());
  afterAll(() => app.close());

  async function makeOperator(name = 'Docs Ops') {
    return prisma.operator.create({ data: { name, licenceNumber: `LIC-${Math.random()}`, contactEmail: 'ops@x.example', contactPhone: '+2348030000000', status: 'ACTIVE', paystackSubaccount: 'ACCT_d' } });
  }

  async function makeCohort(operatorId: string, opts: { inviteUrl?: string } = {}) {
    const pkg = await prisma.package.create({
      data: { operatorId, name: 'Docs package', inclusions: [], priceMinor: 400_000_000n, serviceFeeMinor: 5_000_000n, termsMarkdown: 'x'.repeat(60), refundSchedule: DEFAULT_REFUND_SCHEDULE as never, documentChecklist: CHECKLIST as never },
    });
    return prisma.cohort.create({
      data: {
        packageId: pkg.id,
        title: 'Docs cohort',
        slug: `docs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        departureDate: days(120),
        returnDate: days(130),
        capacity: 30,
        minimumSize: 1,
        paymentDeadline: days(60),
        status: 'OPEN',
        groupInviteUrl: opts.inviteUrl ? app.get(FieldCipher).encrypt(opts.inviteUrl) : null,
      },
    });
  }

  let refSeq = 0;
  /** A traveller with a booking in the given state, talking to the API with a Bearer token (no CSRF). */
  async function traveller(cohortId: string, opts: { status?: 'PAID' | 'HELD'; consent?: boolean; firstName?: string } = {}) {
    const consents = [{ type: 'PRIVACY_NOTICE' as const, version: CONSENT_VERSIONS.PRIVACY_NOTICE, granted: true }];
    if (opts.consent !== false) consents.push({ type: 'DOCUMENT_STORAGE' as never, version: CONSENT_VERSIONS.DOCUMENT_STORAGE, granted: true });
    const user = await prisma.user.create({ data: { phone: uniquePhone(), phoneVerified: true, firstName: opts.firstName ?? 'Aisha', lastName: 'Bello', onboardedAt: new Date(), consents: { create: consents } } });
    const status = opts.status ?? 'PAID';
    const booking = await prisma.booking.create({
      data: {
        reference: `HJL-TEST-${Date.now().toString(36)}${++refSeq}`,
        userId: user.id,
        cohortId,
        status,
        packagePriceMinor: 400_000_000n,
        serviceFeeMinor: 5_000_000n,
        totalMinor: 405_000_000n,
        currency: 'NGN',
        refundScheduleSnapshot: DEFAULT_REFUND_SCHEDULE as never,
        termsVersion: 1,
        paidAt: status === 'PAID' ? new Date() : null,
        holdExpiresAt: status === 'HELD' ? days(2) : null,
      },
    });
    const { accessToken } = await sessions.issue(user);
    const send = (method: 'get' | 'post' | 'put', path: string, body?: object) => {
      const r = request(app.getHttpServer())[method](`/api/v1${path}`).set('Authorization', `Bearer ${accessToken}`).set('x-forwarded-for', ip());
      return method === 'get' ? r : r.send(body ?? {});
    };
    return {
      userId: user.id,
      bookingId: booking.id,
      get: (p: string) => send('get', p),
      post: (p: string, b?: object) => send('post', p, b),
      put: (p: string, b?: object) => send('put', p, b),
    };
  }
  type Traveller = Awaited<ReturnType<typeof traveller>>;

  /** Browser side of an upload: ask for a URL, send the bytes the way S3 would receive them, then complete. */
  async function upload(t: Traveller, type: string, body: Buffer, opts: { mime?: string; sent?: Buffer } = {}) {
    const mimeType = opts.mime ?? 'image/jpeg';
    const target = await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { type, fileName: `${type.toLowerCase()}.jpg`, mimeType, sizeBytes: body.length, sha256: sha(body) });
    expect(target.status).toBe(201);
    const sent = opts.sent ?? body;
    if (target.body.method === 'POST') await storage.put('documents', target.body.fields.key, sent, mimeType);
    else for (const p of target.body.parts) storage.putPart(new URL(p.url).searchParams.get('uploadId')!, p.partNumber, sent.subarray((p.partNumber - 1) * target.body.partSize, p.partNumber * target.body.partSize));
    const done = await t.post(`/documents/${target.body.documentId}/complete`);
    return { documentId: target.body.documentId as string, done };
  }

  async function handInEverything(t: Traveller) {
    const passport = await upload(t, 'PASSPORT', jpegWithExif());
    const photo = await upload(t, 'PHOTO', pngWithText(), { mime: 'image/png' });
    expect((await t.put(`/bookings/${t.bookingId}/next-of-kin`, NOK)).status).toBe(200);
    for (const d of [passport, photo]) expect(await documents.scan(d.documentId)).toBe('CLEAN');
    const nok = await prisma.document.findFirstOrThrow({ where: { bookingId: t.bookingId, type: 'NEXT_OF_KIN', supersededAt: null } });
    return { passport: passport.documentId, photo: photo.documentId, nok: nok.id };
  }

  const entry = (view: { checklist: { type: string; document: { status: string; rejectionReason: string | null } | null }[] }, type: string) => view.checklist.find((c) => c.type === type)!;

  it('T-08: uploads each item, checks the file on completion, and sets SUBMITTED once everything is in', async () => {
    const cohort = await makeCohort((await makeOperator()).id);
    const noConsent = await traveller(cohort.id, { consent: false });
    const refused = await noConsent.post(`/bookings/${noConsent.bookingId}/documents/upload-url`, { type: 'PASSPORT', fileName: 'p.jpg', mimeType: 'image/jpeg', sizeBytes: 10, sha256: 'a'.repeat(64) });
    expect(refused.status).toBe(422);
    expect(refused.body.error).toMatchObject({ code: 'PRECONDITION_FAILED', details: { consent: 'DOCUMENT_STORAGE' } });
    expect((await noConsent.get(`/bookings/${noConsent.bookingId}/documents`)).body.needsDocumentConsent).toBe(true);

    const t = await traveller(cohort.id);
    const base = { fileName: 'x.jpg', mimeType: 'image/jpeg', sizeBytes: 100, sha256: 'a'.repeat(64) };
    expect((await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { ...base, type: 'VISA_LETTER' })).body.error.code).toBe('VALIDATION_FAILED');
    expect((await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { ...base, type: 'NEXT_OF_KIN' })).body.error.code).toBe('VALIDATION_FAILED'); // a form, not an upload
    expect((await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { ...base, type: 'PASSPORT', mimeType: 'image/gif' })).status).toBe(400);
    expect((await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { ...base, type: 'PASSPORT', sizeBytes: 10 * 1024 * 1024 + 1 })).status).toBe(400);

    // Small file: one presigned POST with S3 enforcing size and type.
    const jpeg = jpegWithExif();
    const target = await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { type: 'PASSPORT', fileName: '../../etc/passport.jpg', mimeType: 'image/jpeg', sizeBytes: jpeg.length, sha256: sha(jpeg) });
    expect(target.body).toMatchObject({ method: 'POST', expiresInSeconds: 300, fields: { 'Content-Type': 'image/jpeg', 'x-max-bytes': String(jpeg.length) } });
    expect(target.body.fields.key).toMatch(new RegExp(`^documents/${t.bookingId}/${target.body.documentId}/`));
    const early = await t.post(`/documents/${target.body.documentId}/complete`);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('UPLOAD_INCOMPLETE');
    await storage.put('documents', target.body.fields.key, jpeg, 'image/jpeg');
    const done = await t.post(`/documents/${target.body.documentId}/complete`);
    expect(done.status).toBe(200);
    expect(entry(done.body, 'PASSPORT').document).toMatchObject({ status: 'RECEIVED', fileName: 'passport.jpg', scanned: false });
    expect((await t.post(`/documents/${target.body.documentId}/complete`)).status).toBe(200); // repeat is harmless

    // The bytes that arrive must be the bytes the browser hashed, and really the declared type.
    const photo = pngWithText();
    const tampered = Buffer.from(photo);
    tampered[tampered.length - 20] = tampered[tampered.length - 20]! ^ 0xff;
    const bad = await upload(t, 'PHOTO', photo, { mime: 'image/png', sent: tampered });
    expect(bad.done.status).toBe(422);
    expect(bad.done.body.error).toMatchObject({ code: 'FILE_REJECTED', message: expect.stringMatching(/changed on the way/) });
    expect(await prisma.document.findUniqueOrThrow({ where: { id: bad.documentId } })).toMatchObject({ status: 'DELETED', fileKey: null });
    const disguised = await upload(t, 'PHOTO', jpegWithExif(), { mime: 'image/png' });
    expect(disguised.done.body.error.message).toMatch(/not a real JPEG, PNG or PDF/);

    const good = await upload(t, 'PHOTO', photo, { mime: 'image/png' });
    expect(good.done.status).toBe(200);
    expect(good.done.body.stage).toBeNull(); // next of kin still missing

    const invalidNok = await t.put(`/bookings/${t.bookingId}/next-of-kin`, { ...NOK, phone: 'call me' });
    expect(invalidNok.body.error.details.fields.phone).toBeDefined();
    const withNok = await t.put(`/bookings/${t.bookingId}/next-of-kin`, NOK);
    expect(withNok.body).toMatchObject({ stage: 'SUBMITTED', nextOfKin: NOK, history: [{ stage: 'SUBMITTED' }] });
    expect(entry(withNok.body, 'NEXT_OF_KIN').document?.status).toBe('RECEIVED');
    const stored = await prisma.document.findFirstOrThrow({ where: { bookingId: t.bookingId, type: 'NEXT_OF_KIN' } });
    expect(stored.formData).not.toContain('Fatima'); // field-encrypted
    expect(await prisma.stageEvent.findFirst({ where: { bookingId: t.bookingId } })).toMatchObject({ stage: 'SUBMITTED', changedById: null });
    expect((await t.get(`/bookings/${t.bookingId}`)).body).toMatchObject({ stage: 'SUBMITTED', nextAction: expect.stringMatching(/documents are in/) });
  });

  it('AC4: a large upload resumes after a dropped connection without resending finished parts', async () => {
    const cohort = await makeCohort((await makeOperator()).id);
    const t = await traveller(cohort.id);
    const file = pdf(7 * 1024 * 1024);
    const target = await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { type: 'PASSPORT', fileName: 'passport.pdf', mimeType: 'application/pdf', sizeBytes: file.length, sha256: sha(file) });
    expect(target.body).toMatchObject({ method: 'MULTIPART', partSize: 5 * 1024 * 1024, uploadedParts: [], expiresInSeconds: 1800 });
    expect(target.body.parts.map((p: { partNumber: number }) => p.partNumber)).toEqual([1, 2]);
    const uploadId = new URL(target.body.parts[0].url).searchParams.get('uploadId')!;

    // Part 1 arrives, then the connection drops.
    storage.putPart(uploadId, 1, file.subarray(0, 5 * 1024 * 1024));
    const incomplete = await t.post(`/documents/${target.body.documentId}/complete`);
    expect(incomplete.status).toBe(409);
    expect(incomplete.body.error).toMatchObject({ code: 'UPLOAD_INCOMPLETE', details: { missingParts: [2] } });

    // Back online: only part 2 is asked for.
    const resume = await t.get(`/documents/${target.body.documentId}/upload`);
    expect(resume.body).toMatchObject({ method: 'MULTIPART', uploadedParts: [1] });
    expect(resume.body.parts.map((p: { partNumber: number }) => p.partNumber)).toEqual([2]);
    storage.putPart(uploadId, 2, file.subarray(5 * 1024 * 1024));

    const done = await t.post(`/documents/${target.body.documentId}/complete`);
    expect(done.status).toBe(200);
    expect(entry(done.body, 'PASSPORT').document?.status).toBe('RECEIVED');
    const doc = await prisma.document.findUniqueOrThrow({ where: { id: target.body.documentId } });
    expect(doc.uploadId).toBeNull();
    expect((await storage.get('documents', doc.fileKey!)).equals(file)).toBe(true);
    expect((await t.get(`/documents/${target.body.documentId}/upload`)).status).toBe(409); // nothing left to resume
  });

  it('documents open only once the booking is paid', async () => {
    const cohort = await makeCohort((await makeOperator()).id);
    const held = await traveller(cohort.id, { status: 'HELD' });
    const res = await held.post(`/bookings/${held.bookingId}/documents/upload-url`, { type: 'PASSPORT', fileName: 'p.jpg', mimeType: 'image/jpeg', sizeBytes: 10, sha256: 'a'.repeat(64) });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/once your seat is paid/);
    expect((await held.get(`/bookings/${held.bookingId}/documents`)).body).toMatchObject({ canUpload: false });
  });

  it('scan: infected files are removed and marked Needs fixing; clean images lose their metadata', async () => {
    const cohort = await makeCohort((await makeOperator()).id);
    const t = await traveller(cohort.id);
    const passport = await upload(t, 'PASSPORT', jpegWithExif());

    const scanner = (documents as unknown as { scanner: { scan: (b: Buffer) => Promise<unknown> } }).scanner;
    const real = scanner.scan;
    scanner.scan = async () => ({ clean: false, signature: 'Eicar-Test-Signature' });
    try {
      expect(await documents.scan(passport.documentId)).toBe('INFECTED');
    } finally {
      scanner.scan = real;
    }
    const infected = await prisma.document.findUniqueOrThrow({ where: { id: passport.documentId } });
    expect(infected).toMatchObject({ status: 'NEEDS_FIXING', rejectionReason: REJECTED_FILE_REASON, fileKey: null });
    expect(await prisma.auditLog.findFirst({ where: { action: 'DOCUMENT_FILE_REJECTED', entityId: passport.documentId } })).toMatchObject({ actorRole: 'SYSTEM' });
    expect(entry((await t.get(`/bookings/${t.bookingId}/documents`)).body, 'PASSPORT').document).toMatchObject({ status: 'NEEDS_FIXING', rejectionReason: REJECTED_FILE_REASON });

    const again = await upload(t, 'PASSPORT', jpegWithExif());
    expect(again.done.status).toBe(200);
    expect(await documents.scan(again.documentId)).toBe('CLEAN');
    expect(await documents.scan(again.documentId)).toBe('SKIPPED'); // once only
    const clean = await prisma.document.findUniqueOrThrow({ where: { id: again.documentId } });
    const stored = await storage.get('documents', clean.fileKey!);
    expect(stored.toString('latin1')).not.toMatch(/GPS|iPhone/);
    expect(clean.sha256).toBe(sha(stored));
    expect(clean.scannedAt).not.toBeNull();

    const photo = await upload(t, 'PHOTO', pngWithText(), { mime: 'image/png' });
    await documents.scanGaveUp(photo.documentId, 'ClamAV unreachable');
    expect(await prisma.document.findUniqueOrThrow({ where: { id: photo.documentId } })).toMatchObject({ status: 'NEEDS_FIXING', rejectionReason: REJECTED_FILE_REASON });
  });

  it('worker: a received document queues one scan job (3 attempts), however often the event arrives', async () => {
    const events = new DomainEventHandlers();
    const jobs = new DocumentJobs(loadConfig(), documents, app.get(NeedsService), events);
    jobs.onModuleInit();
    try {
      const event = { eventId: '1', eventType: 'document.received', aggregateType: 'Document', aggregateId: 'd1', payload: { documentId: 'd1' }, occurredAt: new Date().toISOString() };
      for (const handler of events.for('document.received')) {
        await handler(event as never);
        await handler(event as never);
      }
      const queued = await jobs.queue.getJobs(['waiting', 'delayed']);
      expect(queued.map((j) => [j.id, j.opts.attempts])).toEqual([['scan-d1', SCAN_ATTEMPTS]]);
      expect(events.for('cohort.completed')).toHaveLength(1);
    } finally {
      await jobs.queue.obliterate({ force: true });
      await jobs.queue.close();
    }
  });

  it('A-05: agents review documents, and SENT_TO_OPERATOR is refused until every required item is approved', async () => {
    const cohort = await makeCohort((await makeOperator()).id);
    const t = await traveller(cohort.id);
    const unscanned = await upload(t, 'PASSPORT', jpegWithExif());
    const { client: agent, userId: agentId } = await signInStaff(app, messages, { role: 'AGENT' });
    expect((await agent.get(`/documents/${unscanned.documentId}/view-url`)).status).toBe(409); // still being checked

    await documents.scan(unscanned.documentId);
    const photo = await upload(t, 'PHOTO', pngWithText(), { mime: 'image/png' });
    await documents.scan(photo.documentId);
    await t.put(`/bookings/${t.bookingId}/next-of-kin`, NOK);
    const passportId = unscanned.documentId;

    // Opening a file starts the review.
    const view = await agent.get(`/documents/${passportId}/view-url`);
    expect(view.body).toEqual({ url: expect.stringContaining('ttl=60'), expiresInSeconds: 60 });
    expect(await prisma.document.findUniqueOrThrow({ where: { id: passportId } })).toMatchObject({ status: 'UNDER_REVIEW' });
    expect(await prisma.auditLog.findFirst({ where: { action: 'DOCUMENT_VIEWED', entityId: passportId } })).toMatchObject({ actorId: agentId });
    let file = (await agent.get(`/staff/bookings/${t.bookingId}/file`)).body;
    expect(file).toMatchObject({ stage: 'UNDER_REVIEW', readyForOperator: false, nextStages: [] });
    expect(file.history.map((h: { stage: string; changedBy: string }) => [h.stage, h.changedBy])).toEqual([['SUBMITTED', 'Hajjly (automatic)'], ['UNDER_REVIEW', 'Test AGENT']]);

    expect((await agent.post(`/staff/documents/${passportId}/review`, { decision: 'NEEDS_FIXING' })).body.error.details.fields.reason).toBeDefined();
    await agent.post(`/staff/documents/${passportId}/review`, { decision: 'NEEDS_FIXING', reason: 'Photo page is cut off at the bottom' });
    await agent.post(`/staff/documents/${photo.documentId}/review`, { decision: 'APPROVE' });
    const nok = await prisma.document.findFirstOrThrow({ where: { bookingId: t.bookingId, type: 'NEXT_OF_KIN', supersededAt: null } });
    await agent.post(`/staff/documents/${nok.id}/review`, { decision: 'APPROVE' });
    expect(entry((await t.get(`/bookings/${t.bookingId}/documents`)).body, 'PASSPORT').document).toMatchObject({ status: 'NEEDS_FIXING', rejectionReason: 'Photo page is cut off at the bottom' });

    const tooSoon = await agent.post(`/staff/bookings/${t.bookingId}/stage`, { stage: 'SENT_TO_OPERATOR' });
    expect(tooSoon.status).toBe(409);
    expect(tooSoon.body.error).toMatchObject({ code: 'DOCUMENTS_INCOMPLETE', details: { approved: 2, required: 3 } });

    // An approved item cannot be replaced; a rejected one can.
    expect((await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { type: 'PHOTO', fileName: 'p.png', mimeType: 'image/png', sizeBytes: 10, sha256: 'a'.repeat(64) })).status).toBe(409);
    const fixed = await upload(t, 'PASSPORT', jpegWithExif());
    const old = await prisma.document.findUniqueOrThrow({ where: { id: passportId } });
    expect(old).toMatchObject({ status: 'DELETED', fileKey: null });
    expect(old.supersededAt).not.toBeNull();
    await documents.scan(fixed.documentId);
    file = (await agent.post(`/staff/documents/${fixed.documentId}/review`, { decision: 'APPROVE' })).body;
    expect(file).toMatchObject({ readyForOperator: true, nextStages: ['SENT_TO_OPERATOR'] });

    expect((await agent.post(`/staff/bookings/${t.bookingId}/stage`, { stage: 'VISA_PROCESSING' })).status).toBe(409); // not the next step
    const sent = await agent.post(`/staff/bookings/${t.bookingId}/stage`, { stage: 'SENT_TO_OPERATOR', note: 'All checked' });
    expect(sent.body).toMatchObject({ stage: 'SENT_TO_OPERATOR', nextStages: ['UNDER_REVIEW'] });
    const agentVisa = await agent.post(`/staff/bookings/${t.bookingId}/stage`, { stage: 'VISA_PROCESSING' });
    expect(agentVisa.status).toBe(403); // operators set visa stages

    // With the operator, documents are frozen until staff pull the file back.
    expect((await t.post(`/bookings/${t.bookingId}/documents/upload-url`, { type: 'MAHRAM', fileName: 'm.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'a'.repeat(64) })).status).toBe(409);
    expect((await agent.post(`/staff/documents/${fixed.documentId}/review`, { decision: 'NEEDS_FIXING', reason: 'Expires too soon' })).status).toBe(409);
    expect(await prisma.outboxEvent.count({ where: { eventType: 'booking.stage_changed', aggregateId: t.bookingId } })).toBe(3);
  });

  it('AC6: operators see their own cohort only, set visa stages, reject bookings and download the manifest', async () => {
    const operator = await makeOperator('Own Ops');
    const cohort = await makeCohort(operator.id);
    const other = await makeOperator('Other Ops');
    const a = await traveller(cohort.id, { firstName: '=HYPERLINK("http://evil")' });
    const b = await traveller(cohort.id);
    await traveller(cohort.id, { status: 'HELD' }); // not paid: operators do not see it
    await handInEverything(a);

    const { client: agent } = await signInStaff(app, messages, { role: 'AGENT' });
    const docs = await prisma.document.findMany({ where: { bookingId: a.bookingId, supersededAt: null, status: { not: 'DELETED' } } });
    for (const d of docs) await agent.post(`/staff/documents/${d.id}/review`, { decision: 'APPROVE' });
    await agent.post(`/staff/bookings/${a.bookingId}/stage`, { stage: 'SENT_TO_OPERATOR' });

    const { client: ops } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: operator.id });
    const { client: stranger } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: other.id });
    for (const path of [`/operator/cohorts/${cohort.id}/bookings`, `/operator/bookings/${a.bookingId}/file`, `/operator/cohorts/${cohort.id}/manifest`]) {
      expect((await stranger.get(path)).status).toBe(404);
    }
    expect((await stranger.post(`/operator/bookings/${a.bookingId}/stage`, { stage: 'VISA_PROCESSING' })).status).toBe(404);
    expect((await stranger.post(`/operator/bookings/${a.bookingId}/decision`, { decision: 'CONFIRM' })).status).toBe(404);

    const list = (await ops.get(`/operator/cohorts/${cohort.id}/bookings`)).body;
    expect(list.map((r: { bookingId: string }) => r.bookingId).sort()).toEqual([a.bookingId, b.bookingId].sort());
    expect(list.find((r: { bookingId: string }) => r.bookingId === a.bookingId)).toMatchObject({ stage: 'SENT_TO_OPERATOR', documents: { approved: 3, required: 3 } });

    expect((await ops.post(`/operator/bookings/${b.bookingId}/stage`, { stage: 'SENT_TO_OPERATOR' })).status).toBe(409); // no stage yet
    expect((await ops.post(`/operator/bookings/${a.bookingId}/stage`, { stage: 'UNDER_REVIEW' })).status).toBe(403);
    // Only paid travellers on a trip people apply for wait for the operator's answer.
    const toConfirm = async () => (await ops.get(`/operator/travellers?cohortId=${cohort.id}`)).body.filter((r: { needsConfirming: boolean }) => r.needsConfirming).map((r: { bookingId: string }) => r.bookingId).sort();
    const { access } = await prisma.cohort.findUniqueOrThrow({ where: { id: cohort.id } });
    await prisma.cohort.update({ where: { id: cohort.id }, data: { access: 'OPEN' } });
    expect(await toConfirm()).toEqual([]);
    await prisma.cohort.update({ where: { id: cohort.id }, data: { access: 'APPLICATION' } });
    await prisma.booking.update({ where: { id: b.bookingId }, data: { status: 'HELD' } });
    expect(await toConfirm()).toEqual([a.bookingId]);
    await prisma.booking.update({ where: { id: b.bookingId }, data: { status: 'PAID' } });
    expect(await toConfirm()).toEqual([a.bookingId, b.bookingId].sort());
    // Operators see Hajjly's notices, but cannot ask to be told when payments start again.
    expect((await ops.get('/site-status')).body).toEqual({ notices: [], pause: null });
    expect((await ops.post('/site-status/tell-me')).status).toBe(403);
    // Language, text size and listen buttons are the operator's own to choose.
    const preferences = { language: 'ha', textSize: 'LARGE', lessData: false, listen: true };
    expect((await ops.put('/me/preferences', preferences)).body.preferences).toEqual(preferences);
    expect((await ops.get('/me')).body.preferences).toEqual(preferences);
    expect((await ops.post(`/operator/bookings/${a.bookingId}/decision`, { decision: 'CONFIRM' })).body.operatorDecision).toMatchObject({ decision: 'CONFIRMED' });
    expect(await toConfirm()).toEqual([b.bookingId]);
    await prisma.cohort.update({ where: { id: cohort.id }, data: { access } });
    // A giver-up's refund follows the terms they accepted, so operators are not asked what they spent.
    await prisma.booking.update({ where: { id: b.bookingId }, data: { status: 'CANCELLED' } });
    expect((await ops.get('/operator/home')).body.waiting.map((w: { kind: string }) => w.kind)).not.toContain('CANCELLATION_COSTS');
    await prisma.booking.update({ where: { id: b.bookingId }, data: { status: 'PAID' } });
    for (const stage of ['VISA_PROCESSING', 'VISA_APPROVED', 'READY_TO_TRAVEL']) {
      const r = await ops.post(`/operator/bookings/${a.bookingId}/stage`, { stage });
      expect(r.body.stage).toBe(stage);
    }
    expect((await a.get(`/bookings/${a.bookingId}/documents`)).body.history.map((h: { stage: string }) => h.stage)).toEqual(['SUBMITTED', 'UNDER_REVIEW', 'SENT_TO_OPERATOR', 'VISA_PROCESSING', 'VISA_APPROVED', 'READY_TO_TRAVEL']);

    // Operators view files for their paid bookings only.
    const passport = docs.find((d) => d.type === 'PASSPORT')!;
    expect((await ops.get(`/documents/${passport.id}/view-url`)).status).toBe(200);
    expect((await stranger.get(`/documents/${passport.id}/view-url`)).status).toBe(404);

    const manifest = await ops.get(`/operator/cohorts/${cohort.id}/manifest`);
    expect(manifest.status).toBe(200);
    expect(manifest.headers['content-type']).toMatch(/text\/csv/);
    expect(manifest.headers['content-disposition']).toMatch(/attachment; filename="manifest-docs-/);
    const lines = manifest.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Reference,First name,Last name,Phone,Email,Stage,Operator decision,Next of kin,Next of kin phone,International passport,Passport photograph,Mahram documents');
    expect(lines).toHaveLength(3);
    const rowA = lines.find((l) => l.includes(`HJL-TEST`) && l.includes('Ready to travel'))!;
    expect(rowA).toContain(`"'=HYPERLINK(""http://evil"")"`); // formula neutralised
    expect(rowA).toContain('Fatima Bello');
    expect(rowA).toMatch(/Approved,Approved,Missing$/);
    expect(await prisma.auditLog.count({ where: { action: 'MANIFEST_DOWNLOADED', entityId: cohort.id } })).toBe(1);

    const reject = await ops.post(`/operator/bookings/${b.bookingId}/decision`, { decision: 'REJECT', reason: 'Passport name does not match the booking' });
    expect(reject.body.operatorDecision).toMatchObject({ decision: 'REJECTED', reason: 'Passport name does not match the booking' });
    expect((await ops.post(`/operator/bookings/${b.bookingId}/decision`, { decision: 'CONFIRM' })).status).toBe(409);
    expect(await prisma.outboxEvent.count({ where: { eventType: 'booking.operator_rejected', aggregateId: b.bookingId } })).toBe(1);
    expect((await b.get(`/bookings/${b.bookingId}`)).body.nextAction).toMatch(/could not accept this booking/);
    const queue = (await agent.get(`/staff/queue?cohortId=${cohort.id}&needs=OPERATOR`)).body;
    expect(queue).toEqual([expect.objectContaining({ bookingId: b.bookingId, nextAction: 'Operator rejected: review refund' })]);
  });

  it('AC5: the queue shows stage, missing documents and next action for every paid traveller', async () => {
    const cohort = await makeCohort((await makeOperator()).id);
    const nothing = await traveller(cohort.id);
    const partial = await traveller(cohort.id);
    await upload(partial, 'PASSPORT', jpegWithExif());
    const complete = await traveller(cohort.id);
    await handInEverything(complete);
    await traveller(cohort.id, { status: 'HELD' });

    const { client: agent, userId: agentId } = await signInStaff(app, messages, { role: 'AGENT' });
    const rows = (await agent.get(`/staff/queue?cohortId=${cohort.id}`)).body;
    expect(rows).toHaveLength(3);
    const row = (id: string) => rows.find((r: { bookingId: string }) => r.bookingId === id);
    expect(rows[0].bookingId).toBe(complete.bookingId); // files waiting for review first
    expect(row(complete.bookingId)).toMatchObject({ stage: 'SUBMITTED', missing: [], awaitingReview: 3, nextAction: 'Review 3 documents' }); // two files and the next-of-kin form
    expect(row(partial.bookingId)).toMatchObject({ stage: null, missing: ['Passport photograph', 'Next of kin details'], awaitingReview: 0, nextAction: 'Traveller to upload 2 items' });
    expect(row(nothing.bookingId)).toMatchObject({ stage: null, missing: ['International passport', 'Passport photograph', 'Next of kin details'], nextAction: 'Traveller to upload 3 items' });
    expect(row(nothing.bookingId).traveller).toMatchObject({ name: 'Aisha Bello' });

    expect((await agent.get(`/staff/queue?cohortId=${cohort.id}&needs=REVIEW`)).body.map((r: { bookingId: string }) => r.bookingId)).toEqual([complete.bookingId]);
    expect((await agent.get(`/staff/queue?cohortId=${cohort.id}&stage=NONE`)).body).toHaveLength(2);
    const assigned = await agent.post(`/staff/bookings/${partial.bookingId}/assign`, { agentId });
    expect(assigned.body.assignedAgent).toMatchObject({ id: agentId, name: 'Test AGENT' });
    expect((await agent.get(`/staff/queue?cohortId=${cohort.id}&mine=true`)).body.map((r: { bookingId: string }) => r.bookingId)).toEqual([partial.bookingId]);
    expect((await agent.post(`/staff/bookings/${partial.bookingId}/assign`, { agentId: partial.userId })).status).toBe(400); // travellers cannot be assigned
  });

  it('IDOR: documents and booking files are hidden from every role without access', async () => {
    const operator = await makeOperator('Own');
    const cohort = await makeCohort(operator.id);
    const owner = await traveller(cohort.id);
    const intruder = await traveller(cohort.id);
    const { passport } = await handInEverything(owner);
    const pending = await owner.post(`/bookings/${owner.bookingId}/documents/upload-url`, { type: 'MAHRAM', fileName: 'm.pdf', mimeType: 'application/pdf', sizeBytes: 100, sha256: 'a'.repeat(64) });

    // Another traveller: everything about the owner's booking is "not found".
    const asIntruder = [
      intruder.get(`/bookings/${owner.bookingId}/documents`),
      intruder.post(`/bookings/${owner.bookingId}/documents/upload-url`, { type: 'PASSPORT', fileName: 'p.jpg', mimeType: 'image/jpeg', sizeBytes: 10, sha256: 'a'.repeat(64) }),
      intruder.put(`/bookings/${owner.bookingId}/next-of-kin`, NOK),
      intruder.get(`/documents/${pending.body.documentId}/upload`),
      intruder.post(`/documents/${pending.body.documentId}/complete`),
      intruder.get(`/documents/${passport}/view-url`),
    ];
    for (const res of await Promise.all(asIntruder)) expect(res.status).toBe(404);
    // Travellers cannot reach staff or operator routes at all.
    expect((await intruder.get(`/staff/bookings/${owner.bookingId}/file`)).status).toBe(403);
    expect((await intruder.get(`/operator/bookings/${owner.bookingId}/file`)).status).toBe(403);
    expect((await intruder.post(`/staff/documents/${passport}/review`, { decision: 'APPROVE' })).status).toBe(403);

    expect((await owner.get(`/documents/${passport}/view-url`)).status).toBe(200);
    for (const role of ['AGENT', 'ADMIN'] as const) {
      const { client } = await signInStaff(app, messages, { role });
      expect((await client.get(`/documents/${passport}/view-url`)).status).toBe(200);
      expect((await client.get(`/staff/bookings/${owner.bookingId}/file`)).status).toBe(200);
    }
    const { client: own } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: operator.id });
    const { client: stranger } = await signInStaff(app, messages, { role: 'OPERATOR', operatorId: (await makeOperator('Else')).id });
    expect((await own.get(`/documents/${passport}/view-url`)).status).toBe(200);
    expect((await stranger.get(`/documents/${passport}/view-url`)).status).toBe(404);
    expect((await own.get(`/staff/queue`)).status).toBe(403);

    // Operators lose access once the booking is no longer paid.
    await prisma.$executeRaw`UPDATE "Booking" SET status = 'CANCELLED' WHERE id = ${owner.bookingId}::uuid`;
    expect((await own.get(`/documents/${passport}/view-url`)).status).toBe(404);
    expect((await own.get(`/operator/bookings/${owner.bookingId}/file`)).status).toBe(404);

    const anonymous = await request(app.getHttpServer()).get(`/api/v1/documents/${passport}/view-url`);
    expect(anonymous.status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'DOCUMENT_VIEWED', entityId: passport } })).toBe(4); // owner, agent, admin, own operator
  });

  it('T-10: the group invite link is shown to paid travellers who asked to join, once the visa is approved', async () => {
    const cohort = await makeCohort((await makeOperator()).id, { inviteUrl: 'https://chat.whatsapp.com/InviteCode123' });
    const paid = await traveller(cohort.id);
    const held = await traveller(cohort.id, { status: 'HELD' });
    const link = async () => (await paid.get(`/bookings/${paid.bookingId}/documents`)).body.groupInviteUrl;
    expect(await link()).toBeNull();
    expect((await paid.put(`/bookings/${paid.bookingId}/group`, { group: 'MAIN', agreed: true })).status).toBe(200);
    expect(await link()).toBeNull();
    await prisma.$executeRaw`UPDATE "Booking" SET "currentStage" = 'VISA_APPROVED' WHERE id = ${paid.bookingId}::uuid`;
    expect(await link()).toBe('https://chat.whatsapp.com/InviteCode123');
    expect((await held.get(`/bookings/${held.bookingId}/documents`)).body.groupInviteUrl).toBeNull();
  });

  it('retention: deletes 90 days after return unless a refund or support case is open, and abandons stale uploads', async () => {
    const cohort = await makeCohort((await makeOperator()).id);
    const done = await traveller(cohort.id);
    const disputed = await traveller(cohort.id);
    const a = await handInEverything(done);
    const b = await handInEverything(disputed);
    await prisma.supportThread.create({ data: { userId: disputed.userId, bookingId: disputed.bookingId, subject: 'Refund question' } });
    await prisma.$executeRaw`UPDATE "Cohort" SET status = 'COMPLETED', "departureDate" = now() - interval '110 days', "returnDate" = now() - interval '100 days' WHERE id = ${cohort.id}::uuid`;

    const stale = await done.post(`/bookings/${done.bookingId}/documents/upload-url`, { type: 'MAHRAM', fileName: 'm.pdf', mimeType: 'application/pdf', sizeBytes: 6 * 1024 * 1024, sha256: 'a'.repeat(64) });
    await prisma.document.update({ where: { id: stale.body.documentId }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });

    expect(await documents.scheduleDeletion(cohort.id)).toBeGreaterThanOrEqual(6);
    const passport = await prisma.document.findUniqueOrThrow({ where: { id: a.passport } });
    expect(passport.deleteAfter!.getTime()).toBeLessThan(Date.now());
    const key = passport.fileKey!;

    const result = await documents.purge();
    expect(result.held).toBeGreaterThanOrEqual(3);
    for (const id of [a.passport, a.photo, a.nok]) expect(await prisma.document.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'DELETED', fileKey: null, formData: null });
    expect(await storage.head('documents', key)).toBeNull();
    expect(await prisma.auditLog.findFirst({ where: { action: 'DOCUMENT_DELETED', entityId: a.passport } })).toMatchObject({ after: expect.objectContaining({ reason: 'RETENTION' }) });
    for (const id of [b.passport, b.photo, b.nok]) expect((await prisma.document.findUniqueOrThrow({ where: { id } })).status).not.toBe('DELETED');
    expect(await prisma.document.findUniqueOrThrow({ where: { id: stale.body.documentId } })).toMatchObject({ status: 'DELETED', uploadId: null });
    expect(storage.uploads.size).toBe(0);
  });
});
