import { HttpStatus, Injectable } from '@nestjs/common';
import type { ChecklistItem, CohortStatus, RefundRule } from '@hajjly/shared';
import { AuditService } from '../../../platform/audit/audit.service';
import { ApiError } from '../../../platform/http/api-error';
import { OutboxService } from '../../../platform/outbox/outbox.service';
import type { Tx } from '../../../platform/prisma/prisma.service';
import { Transitions } from '../../../platform/state-machine/transitions';
import { publishBlockers } from './publish-policy';

/** TRD 5.2, plus DRAFT -> CANCELLED for proposals that will not go ahead. */
export const COHORT_TRANSITIONS = new Transitions<CohortStatus>('Cohort', {
  DRAFT: ['OPEN', 'CANCELLED'],
  OPEN: ['FULL', 'CONFIRMED', 'CANCELLED'],
  FULL: ['OPEN', 'CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['DEPARTED', 'CANCELLED'],
  DEPARTED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
});

/**
 * The only place a cohort's status changes (Architecture principle 3). Locks the
 * row, checks the move and its guard, then writes the change, the audit row and
 * the outbox event in the caller's transaction.
 */
@Injectable()
export class CohortStateMachine {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async transition(tx: Tx, cohortId: string, to: CohortStatus, opts: { reason?: string; now?: Date; actorId?: string | null } = {}): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Cohort" WHERE id = ${cohortId}::uuid FOR UPDATE`;
    if (!locked.length) throw ApiError.notFound('Cohort not found.');
    const cohort = await tx.cohort.findUniqueOrThrow({ where: { id: cohortId }, include: { package: { include: { operator: true } } } });
    const from = cohort.status as CohortStatus;
    COHORT_TRANSITIONS.assert(from, to);

    if (from === 'DRAFT' && to === 'OPEN') {
      const blockers = publishBlockers({
        now: opts.now ?? new Date(),
        cohort,
        pkg: {
          ...cohort.package,
          refundSchedule: cohort.package.refundSchedule as unknown as RefundRule[],
          documentChecklist: cohort.package.documentChecklist as unknown as ChecklistItem[],
        },
        operator: cohort.package.operator,
      });
      if (blockers.length) {
        throw new ApiError('PRECONDITION_FAILED', 'This cohort cannot be published yet.', HttpStatus.UNPROCESSABLE_ENTITY, { blockers });
      }
    }

    if (to === 'CONFIRMED' && cohort.seatsPaid < cohort.minimumSize) {
      throw new ApiError('PRECONDITION_FAILED', `This cohort needs ${cohort.minimumSize} paid travellers to be confirmed; it has ${cohort.seatsPaid}.`, HttpStatus.UNPROCESSABLE_ENTITY, {
        seatsPaid: cohort.seatsPaid,
        minimumSize: cohort.minimumSize,
      });
    }

    await tx.cohort.update({ where: { id: cohortId }, data: { status: to } });
    await this.audit.record(tx, { action: `COHORT_${to}`, entityType: 'Cohort', entityId: cohortId, before: { status: from }, after: { status: to, reason: opts.reason } });
    await this.outbox.write(tx, {
      eventType: `cohort.${to.toLowerCase()}`,
      aggregateType: 'Cohort',
      aggregateId: cohortId,
      payload: { cohortId, from, to, reason: opts.reason, packageVersion: cohort.package.version, actorId: opts.actorId ?? null },
    });
  }
}
