import { Injectable } from '@nestjs/common';
import type { Prisma, ReconciliationRun } from '@prisma/client';
import { AuditService } from '../../platform/audit/audit.service';
import type { Tx } from '../../platform/prisma/prisma.service';
import { Transitions } from '../../platform/state-machine/transitions';

export type RunStatus = 'RUNNING' | 'COMPLETED' | 'FAILED';

/** A failed run (or one stuck RUNNING) can run again; a completed one is final. */
export const RUN_TRANSITIONS = new Transitions<RunStatus>('Reconciliation run', {
  RUNNING: ['COMPLETED', 'FAILED', 'RUNNING'],
  FAILED: ['RUNNING'],
  COMPLETED: [],
});

@Injectable()
export class ReconciliationRunStateMachine {
  constructor(private readonly audit: AuditService) {}

  async transition(tx: Tx, runId: string, to: RunStatus, data: Omit<Prisma.ReconciliationRunUpdateInput, 'status'> = {}): Promise<ReconciliationRun> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ReconciliationRun" WHERE id = ${runId}::uuid FOR UPDATE`;
    const run = await tx.reconciliationRun.findUniqueOrThrow({ where: { id: rows[0]!.id } });
    RUN_TRANSITIONS.assert(run.status as RunStatus, to);
    const updated = await tx.reconciliationRun.update({ where: { id: runId }, data: { ...data, status: to } });
    await this.audit.record(tx, { action: `RECONCILIATION_${to}`, entityType: 'ReconciliationRun', entityId: runId, actorId: null, actorRole: 'SYSTEM', before: { status: run.status }, after: { status: to, matched: updated.matchedCount, missingInHajjly: updated.missingInHajjly, missingAtProvider: updated.missingAtProvider, amountMismatch: updated.amountMismatch, error: updated.error } });
    return updated;
  }
}
