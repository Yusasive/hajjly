import { HttpStatus, Injectable } from '@nestjs/common';
import { canSetStage, STAGE_TRANSITIONS, type ChecklistItem, type Role, type Stage } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { Tx } from '../../platform/prisma/prisma.service';
import { BookingsService } from '../booking';
import { checklistOf, tally } from './checklist';

export type StageActor = { kind: 'SYSTEM' } | { kind: 'USER'; id: string; role: Role };

/**
 * The only place a booking's stage changes (TRD 5.3, Architecture principle 3).
 * Checks the move, who may make it and the document guard, then writes the
 * StageEvent, Booking.currentStage, the audit row and the outbox event together.
 */
@Injectable()
export class StageStateMachine {
  constructor(
    private readonly bookings: BookingsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async transition(tx: Tx, bookingId: string, to: Stage, actor: StageActor, note?: string): Promise<void> {
    const booking = await this.bookings.lockForFulfilment(tx, bookingId);
    if (booking.status !== 'PAID') throw new ApiError('CONFLICT', 'Stages apply to paid bookings only.', HttpStatus.CONFLICT);
    const from = (booking.currentStage as Stage | null) ?? null;

    if (from === null) {
      if (to !== 'SUBMITTED' || actor.kind !== 'SYSTEM') throw this.invalid(from, to);
    } else {
      if (!STAGE_TRANSITIONS[from].includes(to)) throw this.invalid(from, to);
      if (actor.kind === 'USER' && (from === 'VISA_REFUSED' || !canSetStage(actor.role, to))) {
        throw new ApiError('FORBIDDEN', `Your role cannot set ${to}.`, HttpStatus.FORBIDDEN, { stage: to });
      }
    }

    if (to === 'SENT_TO_OPERATOR') {
      const ctx = await this.bookings.fileContext(bookingId, tx);
      const docs = await tx.document.findMany({ where: { bookingId } });
      const t = tally(checklistOf(ctx!.cohort.package.documentChecklist as unknown as ChecklistItem[], docs));
      if (!t.allApproved) {
        throw new ApiError('DOCUMENTS_INCOMPLETE', 'Every required document must be approved before sending to the operator.', HttpStatus.CONFLICT, {
          missing: t.missing,
          needsFixing: t.needsFixing,
          approved: t.approvedRequired,
          required: t.required,
        });
      }
    }
    if (actor.kind === 'USER' && booking.operatorDecision === 'REJECTED') {
      throw new ApiError('CONFLICT', 'The operator rejected this booking. Hajjly is handling the refund.', HttpStatus.CONFLICT);
    }

    const changedById = actor.kind === 'USER' ? actor.id : null;
    await tx.stageEvent.create({ data: { bookingId, fromStage: from, stage: to, note: note ?? null, changedById } });
    await this.bookings.recordStage(tx, bookingId, to);
    await this.audit.record(tx, {
      action: `STAGE_${to}`,
      entityType: 'Booking',
      entityId: bookingId,
      ...(actor.kind === 'SYSTEM' ? { actorId: null, actorRole: 'SYSTEM' } : {}),
      before: { stage: from },
      after: { stage: to, note },
    });
    await this.outbox.write(tx, {
      eventType: 'booking.stage_changed',
      aggregateType: 'Booking',
      aggregateId: bookingId,
      payload: { bookingId, userId: booking.userId, cohortId: booking.cohortId, from, to, note: note ?? null },
    });
  }

  private invalid(from: Stage | null, to: Stage): ApiError {
    return new ApiError('INVALID_TRANSITION', `A booking cannot move from ${from ?? 'no stage'} to ${to}.`, HttpStatus.CONFLICT, { from, to });
  }
}
