import { z } from 'zod';
import { DOCUMENT_MIME_TYPES, MAX_DOCUMENT_BYTES, STAGES, type DocumentStatus, type Stage } from '../fulfilment';
import type { ChecklistItem } from './package';
import { passportSchema } from './trip';

/** POST /bookings/:id/documents/upload-url (TRD 8.1). */
export const uploadRequestSchema = z.object({
  type: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(DOCUMENT_MIME_TYPES, { message: 'Upload a JPEG, PNG or PDF.' }),
  sizeBytes: z.number().int().min(1).max(MAX_DOCUMENT_BYTES, 'Files must be 10 MB or less.'),
  /** Hex SHA-256 of the file, checked when the upload is completed. */
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export type UploadRequest = z.input<typeof uploadRequestSchema>;

/** Next of kin (PRD 8.1: a form, not an upload). Stored field-encrypted. */
export const nextOfKinSchema = z.object({
  fullName: z.string().trim().min(3).max(120),
  relationship: z.string().trim().min(2).max(60),
  phone: z.string().trim().regex(/^\+?[0-9][0-9 ]{6,19}$/, 'Enter a phone number with country code, e.g. +234 803 000 0000.'),
  email: z.union([z.email(), z.literal('')]).optional(),
  address: z.string().trim().max(300).optional(),
});
export type NextOfKin = z.output<typeof nextOfKinSchema>;

/** A-05. */
export const documentReviewSchema = z
  .object({ decision: z.enum(['APPROVE', 'NEEDS_FIXING']), reason: z.string().trim().max(300).optional(), passport: passportSchema.optional() })
  .refine((v) => v.decision === 'APPROVE' || (v.reason?.length ?? 0) >= 5, { path: ['reason'], message: 'Tell the traveller what to fix (at least 5 characters).' });
export type DocumentReview = z.input<typeof documentReviewSchema>;

export const setStageSchema = z.object({
  stage: z.enum(STAGES),
  note: z.string().trim().max(500).optional(),
  /** VISA_PROCESSING and VISA_REFUSED: spent on this visa so far, in kobo. It is not refunded if the traveller misses a payment, moves or is refused. */
  visaCostMinor: z.string().regex(/^\d{1,13}$/).optional(),
});
export type SetStage = z.input<typeof setStageSchema>;

/** O-05: the operator confirms or rejects a paid booking. Rejection goes to admin for a refund decision. */
export const operatorDecisionSchema = z
  .object({ decision: z.enum(['CONFIRM', 'REJECT']), reason: z.string().trim().max(500).optional() })
  .refine((v) => v.decision === 'CONFIRM' || (v.reason?.length ?? 0) >= 10, { path: ['reason'], message: 'Give the reason (at least 10 characters).' });
export type OperatorDecision = z.input<typeof operatorDecisionSchema>;

export const assignAgentSchema = z.object({ agentId: z.uuid().nullable() });

// ------------------------------------------------------------------ Views

export type UploadTarget =
  /** Single presigned POST: send `fields` then the file as multipart/form-data to `url`. */
  | { documentId: string; method: 'POST'; url: string; fields: Record<string, string>; expiresInSeconds: number }
  /** S3 multipart: PUT each part to its URL. Ask GET /documents/:id/upload to resume. */
  | { documentId: string; method: 'MULTIPART'; partSize: number; parts: { partNumber: number; url: string }[]; uploadedParts: number[]; expiresInSeconds: number };

export interface DocumentSummary {
  id: string;
  status: DocumentStatus;
  fileName: string | null;
  sizeBytes: number | null;
  uploadedAt: string;
  rejectionReason: string | null;
  /** Malware scan done. Staff and operators can only open scanned files. */
  scanned: boolean;
  reviewedAt: string | null;
}

export interface ChecklistEntry extends ChecklistItem {
  /** The current document for this item, if any. */
  document: DocumentSummary | null;
}

export interface StageStep {
  stage: Stage;
  at: string;
  note: string | null;
}

/** GET /bookings/:id/documents (traveller). */
export interface TravellerDocumentsView {
  bookingId: string;
  /** Uploads open once the booking is PAID. */
  canUpload: boolean;
  stage: Stage | null;
  history: StageStep[];
  checklist: ChecklistEntry[];
  /** Saved next-of-kin details, if the package asks for them. */
  nextOfKin: NextOfKin | null;
  /** T-10: once the visa is approved and they asked to join. */
  groupInviteUrl: string | null;
  needsDocumentConsent: boolean;
  /** After a refused visa: approved documents may be sent again. */
  retrying: boolean;
}

export interface Person {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}

/** A-04: one paid traveller in the staff queue. */
export interface QueueRow {
  bookingId: string;
  reference: string;
  traveller: Person;
  cohort: { id: string; title: string; departureDate: string; operatorName: string };
  stage: Stage | null;
  missing: string[];
  needsFixing: string[];
  awaitingReview: number;
  operatorDecision: 'CONFIRMED' | 'REJECTED' | null;
  assignedAgent: { id: string; name: string } | null;
  nextAction: string;
  paidAt: string | null;
}

/** Staff and operator view of one booking's file. */
export interface BookingFileView {
  bookingId: string;
  reference: string;
  status: string;
  traveller: Person & { dateOfBirth?: string | null };
  cohort: { id: string; title: string; departureDate: string; returnDate: string; operatorName: string };
  stage: Stage | null;
  history: (StageStep & { changedBy: string | null })[];
  checklist: ChecklistEntry[];
  nextOfKin: NextOfKin | null;
  operatorDecision: { decision: 'CONFIRMED' | 'REJECTED'; reason: string | null; at: string } | null;
  assignedAgent: { id: string; name: string } | null;
  /** Stage moves the viewer may make now. */
  nextStages: Stage[];
  /** True when every required item is approved (SENT_TO_OPERATOR allowed). */
  readyForOperator: boolean;
  /** Recorded visa cost, in kobo. */
  visaCostMinor: string;
  /** Family: who looks after this booking. */
  managedBy: string | null;
}

/** O-04: a booking in an operator's cohort. */
export interface OperatorBookingRow {
  bookingId: string;
  reference: string;
  status: string;
  traveller: Person;
  stage: Stage | null;
  documents: { approved: number; required: number };
  operatorDecision: 'CONFIRMED' | 'REJECTED' | null;
  paidAt: string | null;
}

export interface ViewLink {
  url: string;
  expiresInSeconds: number;
}
