import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { Document } from '@prisma/client';
import {
  partCount,
  MULTIPART_THRESHOLD_BYTES,
  UPLOAD_PART_BYTES,
  VISA_RETRY_DAYS,
  type ChecklistItem,
  type DocumentMimeType,
  type NextOfKin,
  type PassportDetails,
  type PassportView,
  type Stage,
  type TravellerDocumentsView,
  type UploadRequest,
  type UploadTarget,
  type ViewLink,
} from '@hajjly/shared';
import { createHash, randomUUID } from 'node:crypto';
import { MALWARE_SCANNER, type MalwareScanner } from '../../integrations/scanning/malware-scanner';
import { FILE_STORAGE, type FileStorage } from '../../integrations/storage/file-storage';
import { AuditService } from '../../platform/audit/audit.service';
import { FieldCipher } from '../../platform/crypto/field-cipher';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { BookingsService, type BookingFileContext } from '../booking';
import { CohortsService } from '../catalogue';
import { UsersService, type AuthUser } from '../identity';
import { checklistOf, currentDocuments, tally } from './checklist';
import { DocumentStateMachine } from './document.state-machine';
import { sniffMime, stripMetadata } from './file-sanitiser';
import { StageStateMachine } from './stage.state-machine';

/** TRD 8.1 step 3: presigned POST lives 5 minutes. Parts get longer: a 5 MB part on a slow 3G link takes a while. */
const POST_TTL_SECONDS = 300;
const PART_TTL_SECONDS = 30 * 60;
/** TRD 8.2: view links live 60 seconds. */
const VIEW_TTL_SECONDS = 60;
/** Unfinished uploads older than this are abandoned by the retention job. */
export const STALE_UPLOAD_HOURS = 24;
/** TRD 8.3. */
export const RETENTION_DAYS = 90;
const MAX_PENDING_UPLOADS_PER_HOUR = 20;

/** Approved before the traveller asked to try a refused visa again. */
const replaceable = (d: Document, retryAt: Date | null) => !!retryAt && !!d.reviewedAt && d.reviewedAt < retryAt;

export const REJECTED_FILE_REASON = 'File could not be accepted. Please upload a different copy.';
const LOCKED_STAGES: readonly Stage[] = ['SENT_TO_OPERATOR', 'VISA_PROCESSING', 'VISA_APPROVED', 'READY_TO_TRAVEL', 'VISA_REFUSED'];

export const checklistFor = (b: BookingFileContext) => b.cohort.package.documentChecklist as unknown as ChecklistItem[];

/**
 * Who may see a booking's file (TRD 8.2, 9.2): the traveller who owns it, agents
 * and admins, and users of the operator running the cohort once the booking is PAID.
 */
export function canSeeBooking(user: AuthUser, b: BookingFileContext): boolean {
  if (user.role === 'AGENT' || user.role === 'ADMIN') return true;
  if (user.role === 'TRAVELLER') return mayHandlePapers(b, user.id);
  if (user.role === 'OPERATOR') return b.status === 'PAID' && !!user.operatorId && b.cohort.package.operatorId === user.operatorId;
  return false;
}

/** Papers are the traveller's own. Whoever added a family member handles theirs only until that person has an account. */
export const mayHandlePapers = (b: BookingFileContext, userId: string): boolean => b.userId === userId || (b.managerId === userId && !b.user.email);

