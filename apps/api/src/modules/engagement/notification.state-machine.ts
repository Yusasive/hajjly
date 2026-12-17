import { Injectable } from '@nestjs/common';
import type { Notification, Prisma } from '@prisma/client';
import type { Tx } from '../../platform/prisma/prisma.service';
import { Transitions } from '../../platform/state-machine/transitions';

export type NotificationStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED';

/** TRD 11.1. In-app notices are created SENT. A delivery report can still turn SENT into FAILED. */
export const NOTIFICATION_TRANSITIONS = new Transitions<NotificationStatus>('Notification', {
  QUEUED: ['SENT', 'FAILED'],
  SENT: ['DELIVERED', 'FAILED'],
  DELIVERED: [],
  FAILED: [],
});

/** The only place a notification's status changes. Not audited: messages are not money or documents. */
@Injectable()
export class NotificationStateMachine {
  async transition(tx: Tx, id: string, to: NotificationStatus, data: Omit<Prisma.NotificationUpdateInput, 'status'> = {}): Promise<Notification | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Notification" WHERE id = ${id}::uuid FOR UPDATE`;
    if (!rows.length) return null;
    const n = await tx.notification.findUniqueOrThrow({ where: { id } });
    if (n.status === to || !NOTIFICATION_TRANSITIONS.can(n.status as NotificationStatus, to)) return null; // late or repeated reports are ignored
    return tx.notification.update({ where: { id }, data: { ...data, status: to } });
  }
}
