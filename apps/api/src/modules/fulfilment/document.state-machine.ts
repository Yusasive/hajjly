import { Injectable } from '@nestjs/common';
import type { Document } from '@prisma/client';
import type { DocumentStatus } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { Tx } from '../../platform/prisma/prisma.service';
import { Transitions } from '../../platform/state-machine/transitions';

/** PRD 8.2 statuses plus UPLOADING (URL issued) and DELETED (superseded or past retention). */
export const DOCUMENT_TRANSITIONS = new Transitions<DocumentStatus>('Document', {
  UPLOADING: ['RECEIVED', 'DELETED'],
  RECEIVED: ['UNDER_REVIEW', 'APPROVED', 'NEEDS_FIXING', 'DELETED'],
  UNDER_REVIEW: ['APPROVED', 'NEEDS_FIXING', 'DELETED'],
  APPROVED: ['NEEDS_FIXING', 'DELETED'],
  NEEDS_FIXING: ['DELETED'],
  DELETED: [],
});

type Extra = {
  reason?: string | null;
  reviewerId?: string;
  /** DELETED because a newer upload replaced it. */
  superseded?: boolean;
  /** Fields set together with the status (completion details). */
  data?: { sizeBytes?: number; sha256?: string; uploadId?: null; scannedAt?: Date };
  now?: Date;
};

/** The only place a document's status changes (Architecture principle 3). */
@Injectable()
export class DocumentStateMachine {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async lock(tx: Tx, documentId: string): Promise<Document> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Document" WHERE id = ${documentId}::uuid FOR UPDATE`;
    if (!rows.length) throw ApiError.notFound('Document not found.');
    return tx.document.findUniqueOrThrow({ where: { id: documentId } });
  }

  async transition(tx: Tx, documentId: string, to: DocumentStatus, extra: Extra = {}): Promise<Document> {
    const doc = await this.lock(tx, documentId);
    const from = doc.status as DocumentStatus;
    DOCUMENT_TRANSITIONS.assert(from, to);
    const now = extra.now ?? new Date();
    const reviewed = to === 'APPROVED' || (to === 'NEEDS_FIXING' && !!extra.reviewerId);

    const updated = await tx.document.update({
      where: { id: documentId },
      data: {
        status: to,
        ...extra.data,
        rejectionReason: to === 'NEEDS_FIXING' ? (extra.reason ?? null) : to === 'APPROVED' ? null : undefined,
        ...(reviewed ? { reviewerId: extra.reviewerId ?? null, reviewedAt: now } : {}),
        ...(to === 'DELETED' ? { deletedAt: now, ...(extra.superseded ? { supersededAt: now } : {}) } : {}),
      },
    });

    await this.audit.record(tx, {
      action: `DOCUMENT_${to}`,
      entityType: 'Document',
      entityId: documentId,
      before: { status: from },
      after: { status: to, reason: extra.reason ?? undefined, superseded: extra.superseded || undefined },
    });
    await this.outbox.write(tx, {
      eventType: `document.${to.toLowerCase()}`,
      aggregateType: 'Document',
      aggregateId: documentId,
      payload: { documentId, bookingId: doc.bookingId, type: doc.type, from, to, reason: extra.reason ?? null },
    });
    return updated;
  }
}