/** T-08, A-05, TRD 8: uploads, completion checks, scanning, review and retention. */
@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly cohorts: CohortsService,
    private readonly users: UsersService,
    private readonly states: DocumentStateMachine,
    private readonly stages: StageStateMachine,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly cipher: FieldCipher,
    @Inject(FILE_STORAGE) private readonly files: FileStorage,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
  ) {}

  // ------------------------------------------------------------ Traveller

  async travellerView(userId: string, bookingId: string): Promise<TravellerDocumentsView> {
    const b = await this.ownBooking(userId, bookingId);
    const [docs, history, consent] = await Promise.all([
      this.prisma.document.findMany({ where: { bookingId } }),
      this.prisma.stageEvent.findMany({ where: { bookingId }, orderBy: { createdAt: 'asc' } }),
      this.users.hasCurrentConsent(userId, 'DOCUMENT_STORAGE'),
    ]);
    const paidAndActive = b.status === 'PAID' && b.operatorDecision !== 'REJECTED';
    return {
      bookingId,
      canUpload: this.submitBlocker(b) === null,
      stage: (b.currentStage as Stage | null) ?? null,
      history: history.map((h) => ({ stage: h.stage as Stage, at: h.createdAt.toISOString(), note: h.note })),
      checklist: checklistOf(checklistFor(b), docs),
      nextOfKin: this.nextOfKinOf(docs),
      groupInviteUrl: paidAndActive && b.groupChoice && (b.currentStage === 'VISA_APPROVED' || b.currentStage === 'READY_TO_TRAVEL') ? await this.cohorts.groupInviteUrl(b.cohortId, b.groupChoice as 'MAIN' | 'WOMEN') : null,
      needsDocumentConsent: !consent,
      retrying: !!b.visaRetryAt && b.currentStage === 'UNDER_REVIEW',
    };
  }

  /** TRD 8.1 steps 1 to 3. Files above 5 MB get S3 multipart so a dropped connection repeats one part, not the file. */
  async requestUpload(userId: string, bookingId: string, req: UploadRequest): Promise<UploadTarget> {
    const b = await this.ownBooking(userId, bookingId);
    this.assertCanSubmit(b);
    await this.assertConsent(userId);
    const item = checklistFor(b).find((i) => i.type === req.type && (i.kind ?? 'UPLOAD') === 'UPLOAD');
    if (!item) throw new ApiError('VALIDATION_FAILED', 'That document is not on this booking’s checklist.', HttpStatus.BAD_REQUEST, { fields: { type: ['Not on the checklist'] } });

    const docs = await this.prisma.document.findMany({ where: { bookingId } });
    const current = currentDocuments(docs).get(req.type);
    if (current?.status === 'APPROVED' && !replaceable(current, b.visaRetryAt)) {
      throw new ApiError('CONFLICT', `Your ${item.label.toLowerCase()} is already approved.`, HttpStatus.CONFLICT);
    }
    const hourAgo = Date.now() - 3_600_000;
    if (docs.filter((d) => d.createdAt.getTime() > hourAgo).length >= MAX_PENDING_UPLOADS_PER_HOUR) {
      throw new ApiError('RATE_LIMITED', 'Too many uploads for this booking. Please wait an hour and try again.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const id = randomUUID();
    const key = `documents/${bookingId}/${id}/${randomUUID()}`;
    const uploadId = req.sizeBytes > MULTIPART_THRESHOLD_BYTES ? await this.files.createMultipart('documents', key, req.mimeType) : null;
    const doc = await this.prisma.document.create({
      data: { id, bookingId, type: req.type, fileKey: key, fileName: safeFileName(req.fileName), mimeType: req.mimeType, sizeBytes: req.sizeBytes, sha256: req.sha256, uploadId },
    });
    return this.target(doc, []);
  }

  /** Resume after a dropped connection: which parts S3 already has, and fresh URLs for the rest. */
  async resumeUpload(userId: string, documentId: string): Promise<UploadTarget> {
    const { doc, booking } = await this.ownDocument(userId, documentId);
    if (doc.status !== 'UPLOADING') throw new ApiError('CONFLICT', 'This file has already been uploaded.', HttpStatus.CONFLICT);
    this.assertCanSubmit(booking);
    const uploaded = doc.uploadId ? (await this.files.listParts('documents', doc.fileKey!, doc.uploadId)).map((p) => p.partNumber) : [];
    return this.target(doc, uploaded);
  }

  /**
   * TRD 8.1 step 5: the file must be in S3, the declared size, the declared type
   * (by its first bytes, not the browser's word) and match the SHA-256 the
   * browser computed. Replaces the previous file for the same item.
   */
  async complete(userId: string, documentId: string): Promise<TravellerDocumentsView> {
    const { doc, booking } = await this.ownDocument(userId, documentId);
    if (doc.status !== 'UPLOADING') return this.travellerView(userId, booking.id); // repeated call: already done
    this.assertCanSubmit(booking);
    const key = doc.fileKey!;

    if (doc.uploadId) {
      const parts = await this.files.listParts('documents', key, doc.uploadId);
      const expected = partCount(doc.sizeBytes!);
      const have = new Set(parts.map((p) => p.partNumber));
      const missingParts = Array.from({ length: expected }, (_, i) => i + 1).filter((n) => !have.has(n));
      if (missingParts.length) {
        throw new ApiError('UPLOAD_INCOMPLETE', 'Part of the file is still missing. Resume the upload to send it.', HttpStatus.CONFLICT, { missingParts });
      }
      await this.files.completeMultipart('documents', key, doc.uploadId, parts.filter((p) => p.partNumber <= expected));
    }

    const head = await this.files.head('documents', key);
    if (!head) throw new ApiError('UPLOAD_INCOMPLETE', 'We have not received the file yet. Please try the upload again.', HttpStatus.CONFLICT);
    const body = head.size === doc.sizeBytes ? await this.files.get('documents', key) : null;
    const problem =
      !body ? 'The file did not arrive in full. Please upload it again.'
      : sniffMime(body) !== doc.mimeType ? 'That file is not a real JPEG, PNG or PDF. Please upload a different copy.'
      : sha256(body) !== doc.sha256 ? 'The file changed on the way. Please upload it again.'
      : null;
    if (problem) {
      await this.files.delete('documents', key);
      await this.prisma.$transaction(async (tx) => {
        await this.states.transition(tx, doc.id, 'DELETED', { reason: problem });
        await tx.document.update({ where: { id: doc.id }, data: { fileKey: null } });
      });
      throw new ApiError('FILE_REJECTED', problem, HttpStatus.UNPROCESSABLE_ENTITY);
    }

    const replacedKeys = await this.prisma.$transaction(async (tx) => {
      await this.bookings.lockForFulfilment(tx, booking.id); // one completion per booking at a time
      const locked = await this.states.lock(tx, doc.id);
      if (locked.status !== 'UPLOADING') return [];
      const replaced = await this.supersede(tx, booking.id, doc.type, doc.id, booking.visaRetryAt);
      await this.states.transition(tx, doc.id, 'RECEIVED', { data: { uploadId: null } });
      await this.maybeSubmit(tx, booking.id);
      return replaced;
    });
    await this.removeFiles(replacedKeys);
    return this.travellerView(userId, booking.id);
  }

  /** PRD 8.1: next of kin is a form, stored field-encrypted as a FORM document. */
  async saveNextOfKin(userId: string, bookingId: string, data: NextOfKin): Promise<TravellerDocumentsView> {
    const b = await this.ownBooking(userId, bookingId);
    this.assertCanSubmit(b);
    await this.assertConsent(userId);
    const item = checklistFor(b).find((i) => i.type === 'NEXT_OF_KIN' && i.kind === 'FORM');
    if (!item) throw new ApiError('CONFLICT', 'This package does not ask for next of kin details.', HttpStatus.CONFLICT);

    await this.prisma.$transaction(async (tx) => {
      await this.bookings.lockForFulfilment(tx, bookingId);
      const doc = await tx.document.create({ data: { bookingId, type: item.type, formData: this.cipher.encrypt(JSON.stringify(data)), fileName: null } });
      await this.supersede(tx, bookingId, item.type, doc.id);
      await this.states.transition(tx, doc.id, 'RECEIVED', { data: { scannedAt: new Date() } }); // nothing to scan
      await this.maybeSubmit(tx, bookingId);
    });
    return this.travellerView(userId, bookingId);
  }

  /** What we read from their passport, with the number cut short. */
  async passportOf(userId: string): Promise<PassportView | null> {
    const doc = await this.prisma.document.findFirst({ where: { type: 'PASSPORT', status: 'APPROVED', formData: { not: null }, booking: { userId } }, orderBy: { reviewedAt: 'desc' } });
    if (!doc?.formData) return null;
    const { number, ...rest } = JSON.parse(this.cipher.decrypt(doc.formData)) as PassportDetails;
    return { ...rest, numberEnding: number.slice(-3) };
  }

  /** Try a refused visa again: the file goes back to review, and papers already approved can be sent afresh. */
  async retryVisa(userId: string, bookingId: string, now = new Date()): Promise<TravellerDocumentsView> {
    const b = await this.ownBooking(userId, bookingId);
    await this.prisma.$transaction(async (tx) => {
      const locked = await this.bookings.lockForFulfilment(tx, bookingId);
      if (locked.status !== 'PAID' || locked.currentStage !== 'VISA_REFUSED') throw new ApiError('CONFLICT', 'There is no refused visa to try again.', HttpStatus.CONFLICT);
      if (b.cohort.departureDate.getTime() - now.getTime() < VISA_RETRY_DAYS * 86_400_000) throw new ApiError('CONFLICT', 'There isn’t enough time before this trip to apply again. You can move to a later batch.', HttpStatus.CONFLICT);
      await this.stages.transition(tx, bookingId, 'UNDER_REVIEW', { kind: 'SYSTEM' }, 'Trying the visa again');
      await this.bookings.allowVisaRetry(tx, bookingId, now);
      await this.outbox.write(tx, { eventType: 'visa.retry', aggregateType: 'Booking', aggregateId: bookingId, payload: { bookingId } });
    });
    return this.travellerView(userId, bookingId);
  }

  // ------------------------------------------------------------ Viewing (every role)

  /**
   * TRD 8.2: a 60-second link after an access check, and every view is audited.
   * Anyone without access gets "not found", so IDs cannot be probed.
   * An agent opening a file starts the review (TRD 5.3).
   */
  async viewUrl(user: AuthUser, documentId: string): Promise<ViewLink> {
    const doc = await this.prisma.document.findUnique({ where: { id: documentId } });
    if (!doc || !doc.fileKey || doc.status === 'UPLOADING' || doc.status === 'DELETED') throw ApiError.notFound('Document not found.');
    const booking = await this.bookings.fileContext(doc.bookingId);
    if (!booking || !canSeeBooking(user, booking)) throw ApiError.notFound('Document not found.');
    if (user.role !== 'TRAVELLER' && !doc.scannedAt) {
      throw new ApiError('CONFLICT', 'This file is still being checked. Try again in a minute.', HttpStatus.CONFLICT);
    }

    const staff = user.role === 'AGENT' || user.role === 'ADMIN';
    let breakGlassGrantId: string | null = null;
    if (user.role === 'ADMIN') {
      const grant = await this.prisma.breakGlassGrant.findFirst({
        where: { adminId: user.id, bookingId: doc.bookingId, expiresAt: { gt: new Date() } },
        orderBy: { expiresAt: 'desc' },
        select: { id: true },
      });
      breakGlassGrantId = grant?.id ?? null;
      if (['CANCELLED', 'COMPLETED'].includes(booking.status) && !breakGlassGrantId) {
        throw ApiError.forbidden('Viewing documents on a closed booking requires an active 15-minute break-glass grant.');
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await this.audit.record(tx, {
        action: 'DOCUMENT_VIEWED',
        entityType: 'Document',
        entityId: doc.id,
        after: { bookingId: doc.bookingId, type: doc.type, viewerRole: user.role, ...(breakGlassGrantId ? { breakGlassGrantId } : {}) },
      });
      if (staff && doc.status === 'RECEIVED' && !doc.supersededAt) {
        await this.states.transition(tx, doc.id, 'UNDER_REVIEW');
        await this.startReview(tx, booking.id, user);
      }
    });
    return { url: await this.files.presignGet('documents', doc.fileKey, VIEW_TTL_SECONDS), expiresInSeconds: VIEW_TTL_SECONDS };
  }

  // ------------------------------------------------------------ Staff review (A-05)

  async review(reviewer: AuthUser, documentId: string, decision: 'APPROVE' | 'NEEDS_FIXING', reason?: string, passport?: PassportDetails): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const doc = await this.states.lock(tx, documentId);
      if (doc.status === 'UPLOADING' || doc.status === 'DELETED' || doc.supersededAt) throw ApiError.notFound('Document not found.');
      if (!doc.scannedAt) throw new ApiError('CONFLICT', 'This file is still being checked. Try again in a minute.', HttpStatus.CONFLICT);
      const booking = await this.bookings.lockForFulfilment(tx, doc.bookingId);
      if (booking.status !== 'PAID') throw new ApiError('CONFLICT', 'Documents are reviewed for paid bookings only.', HttpStatus.CONFLICT);
      if (booking.currentStage && LOCKED_STAGES.includes(booking.currentStage as Stage)) {
        throw new ApiError('CONFLICT', 'This booking is with the operator. Move it back to Under review before changing documents.', HttpStatus.CONFLICT);
      }
      const to = decision === 'APPROVE' ? 'APPROVED' : 'NEEDS_FIXING';
      if (doc.status !== to) await this.states.transition(tx, doc.id, to, { reviewerId: reviewer.id, reason: to === 'NEEDS_FIXING' ? reason : null });
      if (passport && doc.type === 'PASSPORT' && to === 'APPROVED') {
        await tx.document.update({ where: { id: doc.id }, data: { formData: this.cipher.encrypt(JSON.stringify(passport)) } });
        await this.audit.record(tx, { action: 'PASSPORT_DETAILS_RECORDED', entityType: 'Document', entityId: doc.id });
      }
      await this.startReview(tx, booking.id, reviewer);
      return doc.bookingId;
    });
  }

  // ------------------------------------------------------------ Worker: scan (TRD 8.1 step 6)

  /** Idempotent: a document is scanned once. Returns what happened, for logs and tests. */
  async scan(documentId: string): Promise<'CLEAN' | 'INFECTED' | 'UNREADABLE' | 'SKIPPED'> {
    const doc = await this.prisma.document.findUnique({ where: { id: documentId } });
    if (!doc || !doc.fileKey || doc.scannedAt || doc.status !== 'RECEIVED') return 'SKIPPED';
    const key = doc.fileKey;
    const body = await this.files.get('documents', key);

    const result = await this.scanner.scan(body);
    if (!result.clean) {
      this.logger.warn({ alert: 'document_malware', documentId, signature: result.signature }, 'Malware found in an uploaded document');
      await this.reject(doc, { signature: result.signature });
      return 'INFECTED';
    }

    let clean: Buffer;
    try {
      clean = stripMetadata(body, doc.mimeType as DocumentMimeType).data;
    } catch (err) {
      await this.reject(doc, { error: String(err) });
      return 'UNREADABLE';
    }
    if (clean !== body) await this.files.put('documents', key, clean, doc.mimeType!);

    await this.prisma.$transaction(async (tx) => {
      const locked = await this.states.lock(tx, doc.id);
      if (locked.status !== 'RECEIVED' || locked.scannedAt) return;
      await tx.document.update({ where: { id: doc.id }, data: { scannedAt: new Date(), sha256: sha256(clean), sizeBytes: clean.length } });
      await this.audit.record(tx, { action: 'DOCUMENT_SCANNED', entityType: 'Document', entityId: doc.id, after: { metadataRemoved: clean !== body } });
    });
    return 'CLEAN';
  }

  /** Called when the scan job has failed on every attempt (Architecture 8: NEEDS_FIXING and alert). */
  async scanGaveUp(documentId: string, error: string): Promise<void> {
    const doc = await this.prisma.document.findUnique({ where: { id: documentId } });
    if (!doc || doc.scannedAt || doc.status !== 'RECEIVED') return;
    this.logger.error({ alert: 'document_scan_failed', documentId, error }, 'Document scan failed on every attempt');
    await this.reject(doc, { error });
  }

  // ------------------------------------------------------------ Worker: retention (TRD 8.3)

  /** Sets deleteAfter = return date + 90 days for documents of completed cohorts that do not have it yet. */
  async scheduleDeletion(cohortId?: string): Promise<number> {
    const cohorts = (await this.cohorts.completed()).filter((c) => !cohortId || c.id === cohortId);
    let marked = 0;
    for (const c of cohorts) {
      const ids = await this.bookings.idsForCohort(c.id);
      if (!ids.length) continue;
      const deleteAfter = new Date(c.returnDate.getTime() + RETENTION_DAYS * 86_400_000);
      const r = await this.prisma.document.updateMany({ where: { bookingId: { in: ids }, deleteAfter: null }, data: { deleteAfter } });
      marked += r.count;
    }
    return marked;
  }

  /**
   * Deletes documents past deleteAfter unless the booking has an open refund or
   * support thread. Also clears files of superseded documents and abandons
   * uploads that never finished. Every deletion is audited.
   */
  async purge(now = new Date()): Promise<{ deleted: number; held: number; abandoned: number; cleaned: number }> {
    const due = await this.prisma.document.findMany({ where: { deleteAfter: { lt: now }, status: { not: 'DELETED' } }, take: 500 });
    const held = await this.bookingsOnHold([...new Set(due.map((d) => d.bookingId))]);
    let deleted = 0;
    for (const doc of due) {
      if (held.has(doc.bookingId)) continue;
      if (doc.uploadId) await this.files.abortMultipart('documents', doc.fileKey!, doc.uploadId).catch(() => undefined);
      if (doc.fileKey) await this.files.delete('documents', doc.fileKey);
      await this.prisma.$transaction(async (tx) => {
        await this.states.transition(tx, doc.id, 'DELETED', { reason: 'RETENTION' });
        await tx.document.update({ where: { id: doc.id }, data: { fileKey: null, formData: null, uploadId: null } });
      });
      deleted++;
    }

    const staleBefore = new Date(now.getTime() - STALE_UPLOAD_HOURS * 3_600_000);
    const stale = await this.prisma.document.findMany({ where: { status: 'UPLOADING', createdAt: { lt: staleBefore } }, take: 500 });
    for (const doc of stale) {
      if (doc.uploadId) await this.files.abortMultipart('documents', doc.fileKey!, doc.uploadId).catch(() => undefined);
      if (doc.fileKey) await this.files.delete('documents', doc.fileKey);
      await this.prisma.$transaction(async (tx) => {
        await this.states.transition(tx, doc.id, 'DELETED', { reason: 'UPLOAD_ABANDONED' });
        await tx.document.update({ where: { id: doc.id }, data: { fileKey: null, uploadId: null } });
      });
    }

    // Files of replaced or rejected uploads whose immediate removal did not happen.
    const leftovers = await this.prisma.document.findMany({ where: { status: 'DELETED', fileKey: { not: null } }, take: 500 });
    for (const doc of leftovers) {
      await this.files.delete('documents', doc.fileKey!);
      await this.prisma.document.update({ where: { id: doc.id }, data: { fileKey: null, formData: null } });
    }
    return { deleted, held: due.length - deleted, abandoned: stale.length, cleaned: leftovers.length };
  }

  /**
   * After a missed payment moves a seat, the papers already sent go with it, so nobody uploads them twice.
   * They land on the latest booking even if the traveller has moved again since. Safe to repeat.
   */
  async followMove(fromBookingId: string, toBookingId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      let to = await this.bookings.fileContext(toBookingId, tx);
      while (to?.transferredToId) to = await this.bookings.fileContext(to.transferredToId, tx);
      if (!to || to.id === fromBookingId) return 0;
      await this.bookings.lockForFulfilment(tx, to.id);
      const has = new Set(currentDocuments(await tx.document.findMany({ where: { bookingId: to.id } })).keys());
      const wanted = new Set(checklistFor(to).map((i) => i.type));
      const docs = [...currentDocuments(await tx.document.findMany({ where: { bookingId: fromBookingId } })).values()].filter((d) => wanted.has(d.type) && !has.has(d.type));
      if (!docs.length) return 0;
      await tx.document.updateMany({ where: { id: { in: docs.map((d) => d.id) } }, data: { bookingId: to.id } });
      await this.audit.record(tx, { action: 'DOCUMENTS_MOVED', entityType: 'Booking', entityId: to.id, actorId: null, actorRole: 'SYSTEM', after: { fromBookingId, types: docs.map((d) => d.type) } });
      await this.maybeSubmit(tx, to.id);
      return docs.length;
    });
  }

  // ------------------------------------------------------------ Helpers

  /** Moves SUBMITTED to UNDER_REVIEW when staff first act on the file (TRD 5.3). */
  private async startReview(tx: Tx, bookingId: string, user: AuthUser): Promise<void> {
    const b = await this.bookings.lockForFulfilment(tx, bookingId);
    if (b.currentStage === 'SUBMITTED') await this.stages.transition(tx, bookingId, 'UNDER_REVIEW', { kind: 'USER', id: user.id, role: user.role });
  }

  /** TRD 5.3: SUBMITTED is set automatically once every required item is handed in. */
  private async maybeSubmit(tx: Tx, bookingId: string): Promise<void> {
    const b = await this.bookings.fileContext(bookingId, tx);
    if (!b || b.status !== 'PAID' || b.currentStage) return;
    const docs = await tx.document.findMany({ where: { bookingId } });
    if (tally(checklistOf(checklistFor(b), docs)).allSubmitted) await this.stages.transition(tx, bookingId, 'SUBMITTED', { kind: 'SYSTEM' });
  }

  /** Marks earlier documents of this type as replaced. Returns their file keys for removal after commit. */
  private async supersede(tx: Tx, bookingId: string, type: string, keepId: string, retryAt: Date | null = null): Promise<string[]> {
    const previous = await tx.document.findMany({ where: { bookingId, type, id: { not: keepId }, supersededAt: null, status: { notIn: ['UPLOADING', 'DELETED'] } } });
    const keys: string[] = [];
    for (const p of previous) {
      if (p.status === 'APPROVED' && !replaceable(p, retryAt)) throw new ApiError('CONFLICT', 'This item is already approved.', HttpStatus.CONFLICT);
      await this.states.transition(tx, p.id, 'DELETED', { superseded: true });
      if (p.fileKey) keys.push(p.fileKey);
    }
    return keys;
  }

  private async removeFiles(keys: string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.files.delete('documents', key);
        await this.prisma.document.updateMany({ where: { fileKey: key, deletedAt: { not: null } }, data: { fileKey: null, formData: null } });
      } catch (err) {
        this.logger.warn({ err: String(err) }, 'Could not remove a replaced file; the retention job will retry');
      }
    }
  }

  private async reject(doc: Document, detail: Record<string, string>): Promise<void> {
    if (doc.fileKey) await this.files.delete('documents', doc.fileKey);
    await this.prisma.$transaction(async (tx) => {
      const locked = await this.states.lock(tx, doc.id);
      if (locked.status !== 'RECEIVED') return;
      await this.states.transition(tx, doc.id, 'NEEDS_FIXING', { reason: REJECTED_FILE_REASON });
      await tx.document.update({ where: { id: doc.id }, data: { fileKey: null } });
      await this.audit.record(tx, { action: 'DOCUMENT_FILE_REJECTED', entityType: 'Document', entityId: doc.id, actorId: null, actorRole: 'SYSTEM', after: detail });
    });
  }

  /** Bookings whose documents must be kept: an open refund or support thread (TRD 8.3). */
  private async bookingsOnHold(bookingIds: string[]): Promise<Set<string>> {
    if (!bookingIds.length) return new Set();
    // Read-only checks on Money and Engagement tables. When Engagement gets its own
    // module (M6) these move behind its public API.
    const [refunds, threads] = await Promise.all([
      this.prisma.refund.findMany({ where: { bookingId: { in: bookingIds }, status: { in: ['REQUESTED', 'APPROVED', 'PROCESSING'] } }, select: { bookingId: true } }),
      this.prisma.supportThread.findMany({ where: { bookingId: { in: bookingIds }, status: { not: 'RESOLVED' } }, select: { bookingId: true } }),
    ]);
    return new Set([...refunds.map((r) => r.bookingId), ...threads.map((t) => t.bookingId!)]);
  }

  private async target(doc: Document, uploaded: number[]): Promise<UploadTarget> {
    const key = doc.fileKey!;
    if (!doc.uploadId) {
      const post = await this.files.presignPost('documents', key, { contentType: doc.mimeType!, maxBytes: doc.sizeBytes!, ttlSeconds: POST_TTL_SECONDS });
      return { documentId: doc.id, method: 'POST', url: post.url, fields: post.fields, expiresInSeconds: POST_TTL_SECONDS };
    }
    const done = new Set(uploaded);
    const parts: { partNumber: number; url: string }[] = [];
    for (let n = 1; n <= partCount(doc.sizeBytes!); n++) {
      if (!done.has(n)) parts.push({ partNumber: n, url: await this.files.presignPart('documents', key, doc.uploadId, n, PART_TTL_SECONDS) });
    }
    return { documentId: doc.id, method: 'MULTIPART', partSize: UPLOAD_PART_BYTES, parts, uploadedParts: [...done].sort((a, b) => a - b), expiresInSeconds: PART_TTL_SECONDS };
  }

  nextOfKinOf(docs: Document[]): NextOfKin | null {
    const d = currentDocuments(docs).get('NEXT_OF_KIN');
    return d?.formData ? (JSON.parse(this.cipher.decrypt(d.formData)) as NextOfKin) : null;
  }

  private async ownBooking(userId: string, bookingId: string): Promise<BookingFileContext> {
    const b = await this.bookings.fileContext(bookingId);
    if (!b || !mayHandlePapers(b, userId)) throw ApiError.notFound('Booking not found.');
    return b;
  }

  private async ownDocument(userId: string, documentId: string): Promise<{ doc: Document; booking: BookingFileContext }> {
    const doc = await this.prisma.document.findUnique({ where: { id: documentId } });
    const booking = doc ? await this.bookings.fileContext(doc.bookingId) : null;
    if (!doc || !booking || !mayHandlePapers(booking, userId)) throw ApiError.notFound('Document not found.');
    return { doc, booking };
  }

  /** Why the traveller cannot hand in documents now, or null if they can. */
  private submitBlocker(b: BookingFileContext): string | null {
    if (b.status !== 'PAID') return 'Documents open once your seat is paid.';
    if (b.operatorDecision === 'REJECTED') return 'Your operator could not accept this booking. Hajjly will contact you.';
    if (b.currentStage && LOCKED_STAGES.includes(b.currentStage as Stage)) return 'Your documents are with your operator. Contact support if something needs to change.';
    return null;
  }

  private assertCanSubmit(b: BookingFileContext): void {
    const blocker = this.submitBlocker(b);
    if (blocker) throw new ApiError('CONFLICT', blocker, HttpStatus.CONFLICT);
  }

  private async assertConsent(userId: string): Promise<void> {
    if (!(await this.users.hasCurrentConsent(userId, 'DOCUMENT_STORAGE'))) {
      throw new ApiError('PRECONDITION_FAILED', 'Agree to how we store your documents before uploading.', HttpStatus.UNPROCESSABLE_ENTITY, { consent: 'DOCUMENT_STORAGE' });
    }
  }
}

export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Keeps a display name only: no paths, no control characters. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  return base.replace(/[\u0000-\u001f\u007f"]/g, '').slice(0, 120) || 'file';
}
