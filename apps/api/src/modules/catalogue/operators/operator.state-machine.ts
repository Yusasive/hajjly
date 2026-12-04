import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../platform/audit/audit.service';
import { ApiError } from '../../../platform/http/api-error';
import { OutboxService } from '../../../platform/outbox/outbox.service';
import type { Tx } from '../../../platform/prisma/prisma.service';
import { Transitions } from '../../../platform/state-machine/transitions';
import type { OperatorStatus } from '@hajjly/shared';

const transitions = new Transitions<OperatorStatus>('Operator', {
  PENDING: ['ACTIVE', 'SUSPENDED'],
  ACTIVE: ['SUSPENDED'],
  SUSPENDED: ['ACTIVE'],
});

@Injectable()
export class OperatorStateMachine {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async transition(tx: Tx, operatorId: string, to: OperatorStatus, reason?: string): Promise<void> {
    const [op] = await tx.$queryRaw<{ id: string; status: OperatorStatus; licenceNumber: string; licenceExpiresAt: Date | null }[]>`
      SELECT id, status, "licenceNumber", "licenceExpiresAt" FROM "Operator" WHERE id = ${operatorId}::uuid FOR UPDATE`;
    if (!op) throw ApiError.notFound('Operator not found.');
    transitions.assert(op.status, to);

    if (to === 'ACTIVE') {
      const blockers: string[] = [];
      if (!op.licenceNumber.trim()) blockers.push('Add the operator licence number.');
      if (op.licenceExpiresAt && op.licenceExpiresAt <= new Date()) blockers.push('The operator licence has expired.');
      if (blockers.length) throw new ApiError('PRECONDITION_FAILED', blockers.join(' '), HttpStatus.UNPROCESSABLE_ENTITY, { blockers });
    }

    await tx.operator.update({ where: { id: operatorId }, data: { status: to } });
    await this.audit.record(tx, { action: `OPERATOR_${to}`, entityType: 'Operator', entityId: operatorId, before: { status: op.status }, after: { status: to, reason } });
    await this.outbox.write(tx, { eventType: `operator.${to.toLowerCase()}`, aggregateType: 'Operator', aggregateId: operatorId, payload: { operatorId, reason } });
  }
}
