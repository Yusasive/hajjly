import { Injectable } from '@nestjs/common';
import type { SupportThread } from '@prisma/client';
import type { SupportStatus } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import type { Tx } from '../../platform/prisma/prisma.service';
import { Transitions } from '../../platform/state-machine/transitions';

/** A-06. A traveller writing again reopens a resolved thread. */
export const SUPPORT_TRANSITIONS = new Transitions<SupportStatus>('Support thread', {
  OPEN: ['PENDING_TRAVELLER', 'RESOLVED'],
  PENDING_TRAVELLER: ['OPEN', 'RESOLVED'],
  RESOLVED: ['OPEN'],
});

@Injectable()
export class SupportThreadStateMachine {
  constructor(private readonly audit: AuditService) {}

  async lock(tx: Tx, id: string): Promise<SupportThread> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "SupportThread" WHERE id = ${id}::uuid FOR UPDATE`;
    if (!rows.length) throw ApiError.notFound('Thread not found.');
    return tx.supportThread.findUniqueOrThrow({ where: { id } });
  }

  /** No-op when already in that status. */
  async transition(tx: Tx, id: string, to: SupportStatus): Promise<void> {
    const t = await this.lock(tx, id);
    if (t.status === to) return;
    SUPPORT_TRANSITIONS.assert(t.status as SupportStatus, to);
    await tx.supportThread.update({ where: { id }, data: { status: to } });
    await this.audit.record(tx, { action: `SUPPORT_${to}`, entityType: 'SupportThread', entityId: id, before: { status: t.status }, after: { status: to } });
  }
}
