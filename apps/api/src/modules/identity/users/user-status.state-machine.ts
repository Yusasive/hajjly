import { Injectable } from '@nestjs/common';
import type { UserStatus } from '@prisma/client';
import { AuditService } from '../../../platform/audit/audit.service';
import { OutboxService } from '../../../platform/outbox/outbox.service';
import type { Tx } from '../../../platform/prisma/prisma.service';
import { Transitions } from '../../../platform/state-machine/transitions';

const transitions = new Transitions<UserStatus>('User', {
  ACTIVE: ['SUSPENDED'],
  SUSPENDED: ['ACTIVE'],
});

@Injectable()
export class UserStatusStateMachine {
  constructor(
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async transition(tx: Tx, userId: string, to: UserStatus, reason?: string): Promise<void> {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    transitions.assert(user.status, to);
    await tx.user.update({ where: { id: userId }, data: { status: to } });
    await this.audit.record(tx, { action: to === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_REACTIVATED', entityType: 'User', entityId: userId, before: { status: user.status }, after: { status: to, reason } });
    await this.outbox.write(tx, { eventType: `user.${to.toLowerCase()}`, aggregateType: 'User', aggregateId: userId, payload: { userId } });
  }
}
