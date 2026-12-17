import { Injectable } from '@nestjs/common';
import type { Prisma, Refund } from '@prisma/client';
import type { RefundStatus } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { Tx } from '../../platform/prisma/prisma.service';
import { Transitions } from '../../platform/state-machine/transitions';

/**
 * TRD 7.6. APPROVED -> COMPLETED is for offline payments refunded by bank transfer.
 * FAILED -> APPROVED is an admin retry, which sends it to the provider again.
 */
export const REFUND_TRANSITIONS = new Transitions<RefundStatus>('Refund', {
  REQUESTED: ['APPROVED', 'REJECTED'],
  APPROVED: ['PROCESSING', 'COMPLETED', 'FAILED'],
  PROCESSING: ['COMPLETED', 'FAILED'],
  FAILED: ['APPROVED'],
  COMPLETED: [],
  REJECTED: [],
});

/** The only place a refund's status changes (Architecture principle 3). */
@Injectable()
export class RefundStateMachine {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async lock(tx: Tx, refundId: string): Promise<Refund> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Refund" WHERE id = ${refundId}::uuid FOR UPDATE`;
    if (!rows.length) throw ApiError.notFound('Refund not found.');
    return tx.refund.findUniqueOrThrow({ where: { id: refundId } });
  }

  async transition(tx: Tx, refundId: string, to: RefundStatus, data: Omit<Prisma.RefundUpdateInput, 'status'> = {}, note?: string): Promise<Refund> {
    const r = await this.lock(tx, refundId);
    const from = r.status as RefundStatus;
    REFUND_TRANSITIONS.assert(from, to);
    const updated = await tx.refund.update({ where: { id: refundId }, data: { ...data, status: to, ...(to === 'COMPLETED' ? { completedAt: new Date() } : {}) } });
    await this.audit.record(tx, { action: `REFUND_${to}`, entityType: 'Refund', entityId: refundId, before: { status: from }, after: { status: to, amountMinor: r.amountMinor, note } });
    await this.outbox.write(tx, {
      eventType: `refund.${to.toLowerCase()}`,
      aggregateType: 'Refund',
      aggregateId: refundId,
      payload: { refundId, bookingId: r.bookingId, paymentId: r.paymentId, amountMinor: r.amountMinor.toString(), from, to, note: note ?? null },
    });
    return updated;
  }
}
