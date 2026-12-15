import type { Document } from '@prisma/client';
import type { ChecklistEntry, ChecklistItem, DocumentStatus, DocumentSummary } from '@hajjly/shared';
import { SUBMITTED_DOCUMENT_STATUSES } from '@hajjly/shared';

/** The document that currently stands for a checklist item: not superseded, not deleted, upload finished. */
export function currentDocuments(docs: Document[]): Map<string, Document> {
  const current = new Map<string, Document>();
  for (const d of docs) {
    if (d.supersededAt || d.status === 'UPLOADING' || d.status === 'DELETED') continue;
    const prev = current.get(d.type);
    if (!prev || prev.createdAt < d.createdAt) current.set(d.type, d);
  }
  return current;
}

export function summarise(d: Document): DocumentSummary {
  return {
    id: d.id,
    status: d.status as DocumentStatus,
    fileName: d.fileName,
    sizeBytes: d.sizeBytes,
    uploadedAt: d.createdAt.toISOString(),
    rejectionReason: d.status === 'NEEDS_FIXING' ? d.rejectionReason : null,
    scanned: !!d.scannedAt,
    reviewedAt: d.reviewedAt?.toISOString() ?? null,
  };
}

export function checklistOf(items: ChecklistItem[], docs: Document[]): ChecklistEntry[] {
  const current = currentDocuments(docs);
  return items.map((item) => {
    const d = current.get(item.type);
    return { ...item, kind: item.kind ?? 'UPLOAD', document: d ? summarise(d) : null };
  });
}

export interface ChecklistTally {
  /** Labels of required items with nothing handed in (or only a rejected file). */
  missing: string[];
  needsFixing: string[];
  awaitingReview: number;
  approvedRequired: number;
  required: number;
  /** Every required item handed in (TRD 5.3: SUBMITTED). */
  allSubmitted: boolean;
  /** Every required item approved (TRD 5.3: SENT_TO_OPERATOR). */
  allApproved: boolean;
}

export function tally(entries: ChecklistEntry[]): ChecklistTally {
  const required = entries.filter((e) => e.required);
  const missing = required.filter((e) => !e.document).map((e) => e.label);
  const needsFixing = entries.filter((e) => e.document?.status === 'NEEDS_FIXING').map((e) => e.label);
  const awaitingReview = entries.filter((e) => e.document && (e.document.status === 'RECEIVED' || e.document.status === 'UNDER_REVIEW') && e.document.scanned).length;
  const approvedRequired = required.filter((e) => e.document?.status === 'APPROVED').length;
  return {
    missing,
    needsFixing,
    awaitingReview,
    approvedRequired,
    required: required.length,
    allSubmitted: required.every((e) => !!e.document && SUBMITTED_DOCUMENT_STATUSES.includes(e.document.status)),
    allApproved: required.every((e) => e.document?.status === 'APPROVED'),
  };
}
