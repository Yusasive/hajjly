import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { Tx } from '../../platform/prisma/prisma.service';

@Injectable()
export class AdminGovernanceStateMachine {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async decideApproval(
    tx: Tx,
    id: string,
    deciderId: string,
    decision: 'APPROVE' | 'RETURN',
    note?: string,
  ): Promise<{ kind: string; entityType: string; entityId: string; payload: Record<string, unknown> }> {
    const row = await tx.twoPersonApproval.findUnique({ where: { id } });
    if (!row) throw ApiError.notFound('Approval request not found.');
    if (row.status !== 'WAITING') {
      throw new ApiError('CONFLICT', 'This approval has already been decided.', HttpStatus.CONFLICT);
    }
    if (row.requestedById === deciderId) {
      throw new ApiError('FORBIDDEN', 'One person starts it and a different person must approve it. You cannot approve your own request.', HttpStatus.FORBIDDEN);
    }
    const nextStatus = decision === 'APPROVE' ? 'APPROVED' : 'RETURNED';
    const { count } = await tx.twoPersonApproval.updateMany({
      where: { id, status: 'WAITING' },
      data: { status: nextStatus, approvedById: deciderId, note: note || null, decidedAt: new Date() },
    });
    if (count !== 1) {
      throw new ApiError('CONFLICT', 'This approval has already been decided.', HttpStatus.CONFLICT);
    }
    await this.audit.record(tx, {
      action: decision === 'APPROVE' ? 'TWO_PERSON_APPROVED' : 'TWO_PERSON_RETURNED',
      entityType: 'TwoPersonApproval',
      entityId: id,
      before: { status: row.status },
      after: { status: nextStatus, kind: row.kind, approvedById: deciderId },
    });
    await this.outbox.write(tx, {
      eventType: decision === 'APPROVE' ? 'approval.approved' : 'approval.returned',
      aggregateType: 'TwoPersonApproval',
      aggregateId: id,
      payload: { approvalId: id, kind: row.kind, status: nextStatus },
    });
    return { kind: row.kind, entityType: row.entityType, entityId: row.entityId, payload: (row.payload ?? {}) as Record<string, unknown> };
  }

  async decideEscalation(tx: Tx, id: string, deciderId: string, decision: 'APPROVED' | 'DECLINED', note?: string): Promise<void> {
    const row = await tx.adminEscalation.findUnique({ where: { id } });
    if (!row) throw ApiError.notFound('Escalation not found.');
    const { count } = await tx.adminEscalation.updateMany({
      where: { id, status: 'WAITING' },
      data: { status: decision, decisionNote: note || null, decidedById: deciderId, decidedAt: new Date() },
    });
    if (count !== 1) throw new ApiError('CONFLICT', 'This escalation has already been decided.', HttpStatus.CONFLICT);
    await this.audit.record(tx, {
      action: decision === 'APPROVED' ? 'ADMIN_ESCALATION_APPROVED' : 'ADMIN_ESCALATION_DECLINED',
      entityType: 'AdminEscalation',
      entityId: id,
      before: { status: row.status },
      after: { status: decision, decidedById: deciderId, note: note ?? null },
    });
  }

  async retryMailFailure(tx: Tx, notificationId: string, actorId: string): Promise<void> {
    const row = await tx.notification.findFirst({ where: { id: notificationId, channel: 'EMAIL', status: 'FAILED' } });
    if (!row) throw ApiError.notFound('Failed email notification not found.');
    await tx.notification.update({ where: { id: notificationId }, data: { status: 'QUEUED', error: null } });
    await this.audit.record(tx, { action: 'MAIL_FAILURE_RETRIED', entityType: 'Notification', entityId: notificationId, after: { by: actorId } });
  }

  async respondDispute(
    tx: Tx,
    id: string,
    actorId: string,
    action: 'SUBMIT' | 'ACCEPT',
    evidence: string[],
    note: string,
  ): Promise<void> {
    const row = await tx.bankDispute.findUnique({ where: { id } });
    if (!row) throw ApiError.notFound('Dispute not found.');
    if (row.status !== 'OPEN') {
      throw new ApiError('CONFLICT', 'This bank dispute has already been answered.', HttpStatus.CONFLICT);
    }
    const nextStatus = action === 'SUBMIT' ? 'SUBMITTED' : 'LOST';
    const { count } = await tx.bankDispute.updateMany({
      where: { id, status: 'OPEN' },
      data: { status: nextStatus, evidence: evidence as Prisma.InputJsonValue, note },
    });
    if (count !== 1) {
      throw new ApiError('CONFLICT', 'This bank dispute has already been answered.', HttpStatus.CONFLICT);
    }
    await this.audit.record(tx, {
      action: 'BANK_DISPUTE_RESPONDED',
      entityType: 'BankDispute',
      entityId: id,
      before: { status: row.status },
      after: { status: nextStatus, action, actorId },
    });
    await this.outbox.write(tx, {
      eventType: 'dispute.responded',
      aggregateType: 'BankDispute',
      aggregateId: id,
      payload: { disputeId: id, status: nextStatus },
    });
  }

  async actOnWorry(tx: Tx, id: string, actorId: string, action: 'WARN' | 'INVESTIGATE' | 'CLOSE', note?: string): Promise<void> {
    const row = await tx.worryReport.findUnique({ where: { id } });
    if (!row) throw ApiError.notFound('Private report not found.');
    const nextStatus = action === 'CLOSE' ? 'CLOSED' : 'OPEN';
    await tx.worryReport.update({ where: { id }, data: { status: nextStatus } });
    await this.audit.record(tx, {
      action: `WORRY_REPORT_${action}`,
      entityType: 'WorryReport',
      entityId: id,
      before: { status: row.status },
      after: { status: nextStatus, actorId, note: note ?? null },
    });
    await this.outbox.write(tx, {
      eventType: 'worry.updated',
      aggregateType: 'WorryReport',
      aggregateId: id,
      payload: { reportId: id, action, status: nextStatus },
    });
  }
}
