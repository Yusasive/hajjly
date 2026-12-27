import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type SiteNotice } from '@prisma/client';
import { PAUSE_GRACE_DAYS, type NoticeKind, type SiteNoticeView, type SiteStatusView, type StaffSiteNoticeView } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { addDays, endOfLagosDay, lagosDate } from './dates';

const DAY_MS = 86_400_000;
const active = { kind: 'PAYMENT_PAUSE', endedAt: null } satisfies Prisma.SiteNoticeWhereInput;
const toView = (n: SiteNotice): SiteNoticeView => ({ id: n.id, kind: n.kind as NoticeKind, text: n.text, startedAt: n.startedAt.toISOString(), endedAt: n.endedAt?.toISOString() ?? null });

/**
 * Messages for every traveller, and pauses of all payments. While payments are paused nobody
 * can pay and nobody can lose a seat; when they start again, every date that fell in the pause
 * moves by as long as it lasted, and is never less than two days away.
 */
@Injectable()
export class PausesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async paused(db: Tx | PrismaService = this.prisma): Promise<boolean> {
    return (await db.siteNotice.count({ where: active })) > 0;
  }

  async assertPayable(): Promise<void> {
    if (await this.paused()) throw new ApiError('PAYMENTS_PAUSED', 'Payments are paused for now. Nobody can lose a seat while they are.', HttpStatus.CONFLICT);
  }

  // ------------------------------------------------------------ Traveller

  async status(userId: string): Promise<SiteStatusView> {
    const rows = await this.prisma.siteNotice.findMany({ where: { endedAt: null }, include: { alerts: { where: { userId } } }, orderBy: { startedAt: 'desc' }, take: 10 });
    const pause = rows.find((r) => r.kind === 'PAYMENT_PAUSE');
    return { notices: rows.filter((r) => r !== pause).map(toView), pause: pause ? { ...toView(pause), willTellMe: pause.alerts.length > 0 } : null };
  }

  /** "Email me when I can pay." */
  async tellMe(userId: string): Promise<SiteStatusView> {
    const pause = await this.prisma.siteNotice.findFirst({ where: active });
    if (pause) await this.prisma.pauseAlert.createMany({ data: [{ noticeId: pause.id, userId }], skipDuplicates: true });
    return this.status(userId);
  }

  // ------------------------------------------------------------ Admin

  async list(): Promise<StaffSiteNoticeView[]> {
    const rows = await this.prisma.siteNotice.findMany({ include: { _count: { select: { alerts: true } } }, orderBy: [{ endedAt: { sort: 'desc', nulls: 'first' } }, { startedAt: 'desc' }], take: 50 });
    const people = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, firstName: true, lastName: true } });
    const name = (id: string) => {
      const p = people.find((x) => x.id === id);
      return [p?.firstName, p?.lastName].filter(Boolean).join(' ') || 'Admin';
    };
    return rows.map((r) => ({ ...toView(r), waiting: r._count.alerts, createdBy: name(r.createdById) }));
  }

  async start(adminId: string, input: { kind: NoticeKind; text: string }, now = new Date()): Promise<StaffSiteNoticeView[]> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const n = await tx.siteNotice.create({ data: { ...input, startedAt: now, createdById: adminId } });
        await this.audit.record(tx, { action: input.kind === 'PAYMENT_PAUSE' ? 'PAYMENTS_PAUSED' : 'NOTICE_SHOWN', entityType: 'SiteNotice', entityId: n.id, after: { text: n.text } });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ApiError('CONFLICT', 'Payments are already paused.', HttpStatus.CONFLICT);
      throw err;
    }
    return this.list();
  }

  async end(adminId: string, id: string, now = new Date()): Promise<StaffSiteNoticeView[]> {
    await this.prisma.$transaction(
      async (tx) => {
        const n = await tx.siteNotice.findUnique({ where: { id } });
        if (!n) throw ApiError.notFound('Notice not found.');
        const { count } = await tx.siteNotice.updateMany({ where: { id, endedAt: null }, data: { endedAt: now, endedById: adminId } });
        if (!count) return; // ended already: dates must not move twice
        const moved = n.kind === 'PAYMENT_PAUSE' ? await this.moveDates(tx, n.startedAt, now) : 0;
        await this.audit.record(tx, { action: n.kind === 'PAYMENT_PAUSE' ? 'PAYMENTS_RESUMED' : 'NOTICE_ENDED', entityType: 'SiteNotice', entityId: id, after: { datesMoved: moved } });
        if (n.kind === 'PAYMENT_PAUSE') await this.outbox.write(tx, { eventType: 'payments.resumed', aggregateType: 'SiteNotice', aggregateId: id, payload: { noticeId: id } });
      },
      { timeout: 60_000 },
    );
    return this.list();
  }

  /** Whole days, so a payment is still due at the end of a day. */
  private async moveDates(tx: Tx, from: Date, now: Date): Promise<number> {
    const days = Math.ceil((now.getTime() - from.getTime()) / DAY_MS);
    const soonest = endOfLagosDay(addDays(lagosDate(now), PAUSE_GRACE_DAYS));
    const later = (d: Date) => new Date(Math.max(d.getTime() + days * DAY_MS, soonest.getTime()));

    const holds = await tx.booking.findMany({ where: { status: 'HELD', holdExpiresAt: { lt: soonest } }, select: { id: true, holdExpiresAt: true } });
    for (const h of holds) await tx.booking.update({ where: { id: h.id }, data: { holdExpiresAt: later(h.holdExpiresAt!) } });

    const parts = await tx.instalment.findMany({ where: { paidAt: null, dueAt: { lt: soonest }, booking: { status: { in: ['HELD', 'PAID'] } } }, select: { id: true, dueAt: true, bookingId: true } });
    for (const p of parts) {
      const dueAt = later(p.dueAt);
      await tx.instalment.update({ where: { id: p.id }, data: { dueAt, remindedDays: 99 } });
      await this.audit.record(tx, { action: 'PAYMENT_DATE_MOVED', entityType: 'Booking', entityId: p.bookingId, before: { dueAt: p.dueAt }, after: { dueAt, because: 'PAYMENTS_PAUSED' } });
    }
    return parts.length;
  }
}
