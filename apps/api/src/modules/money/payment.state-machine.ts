import { Injectable } from '@nestjs/common';
import type { Payment, PaymentStatus, Prisma } from '@prisma/client';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { Tx } from '../../platform/prisma/prisma.service';
import { Transitions } from '../../platform/state-machine/transitions';

/** A failed or abandoned payment can still turn out to have succeeded when verified later: the money is real. */
export const PAYMENT_TRANSITIONS = new Transitions<PaymentStatus>('Payment', {
  INITIATED: ['SUCCESS', 'FAILED', 'ABANDONED'],
  FAILED: ['SUCCESS'],
  ABANDONED: ['SUCCESS'],
  SUCCESS: [],
});

@Injectable()
export class PaymentStateMachine {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async lockByReference(tx: Tx, reference: string): Promise<Payment | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Payment" WHERE "providerReference" = ${reference} FOR UPDATE`;
    return rows[0] ? tx.payment.findUniqueOrThrow({ where: { id: rows[0].id } }) : null;
  }

  async transition(tx: Tx, paymentId: string, to: PaymentStatus, data: Omit<Prisma.PaymentUpdateInput, 'status'> = {}): Promise<Payment> {
    const p = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw ApiError.notFound('Payment not found.');
    PAYMENT_TRANSITIONS.assert(p.status, to);
    const updated = await tx.payment.update({ where: { id: paymentId }, data: { ...data, status: to } });
    await this.audit.record(tx, { action: `PAYMENT_${to}`, entityType: 'Payment', entityId: paymentId, before: { status: p.status }, after: { status: to, amountMinor: p.amountMinor, reference: p.providerReference } });
    if (to !== 'SUCCESS') {
      await this.outbox.write(tx, { eventType: `payment.${to.toLowerCase()}`, aggregateType: 'Payment', aggregateId: paymentId, payload: { paymentId, bookingId: p.bookingId } });
    }
    return updated;
  }
}
