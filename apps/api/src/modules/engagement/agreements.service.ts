import { HttpStatus, Injectable } from '@nestjs/common';
import { describeRefundSchedule, toMoney, type AgreementsView, type RefundRule } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { lagosDate } from '../booking';

/** Everything a traveller said yes to, in the words they saw, and what they can still change. */
@Injectable()
export class AgreementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async forTraveller(userId: string, now = new Date()): Promise<AgreementsView> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        consents: { orderBy: { createdAt: 'desc' } },
        bookings: {
          where: { termsAcceptedAt: { not: null }, transferredToId: null },
          include: { cohort: true, instalments: { orderBy: { sequence: 'asc' } }, needs: { select: { id: true } }, feedback: { select: { mayShare: true } } },
          orderBy: { termsAcceptedAt: 'desc' },
          take: 20,
        },
      },
    });
    const plans = await this.prisma.auditLog.findMany({ where: { entityType: 'Booking', action: 'PLAN_CHOSEN', entityId: { in: user.bookings.map((b) => b.id) } }, select: { entityId: true, createdAt: true }, orderBy: { id: 'desc' } });
    const latest = (type: string) => user.consents.find((c) => c.type === type);
    const privacy = latest('PRIVACY_NOTICE');
    return {
      trips: user.bookings.map((b) => ({
        bookingId: b.id,
        reference: b.reference,
        title: b.cohort.title,
        termsVersion: b.termsVersion,
        acceptedAt: b.termsAcceptedAt!.toISOString(),
        terms: b.termsMarkdownSnapshot ?? '',
        refundTerms: describeRefundSchedule(b.refundScheduleSnapshot as unknown as RefundRule[]),
        plan: b.instalments.map((i) => ({ amount: toMoney(i.amountMinor, b.currency), dueDate: lagosDate(i.dueAt) })),
        planChosenAt: plans.find((p) => p.entityId === b.id)?.createdAt.toISOString() ?? null,
        sharesNeeds: b.needs ? true : b.status === 'PAID' ? false : null,
        sharesNumber: b.status === 'PAID' ? !!b.groupChoice : null,
        reviewShared: b.feedback?.mayShare ?? null,
      })),
      privacy: privacy?.granted ? { version: privacy.version, acceptedAt: privacy.createdAt.toISOString() } : null,
      newTripsByEmail: !!latest('MARKETING')?.granted,
      closingAskedAt: user.closeRequestedAt?.toISOString() ?? null,
      hasSeat: await this.hasSeat(userId, now),
    };
  }

  /** A person closes the account: some records, like receipts, have to be kept by law. */
  async askToClose(userId: string, now = new Date()): Promise<AgreementsView> {
    if (await this.hasSeat(userId, now)) throw new ApiError('CONFLICT', 'You can’t close your account while you have a seat. Give up the seat first, or wait until you’re home.', HttpStatus.CONFLICT);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({ where: { id: userId, closeRequestedAt: null }, data: { closeRequestedAt: now } });
      if (!count) return;
      await this.audit.record(tx, { action: 'ACCOUNT_CLOSE_ASKED', entityType: 'User', entityId: userId });
      // Staff work from the inbox, so the request is a conversation they can answer and close.
      const thread = await tx.supportThread.create({ data: { userId, subject: 'Close my account', messages: { create: { senderId: userId, body: 'Please close my account and delete my data. (Sent from Profile > Agreed.)' } } } });
      await this.outbox.write(tx, { eventType: 'account.close_asked', aggregateType: 'User', aggregateId: userId, payload: { userId, threadId: thread.id } });
    });
    return this.forTraveller(userId, now);
  }

  async keepOpen(userId: string): Promise<AgreementsView> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({ where: { id: userId, closeRequestedAt: { not: null } }, data: { closeRequestedAt: null } });
      if (!count) return;
      await this.audit.record(tx, { action: 'ACCOUNT_CLOSE_UNDONE', entityType: 'User', entityId: userId });
      const thread = await tx.supportThread.findFirst({ where: { userId, subject: 'Close my account' }, orderBy: { createdAt: 'desc' } });
      if (thread) await tx.message.create({ data: { threadId: thread.id, senderId: userId, body: 'I’ve changed my mind. Please keep my account open.' } });
    });
    return this.forTraveller(userId);
  }

  /** Any booking still running, their own or one they look after. */
  private async hasSeat(userId: string, now: Date): Promise<boolean> {
    const today = new Date(`${lagosDate(now)}T00:00:00Z`);
    return (
      (await this.prisma.booking.count({
        where: {
          AND: [
            { OR: [{ userId }, { managerId: userId }] },
            { OR: [{ status: { in: ['PENDING_APPROVAL', 'HELD', 'PAID'] }, cohort: { returnDate: { gte: today } } }, { status: 'TRANSFERRED', transferredToId: null }] },
          ],
        },
      })) > 0
    );
  }
}
