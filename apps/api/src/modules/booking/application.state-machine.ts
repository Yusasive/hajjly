import { Injectable } from '@nestjs/common';
import type { Application } from '@prisma/client';
import type { ApplicationStatus } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import type { Tx } from '../../platform/prisma/prisma.service';
import { Transitions } from '../../platform/state-machine/transitions';

export const APPLICATION_TRANSITIONS = new Transitions<ApplicationStatus>('Application', {
  PENDING: ['APPROVED', 'DECLINED', 'WAITLISTED', 'WITHDRAWN'],
  WAITLISTED: ['APPROVED', 'DECLINED', 'WITHDRAWN'],
  APPROVED: [],
  DECLINED: [],
  WITHDRAWN: [],
});

@Injectable()
export class ApplicationStateMachine {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async lock(tx: Tx, applicationId: string): Promise<Application> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Application" WHERE id = ${applicationId}::uuid FOR UPDATE`;
    if (!rows.length) throw ApiError.notFound('Application not found.');
    return tx.application.findUniqueOrThrow({ where: { id: applicationId } });
  }

  async transition(tx: Tx, applicationId: string, to: ApplicationStatus, review: { reviewerId?: string; note?: string } = {}): Promise<Application> {
    const app = await this.lock(tx, applicationId);
    APPLICATION_TRANSITIONS.assert(app.status as ApplicationStatus, to);
    const reviewed = to !== 'WITHDRAWN';
    const updated = await tx.application.update({
      where: { id: applicationId },
      data: { status: to, ...(reviewed ? { reviewerId: review.reviewerId ?? null, reviewNote: review.note ?? null, reviewedAt: new Date() } : {}) },
    });
    await this.audit.record(tx, { action: `APPLICATION_${to}`, entityType: 'Application', entityId: applicationId, before: { status: app.status }, after: { status: to, note: review.note } });
    await this.outbox.write(tx, {
      eventType: `application.${to.toLowerCase()}`,
      aggregateType: 'Application',
      aggregateId: applicationId,
      payload: { applicationId, userId: app.userId, cohortId: app.cohortId, from: app.status, to },
    });
    return updated;
  }
}
