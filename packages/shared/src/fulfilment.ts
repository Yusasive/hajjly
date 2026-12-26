// Documents and stage tracking rules shared by the API and the web app (TRD 5.3, 8).
// Plain data with no Zod import, so browser code can use it without pulling in Zod.

export const DOCUMENT_STATUSES = ['UPLOADING', 'RECEIVED', 'UNDER_REVIEW', 'APPROVED', 'NEEDS_FIXING', 'DELETED'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const DOCUMENT_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export type DocumentMimeType = (typeof DOCUMENT_MIME_TYPES)[number];

/** TRD 8.1: 10 MB or less. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
/** Files above this use S3 multipart so a dropped connection only repeats one part. */
export const MULTIPART_THRESHOLD_BYTES = 5 * 1024 * 1024;
/** S3's minimum part size (every part but the last). */
export const UPLOAD_PART_BYTES = 5 * 1024 * 1024;

export function partCount(sizeBytes: number): number {
  return sizeBytes > MULTIPART_THRESHOLD_BYTES ? Math.ceil(sizeBytes / UPLOAD_PART_BYTES) : 1;
}

export const STAGES = ['SUBMITTED', 'UNDER_REVIEW', 'SENT_TO_OPERATOR', 'VISA_PROCESSING', 'VISA_APPROVED', 'READY_TO_TRAVEL', 'VISA_REFUSED'] as const;
export type Stage = (typeof STAGES)[number];

/**
 * TRD 5.3. SUBMITTED is set by the system when every required item is in.
 * SENT_TO_OPERATOR can go back to UNDER_REVIEW when a document turns out to need fixing.
 */
export const STAGE_TRANSITIONS: Record<Stage, readonly Stage[]> = {
  SUBMITTED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['SENT_TO_OPERATOR'],
  SENT_TO_OPERATOR: ['VISA_PROCESSING', 'UNDER_REVIEW'],
  VISA_PROCESSING: ['VISA_APPROVED', 'VISA_REFUSED'],
  VISA_APPROVED: ['READY_TO_TRAVEL'],
  READY_TO_TRAVEL: [],
  VISA_REFUSED: ['UNDER_REVIEW'], // trying again
};

/** TRD 9.2: agents set stages up to SENT_TO_OPERATOR; operators set VISA_PROCESSING onwards; admins any. */
const AGENT_TARGETS: readonly Stage[] = ['UNDER_REVIEW', 'SENT_TO_OPERATOR'];
const OPERATOR_TARGETS: readonly Stage[] = ['VISA_PROCESSING', 'VISA_APPROVED', 'VISA_REFUSED', 'READY_TO_TRAVEL'];

export function canSetStage(role: 'TRAVELLER' | 'OPERATOR' | 'AGENT' | 'ADMIN', target: Stage): boolean {
  if (target === 'SUBMITTED') return false; // system only
  if (role === 'ADMIN') return true;
  if (role === 'AGENT') return AGENT_TARGETS.includes(target);
  if (role === 'OPERATOR') return OPERATOR_TARGETS.includes(target);
  return false;
}

/** The moves this role may make from the current stage. */
export function nextStagesFor(role: 'TRAVELLER' | 'OPERATOR' | 'AGENT' | 'ADMIN', current: Stage | null): Stage[] {
  if (!current || current === 'VISA_REFUSED') return []; // after a refusal, the traveller chooses
  return STAGE_TRANSITIONS[current].filter((s) => canSetStage(role, s));
}

/** Traveller-facing wording for each stage (T-09). */
export const STAGE_LABELS: Record<Stage, string> = {
  SUBMITTED: 'Documents submitted',
  UNDER_REVIEW: 'Hajjly is checking your documents',
  SENT_TO_OPERATOR: 'Sent to your operator for the visa',
  VISA_PROCESSING: 'Visa in progress',
  VISA_APPROVED: 'Visa approved',
  READY_TO_TRAVEL: 'Ready to travel',
  VISA_REFUSED: 'Visa refused',
};

/** The tracker shown to travellers, in order. VISA_REFUSED replaces the last steps when it happens. */
export const TRACKER_STEPS: readonly Stage[] = ['SUBMITTED', 'UNDER_REVIEW', 'SENT_TO_OPERATOR', 'VISA_PROCESSING', 'VISA_APPROVED', 'READY_TO_TRAVEL'];

export function travellerStageAction(stage: Stage | null): string {
  switch (stage) {
    case null:
      return 'Seat confirmed. Upload your documents.';
    case 'SUBMITTED':
      return 'All your documents are in. Hajjly will check them shortly.';
    case 'UNDER_REVIEW':
      return 'Hajjly is checking your documents. Fix anything marked "Needs fixing".';
    case 'SENT_TO_OPERATOR':
      return 'Your documents are with your operator, who will apply for your visa.';
    case 'VISA_PROCESSING':
      return 'Your visa application is in progress. Nothing to do for now.';
    case 'VISA_APPROVED':
      return 'Your visa is approved. Your operator will confirm travel details.';
    case 'READY_TO_TRAVEL':
      return 'You are ready to travel. Open your travel pack for flights, hotels and who to call.';
    case 'VISA_REFUSED':
      return 'Your visa was refused. Choose what you’d like to do next.';
  }
}

/** What staff should do next for one paid traveller (A-04). */
export function staffNextAction(s: { stage: Stage | null; missing: number; needsFixing: number; awaitingReview: number; operatorDecision: string | null }): string {
  if (s.operatorDecision === 'REJECTED') return 'Operator rejected: review refund';
  if (s.stage === 'VISA_REFUSED') return 'Visa refused: waiting for the traveller’s choice';
  if (s.stage === 'READY_TO_TRAVEL') return 'Nothing: ready to travel';
  if (s.stage === 'VISA_APPROVED') return 'Operator to mark ready to travel';
  if (s.stage === 'VISA_PROCESSING') return 'Operator to record visa decision';
  if (s.stage === 'SENT_TO_OPERATOR') return 'Operator to start visa';
  if (s.awaitingReview > 0) return `Review ${s.awaitingReview} document${s.awaitingReview === 1 ? '' : 's'}`;
  if (s.needsFixing > 0) return `Traveller to fix ${s.needsFixing} document${s.needsFixing === 1 ? '' : 's'}`;
  if (s.missing > 0) return `Traveller to upload ${s.missing} item${s.missing === 1 ? '' : 's'}`;
  return 'Send to operator';
}

/** Statuses that count as "handed in" for the SUBMITTED check. */
export const SUBMITTED_DOCUMENT_STATUSES: readonly DocumentStatus[] = ['RECEIVED', 'UNDER_REVIEW', 'APPROVED'];
