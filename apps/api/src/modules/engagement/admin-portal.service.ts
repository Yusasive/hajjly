import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AdminAuditPage,
  AdminDisputeView,
  AdminHomeView,
  AdminMailFailuresView,
  AdminNeedsItem,
  AdminOperatorRecordView,
  AdminPaymentRow,
  AdminPayoutsView,
  AdminPrivacyView,
  AdminReportsView,
  AdminRiskView,
  AdminWaitingListCohort,
  AnswerGuideView,
  ApprovalKind,
  AuditCategory,
  BreakGlassScope,
  CohortTypeConfig,
  PlatformRulesConfig,
  PublishedTermsDoc,
  SiteContentConfig,
  TwoPersonApprovalView,
} from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { DEFAULT_PLATFORM_RULES, PlatformRulesService } from '../../platform/rules/platform-rules.service';
import { StaffUsersService, type AuthUser } from '../identity';
import { AdminGovernanceStateMachine } from './admin-governance.state-machine';

const DAY_MS = 86_400_000;
const SETTLEMENT_DAYS = 2;

const DEFAULT_SITE_CONTENT: SiteContentConfig = {
  faqs: [
    { id: 'who-money', question: 'Who holds my money while I pay by instalments?', answer: 'Every payment goes through Paystack directly into a verified settlement flow with a receipt for every transfer.' },
    { id: 'refunds', question: 'What happens if I cancel or my visa is refused?', answer: 'Refunds follow the transparent schedule locked on your booking at the time you reserve.' },
    { id: 'operators', question: 'How are Umrah operators checked?', answer: 'Every operator must hold an active NAHCON/IATA licence and pass bank verification before taking bookings.' },
    { id: 'privacy', question: 'How long do you keep my passport scan?', answer: 'Travel documents are encrypted at rest and automatically deleted 90 days after your departure returns.' },
  ],
  guideSteps: [
    { id: 'ihram', title: 'Entering Ihram & Miqat', body: 'Make your intention before crossing the Miqat and recite the Talbiyah.' },
    { id: 'tawaf', title: 'Tawaf around the Kaaba', body: 'Complete seven counter-clockwise circuits starting and ending at the Black Stone.' },
    { id: 'sai', title: 'Sa’i between Safa and Marwah', body: 'Walk seven laps between Safa and Marwah, finishing with Halq or Taqsir.' },
  ],
};

const DEFAULT_COHORT_TYPES: CohortTypeConfig = {
  types: [
    { key: 'OPEN', name: 'Open departure', applicationRequired: false, summary: 'Anyone can reserve a seat immediately and choose an instalment plan.' },
    { key: 'COMMUNITY', name: 'Community departure', applicationRequired: true, summary: 'Profession- or interest-led group with a short application reviewed within 5 days.' },
    { key: 'FAMILY', name: 'Family & elders', applicationRequired: false, summary: 'Closer hotels, mobility support, and family seat management under one account.' },
  ],
};

const DEFAULT_TERMS: PublishedTermsDoc[] = [
  { id: 'traveller-terms', title: 'Traveller terms & refund rules', version: 'v3', updated: '2026-10-01', body: 'Standard Hajjly traveller booking, instalment, and cancellation terms.' },
  { id: 'operator-agreement', title: 'Operator partnership agreement', version: 'v2', updated: '2026-09-15', body: 'Licensed operator service standards, visa fulfilment SLAs, and settlement schedule.' },
  { id: 'privacy-notice', title: 'NDPA privacy notice', version: 'v2', updated: '2026-10-12', body: 'Data minimisation, encrypted document storage, and 90-day post-trip deletion policy.' },
];

const DEFAULT_RULES: PlatformRulesConfig = DEFAULT_PLATFORM_RULES;

const fullName = (u: { firstName: string | null; lastName: string | null; email?: string | null } | null | undefined) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.email || 'Hajjly user';

function auditCategoryOf(action: string): AuditCategory {
  if (action.includes('DOCUMENT_VIEWED') || action.includes('NEEDS_VIEWED') || action.includes('BREAK_GLASS') || action.includes('MANIFEST')) return 'PRIVATE';
  if (action.includes('PAYMENT') || action.includes('REFUND') || action.includes('DISPUTE') || action.includes('PAYOUT') || action.includes('TWO_PERSON')) return 'MONEY';
  if (action.includes('SIGNED_IN') || action.includes('SESSION') || action.includes('MFA') || action.includes('TWO_STEP')) return 'SIGN_INS';
  if (action.includes('RULE') || action.includes('TEMPLATE') || action.includes('NOTICE') || action.includes('AGREEMENT')) return 'SETTINGS';
  return 'TRIPS';
}

@Injectable()
export class AdminPortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gov: AdminGovernanceStateMachine,
    private readonly staffUsers: StaffUsersService,
    private readonly platformRules: PlatformRulesService,
  ) {}

  // ------------------------------------------------------------ Home (Artboard 1)

  async home(now = new Date()): Promise<AdminHomeView> {
    const yesterday = new Date(now.getTime() - DAY_MS);
    const cutoff = new Date(now.getTime() - SETTLEMENT_DAYS * DAY_MS);

    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const [cohorts, bookings, recentPayments, approvals, disputes, failedMail, worries, drafts, timeReqs, complaints, pendingBanks, recentApps, recentDocs, recentThreads] = await Promise.all([
      this.prisma.cohort.findMany({ where: { status: { in: ['OPEN', 'FULL', 'CONFIRMED', 'DEPARTED'] } }, orderBy: { paymentDeadline: 'asc' }, take: 200 }),
      this.prisma.booking.findMany({ where: { status: 'PAID' }, select: { cohortId: true, fullyPaidAt: true, packagePriceMinor: true }, take: 5000 }),
      this.prisma.payment.findMany({ where: { status: 'SUCCESS', paidAt: { gte: yesterday } }, select: { amountMinor: true }, take: 2000 }),
      this.prisma.twoPersonApproval.count({ where: { status: 'WAITING' } }),
      this.prisma.bankDispute.count({ where: { status: 'OPEN' } }),
      this.prisma.notification.count({ where: { channel: 'EMAIL', status: 'FAILED' } }),
      this.prisma.worryReport.count({ where: { status: 'OPEN' } }),
      this.prisma.cohort.count({ where: { status: 'DRAFT' } }),
      this.prisma.timeRequest.count({ where: { decidedAt: null } }),
      this.prisma.complaint.count({ where: { answeredAt: null } }),
      this.prisma.operator.count({ where: { NOT: { pendingBank: { equals: Prisma.DbNull } } } }),
      this.prisma.application.findMany({ where: { reviewedAt: { gte: weekAgo } }, select: { createdAt: true, reviewedAt: true }, take: 500 }),
      this.prisma.document.findMany({ where: { reviewedAt: { gte: weekAgo } }, select: { createdAt: true, reviewedAt: true }, take: 500 }),
      this.prisma.supportThread.findMany({ where: { updatedAt: { gte: weekAgo }, status: { in: ['PENDING_TRAVELLER', 'RESOLVED'] } }, select: { createdAt: true, updatedAt: true }, take: 500 }),
    ]);

    const seatsTaken = cohorts.reduce((a, c) => a + c.seatsTaken, 0);
    const totalCapacity = cohorts.reduce((a, c) => a + c.capacity, 0);
    const paidYesterdayMinor = recentPayments.reduce((a, p) => a + p.amountMinor, 0n);

    const fullByCohort = new Map<string, number>();
    let seatsPaidInFull = 0;
    let readyMinor = 0n;
    let readySeats = 0;
    for (const b of bookings) {
      if (b.fullyPaidAt) {
        seatsPaidInFull += 1;
        fullByCohort.set(b.cohortId, (fullByCohort.get(b.cohortId) ?? 0) + 1);
        if (b.fullyPaidAt >= cutoff) {
          readyMinor += b.packagePriceMinor;
          readySeats += 1;
        }
      }
    }

    const needsYou: AdminNeedsItem[] = [];
    if (approvals > 0) {
      needsYou.push({
        id: 'approvals',
        urgent: true,
        title: `${approvals} ${approvals === 1 ? 'thing needs' : 'things need'} a second person`,
        detail: 'Refunds, manual payments, batch dates or terms waiting on four-eyes approval.',
        badge: `${approvals} waiting`,
        actionLabel: 'Review',
        href: '/staff/approvals',
      });
    }
    if (disputes > 0) {
      needsYou.push({
        id: 'disputes',
        urgent: true,
        title: `${disputes} open bank ${disputes === 1 ? 'dispute' : 'disputes'}`,
        detail: 'Submit evidence to the bank before the deadline.',
        badge: 'Act now',
        actionLabel: 'Open',
        href: '/staff/disputes',
      });
    }
    if (worries > 0) {
      needsYou.push({
        id: 'worries',
        urgent: true,
        title: `${worries} private ${worries === 1 ? 'report' : 'reports'} from agents`,
        detail: 'Only super admins can read safeguarding or fraud worries.',
        badge: 'Private',
        actionLabel: 'Read',
        href: '/staff/cases',
      });
    }
    if (timeReqs > 0) {
      needsYou.push({
        id: 'time-reqs',
        urgent: false,
        title: `${timeReqs} extra-time ${timeReqs === 1 ? 'request' : 'requests'}`,
        detail: 'Agents have added their view; confirm the new payment date.',
        badge: 'Waiting',
        actionLabel: 'Decide',
        href: '/staff/decisions',
      });
    }
    if (drafts > 0) {
      needsYou.push({
        id: 'proposals',
        urgent: false,
        title: `Check ${drafts} draft ${drafts === 1 ? 'departure' : 'departures'}`,
        detail: 'Operator proposals waiting to be verified and opened to travellers.',
        badge: 'Draft',
        actionLabel: 'Check',
        href: '/staff/proposals',
      });
    }
    if (failedMail > 0) {
      needsYou.push({
        id: 'mail',
        urgent: false,
        title: `${failedMail} ${failedMail === 1 ? 'email' : 'emails'} didn’t arrive`,
        detail: 'Ask an agent to call or retry delivery so nobody misses a payment date.',
        badge: 'Bounced',
        actionLabel: 'Check',
        href: '/staff/mail',
      });
    }
    if (pendingBanks > 0) {
      needsYou.push({
        id: 'bank',
        urgent: true,
        title: 'Operator bank account change waiting',
        detail: 'Payouts stay paused until two super admins verify by phone.',
        badge: 'Paused',
        actionLabel: 'Verify',
        href: '/staff/operators',
      });
    }

    const tripsToWatch = cohorts
      .map((c) => ({
        id: c.id,
        title: c.title,
        fullyPaid: fullByCohort.get(c.id) ?? 0,
        minimumSize: c.minimumSize,
        paymentDeadline: c.paymentDeadline.toISOString(),
      }))
      .filter((c) => c.fullyPaid < c.minimumSize)
      .slice(0, 4);

    return {
      kpis: {
        seatsTaken,
        totalCapacity,
        activeTrips: cohorts.length,
        paidYesterdayMinor: paidYesterdayMinor.toString(),
        paidYesterdayCount: recentPayments.length,
        readyForOperatorsMinor: readyMinor.toString(),
        readyForOperatorsSeats: readySeats,
        seatsPaidInFull,
      },
      needsYou,
      tripsToWatch,
      teamThisWeek: {
        appsOnTime: [recentApps.filter((a) => a.reviewedAt && a.reviewedAt.getTime() - a.createdAt.getTime() <= 5 * DAY_MS).length, recentApps.length],
        papersOnTime: [recentDocs.filter((d) => d.reviewedAt && d.reviewedAt.getTime() - d.createdAt.getTime() <= 2 * DAY_MS).length, recentDocs.length],
        messagesSameDay: [recentThreads.filter((t) => t.updatedAt.getTime() - t.createdAt.getTime() <= DAY_MS).length, recentThreads.length],
        openComplaints: complaints,
      },
    };
  }

  // ------------------------------------------------------------ Two-Person Approvals (Artboard 44)

  async listApprovals(user: AuthUser): Promise<TwoPersonApprovalView[]> {
    const rows = await this.prisma.twoPersonApproval.findMany({ orderBy: [{ status: 'desc' }, { createdAt: 'desc' }], take: 60 });
    const ids = [...new Set(rows.flatMap((r) => [r.requestedById, r.approvedById]).filter((x): x is string => !!x))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const byId = new Map(users.map((u) => [u.id, fullName(u)]));

    return rows.map((r) => ({
      id: r.id,
      kind: r.kind as ApprovalKind,
      entityType: r.entityType,
      entityId: r.entityId,
      title: r.title,
      summary: r.summary,
      payload: (r.payload ?? {}) as Record<string, unknown>,
      requestedById: r.requestedById,
      requestedByName: byId.get(r.requestedById) ?? 'Super admin',
      approvedByName: r.approvedById ? (byId.get(r.approvedById) ?? 'Super admin') : null,
      status: r.status as 'WAITING' | 'APPROVED' | 'RETURNED',
      note: r.note,
      canApprove: r.status === 'WAITING' && r.requestedById !== user.id,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createApproval(
    user: AuthUser,
    input: { kind: ApprovalKind; entityType: string; entityId: string; title: string; summary: string; payload: Record<string, unknown> },
  ): Promise<TwoPersonApprovalView> {
    const id = await this.prisma.$transaction(async (tx) => {
      const row = await tx.twoPersonApproval.create({
        data: {
          kind: input.kind,
          entityType: input.entityType,
          entityId: input.entityId,
          title: input.title,
          summary: input.summary,
          payload: input.payload as Prisma.InputJsonValue,
          requestedById: user.id,
        },
      });
      await this.audit.record(tx, { action: 'TWO_PERSON_REQUESTED', entityType: 'TwoPersonApproval', entityId: row.id, after: { kind: input.kind, title: input.title } });
      return row.id;
    });
    const list = await this.listApprovals(user);
    return list.find((a) => a.id === id)!;
  }

  async decideApproval(user: AuthUser, id: string, decision: 'APPROVE' | 'RETURN', note?: string): Promise<TwoPersonApprovalView> {
    await this.prisma.$transaction(async (tx) => {
      const approved = await this.gov.decideApproval(tx, id, user.id, decision, note);
      if (decision === 'APPROVE') {
        if (approved.kind === 'BANK_CHANGE') {
          const op = await tx.operator.findUnique({ where: { id: approved.entityId } });
          const pending = op?.pendingBank as { bankName?: string; bankAccountLast4?: string; paystackSubaccount?: string } | null;
          if (op && pending) {
            await tx.operator.update({
              where: { id: op.id },
              data: {
                ...(pending.bankName ? { bankName: pending.bankName } : {}),
                ...(pending.bankAccountLast4 ? { bankAccountLast4: pending.bankAccountLast4 } : {}),
                ...(pending.paystackSubaccount ? { paystackSubaccount: pending.paystackSubaccount } : {}),
                pendingBank: Prisma.DbNull,
              },
            });
            await this.audit.record(tx, { action: 'OPERATOR_BANK_APPLIED', entityType: 'Operator', entityId: op.id, after: { approvalId: id } });
          }
        } else if (approved.kind === 'TERMS') {
          const existing = await tx.platformRule.findUnique({ where: { key: 'published_terms' } });
          const docs: PublishedTermsDoc[] = Array.isArray(existing?.value) ? (existing.value as unknown as PublishedTermsDoc[]) : [...DEFAULT_TERMS];
          const idx = docs.findIndex((d) => d.id === approved.entityId);
          const nextVersion = typeof approved.payload.version === 'string' ? approved.payload.version : `v${Date.now().toString().slice(-4)}`;
          const nextBody = typeof approved.payload.body === 'string' && approved.payload.body.trim() ? approved.payload.body.trim() : undefined;
          const today = new Date().toISOString().slice(0, 10);
          if (idx >= 0) {
            docs[idx] = { ...docs[idx]!, version: nextVersion, updated: today, ...(nextBody ? { body: nextBody } : {}) };
          } else {
            docs.push({ id: approved.entityId, title: String(approved.payload.title ?? approved.entityId), version: nextVersion, updated: today, body: nextBody ?? '' });
          }
          await tx.platformRule.upsert({
            where: { key: 'published_terms' },
            create: { key: 'published_terms', value: docs as unknown as Prisma.InputJsonValue, updatedById: user.id },
            update: { value: docs as unknown as Prisma.InputJsonValue, updatedById: user.id },
          });
          await this.audit.record(tx, { action: 'TERMS_PUBLISHED', entityType: 'PlatformRule', entityId: approved.entityId, after: { version: nextVersion, approvalId: id } });
        } else if (approved.kind === 'BATCH_DATE' && typeof approved.payload.departureDate === 'string') {
          await tx.cohort.updateMany({
            where: { id: approved.entityId },
            data: {
              departureDate: new Date(approved.payload.departureDate),
              ...(typeof approved.payload.returnDate === 'string' ? { returnDate: new Date(approved.payload.returnDate) } : {}),
            },
          });
          await this.audit.record(tx, { action: 'COHORT_DATES_APPLIED', entityType: 'Cohort', entityId: approved.entityId, after: { approvalId: id } });
        }
      }
    });
    const list = await this.listApprovals(user);
    return list.find((a) => a.id === id)!;
  }

  // ------------------------------------------------------------ Money: Payments, Payouts, Disputes, Reports, Risk

  async payments(): Promise<AdminPaymentRow[]> {
    const rows = await this.prisma.payment.findMany({
      include: { booking: { include: { user: true, cohort: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((p) => ({
      id: p.id,
      bookingId: p.bookingId,
      reference: p.booking.reference,
      travellerName: fullName(p.booking.user),
      cohortTitle: p.booking.cohort.title,
      createdAt: (p.paidAt ?? p.createdAt).toISOString(),
      method: p.method,
      amountMinor: p.amountMinor.toString(),
      currency: p.currency,
      status: p.status,
      receiptNumber: p.receiptNumber,
    }));
  }

  async payouts(now = new Date()): Promise<AdminPayoutsView> {
    const cutoff = new Date(now.getTime() - SETTLEMENT_DAYS * DAY_MS);
    const [operators, bookings] = await Promise.all([
      this.prisma.operator.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.booking.findMany({ where: { status: 'PAID' }, include: { cohort: { include: { package: true } }, payments: { where: { status: 'SUCCESS' }, select: { amountMinor: true } } } }),
    ]);

    let heldMinor = 0n;
    let heldSeats = 0;
    const stats = new Map<string, { seats: number; sent: bigint; onWay: bigint }>();

    for (const b of bookings) {
      const opId = b.cohort.package.operatorId;
      const cur = stats.get(opId) ?? { seats: 0, sent: 0n, onWay: 0n };
      if (b.fullyPaidAt) {
        cur.seats += 1;
        if (b.fullyPaidAt >= cutoff) cur.onWay += b.packagePriceMinor;
        else cur.sent += b.packagePriceMinor;
      } else {
        heldSeats += 1;
        heldMinor += b.carriedMinor + b.payments.reduce((a, p) => a + p.amountMinor, 0n);
      }
      stats.set(opId, cur);
    }

    return {
      heldByPartnerMinor: heldMinor.toString(),
      heldSeats,
      currency: 'NGN',
      operators: operators.map((o) => {
        const s = stats.get(o.id) ?? { seats: 0, sent: 0n, onWay: 0n };
        const hasPendingBank = !!o.pendingBank;
        return {
          operatorId: o.id,
          operatorName: o.name,
          seatsFullyPaid: s.seats,
          sentMinor: s.sent.toString(),
          onItsWayMinor: s.onWay.toString(),
          currency: 'NGN',
          payoutsPaused: !!o.payoutsPausedAt,
          payoutsPauseReason: o.payoutsPauseReason,
          hasPendingBank,
          accountStatus: o.payoutsPausedAt ? 'PAUSED' : hasPendingBank ? 'CHECKING' : 'CHECKED',
        };
      }),
    };
  }

  async pauseOperatorPayouts(user: AuthUser, operatorId: string, paused: boolean, reason?: string): Promise<AdminPayoutsView> {
    const op = await this.prisma.operator.findUnique({ where: { id: operatorId } });
    if (!op) throw ApiError.notFound('Operator not found.');
    await this.prisma.$transaction(async (tx) => {
      await tx.operator.update({
        where: { id: operatorId },
        data: { payoutsPausedAt: paused ? new Date() : null, payoutsPauseReason: paused ? (reason || 'Paused by super admin') : null },
      });
      await this.audit.record(tx, {
        action: paused ? 'OPERATOR_PAYOUTS_PAUSED' : 'OPERATOR_PAYOUTS_RESUMED',
        entityType: 'Operator',
        entityId: operatorId,
        after: { paused, reason: reason ?? null, by: user.id },
      });
    });
    return this.payouts();
  }

  async disputes(): Promise<AdminDisputeView[]> {
    const rows = await this.prisma.bankDispute.findMany({ orderBy: [{ status: 'asc' }, { dueAt: 'asc' }], take: 50 });
    return rows.map((d) => ({
      id: d.id,
      bookingId: d.bookingId,
      traveller: d.traveller,
      amountMinor: d.amountMinor.toString(),
      currency: d.currency,
      dueAt: d.dueAt.toISOString(),
      status: d.status as AdminDisputeView['status'],
      evidence: Array.isArray(d.evidence) ? (d.evidence as string[]) : [],
      note: d.note,
      createdAt: d.createdAt.toISOString(),
    }));
  }

  async respondDispute(user: AuthUser, id: string, action: 'SUBMIT' | 'ACCEPT', evidence: string[], note: string): Promise<AdminDisputeView[]> {
    await this.prisma.$transaction((tx) => this.gov.respondDispute(tx, id, user.id, action, evidence, note));
    return this.disputes();
  }

  async reports(): Promise<AdminReportsView> {
    const [cohorts, bookings, payments, apps] = await Promise.all([
      this.prisma.cohort.findMany({ where: { status: { in: ['OPEN', 'FULL', 'CONFIRMED', 'DEPARTED', 'COMPLETED'] } }, orderBy: { departureDate: 'asc' }, take: 200 }),
      this.prisma.booking.findMany({ where: { status: 'PAID' }, include: { instalments: { select: { dueAt: true, paidAt: true } } }, take: 5000 }),
      this.prisma.payment.findMany({ where: { status: 'SUCCESS' }, select: { amountMinor: true, hajjlyFeeMinor: true, paidAt: true, createdAt: true }, take: 5000 }),
      this.prisma.application.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    const feesMinor = payments.reduce((a, p) => a + (p.hajjlyFeeMinor ?? 0n), 0n);
    const decidedApps = apps.filter((a) => a.status !== 'PENDING').reduce((sum, a) => sum + a._count._all, 0);
    const acceptedApps = apps.find((a) => a.status === 'APPROVED')?._count._all ?? 0;

    const paidInstalments = bookings.flatMap((b) => b.instalments).filter((i) => i.paidAt);
    const onTimeInstalments = paidInstalments.filter((i) => i.paidAt! <= i.dueAt).length;
    const instalmentsOnTimePct = paidInstalments.length > 0 ? Math.round((onTimeInstalments / paidInstalments.length) * 100) : 100;

    const cohortFill = cohorts.map((c) => {
      const cBookings = bookings.filter((b) => b.cohortId === c.id);
      const fullyPaid = cBookings.filter((b) => !!b.fullyPaidAt).length;
      return { id: c.id, title: c.title, fullyPaid, paying: cBookings.length - fullyPaid, capacity: c.capacity };
    });

    const byMonth = new Map<string, bigint>();
    for (const p of payments) {
      const ym = (p.paidAt ?? p.createdAt).toISOString().slice(0, 7);
      byMonth.set(ym, (byMonth.get(ym) ?? 0n) + p.amountMinor);
    }
    const monthlyInflow = [...byMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([month, amt]) => ({ month, amountMinor: amt.toString() }));

    const onePay = bookings.filter((b) => b.instalments.length <= 1).length;
    const twoToFour = bookings.filter((b) => b.instalments.length >= 2 && b.instalments.length <= 4).length;
    const fivePlus = bookings.filter((b) => b.instalments.length >= 5).length;

    return {
      serviceFeesEarnedMinor: feesMinor.toString(),
      currency: 'NGN',
      instalmentsOnTimePct,
      applicationsAccepted: [acceptedApps, Math.max(acceptedApps, decidedApps)],
      cohortFill,
      monthlyInflow,
      planBreakdown: [
        { label: 'Paid in full at once', seats: onePay },
        { label: '2–4 instalments', seats: twoToFour },
        { label: '5+ instalments', seats: fivePlus },
      ],
    };
  }

  async risk(now = new Date()): Promise<AdminRiskView> {
    const horizon = new Date(now.getTime() + 28 * DAY_MS);
    const instalments = await this.prisma.instalment.findMany({
      where: { paidAt: null, dueAt: { lte: horizon }, booking: { status: 'PAID' } },
      include: { booking: { include: { user: true, cohort: true } } },
      orderBy: { dueAt: 'asc' },
      take: 40,
    });

    const atRisk = instalments.slice(0, 12).map((i) => {
      const overdue = i.dueAt < now;
      return {
        bookingId: i.bookingId,
        travellerName: fullName(i.booking.user),
        cohortTitle: i.booking.cohort.title,
        dueDate: i.dueAt.toISOString(),
        amountMinor: i.amountMinor.toString(),
        currency: i.booking.currency,
        severity: (overdue ? 'ACT_NOW' : 'WATCH') as 'ACT_NOW' | 'WATCH',
        reason: overdue ? 'Instalment past due date' : 'Instalment due within 4 weeks',
      };
    });

    const buckets = [0n, 0n, 0n, 0n];
    for (const i of instalments) {
      const diff = Math.max(0, Math.floor((i.dueAt.getTime() - now.getTime()) / (7 * DAY_MS)));
      const idx = Math.min(3, diff);
      buckets[idx] = buckets[idx]! + i.amountMinor;
    }

    return {
      atRisk,
      weeklyDue: buckets.map((amt, idx) => ({ week: idx === 0 ? 'This week' : `Week ${idx + 1}`, amountMinor: amt.toString() })),
    };
  }

  // ------------------------------------------------------------ People, Waiting Lists, Break-Glass, Privacy

  async waitingLists(): Promise<AdminWaitingListCohort[]> {
    const rows = await this.prisma.booking.findMany({
      where: { status: 'PENDING_APPROVAL', waitingSince: { not: null } },
      include: { user: true, cohort: true },
      orderBy: { waitingSince: 'asc' },
    });
    const map = new Map<string, AdminWaitingListCohort>();
    for (const r of rows) {
      const entry = map.get(r.cohortId) ?? {
        cohortId: r.cohortId,
        cohortTitle: r.cohort.title,
        seatsLeft: Math.max(0, r.cohort.capacity - r.cohort.seatsTaken),
        waiting: [],
      };
      entry.waiting.push({
        bookingId: r.id,
        position: entry.waiting.length + 1,
        travellerName: fullName(r.user),
        email: r.user.email,
        waitingSince: r.waitingSince!.toISOString(),
      });
      map.set(r.cohortId, entry);
    }
    return [...map.values()];
  }

  async operatorRecord(operatorId: string): Promise<AdminOperatorRecordView> {
    const op = await this.prisma.operator.findUnique({ where: { id: operatorId } });
    if (!op) throw ApiError.notFound('Operator not found.');
    const cohorts = await this.prisma.cohort.findMany({
      where: { package: { operatorId } },
      include: { bookings: { where: { status: 'PAID' }, include: { feedback: true, complaints: true } } },
      orderBy: { departureDate: 'desc' },
    });

    let travellersTaken = 0;
    let feedbackTotal = 0;
    let wouldGoAgain = 0;

    const trips = cohorts.map((c) => {
      const bs = c.bookings;
      travellersTaken += bs.length;
      const fbs = bs.map((b) => b.feedback).filter((f): f is NonNullable<typeof f> => !!f);
      feedbackTotal += fbs.length;
      wouldGoAgain += fbs.filter((f) => f.guide >= 4 && f.hotels >= 3).length;
      const avg = (arr: number[]) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : 0);
      return {
        cohortId: c.id,
        title: c.title,
        travellers: bs.length,
        guideAvg: avg(fbs.map((f) => f.guide)),
        hotelAvg: avg(fbs.map((f) => f.hotels)),
        travelAvg: avg(fbs.map((f) => f.transport)),
        complaints: bs.reduce((a, b) => a + b.complaints.length, 0),
        visasRefused: bs.filter((b) => b.currentStage === 'VISA_REFUSED').length,
      };
    });

    return {
      operatorId: op.id,
      operatorName: op.name,
      tripsRun: cohorts.length,
      travellersTaken,
      wouldGoAgain: [wouldGoAgain, feedbackTotal],
      trips,
    };
  }

  async breakGlass(user: AuthUser, bookingId: string, scope: BreakGlassScope, reason: string): Promise<{ grantId: string; expiresAt: string }> {
    const exists = await this.prisma.booking.count({ where: { id: bookingId } });
    if (!exists) throw ApiError.notFound('Booking not found.');
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const grant = await this.prisma.$transaction(async (tx) => {
      const g = await tx.breakGlassGrant.create({ data: { adminId: user.id, bookingId, scope, reason, expiresAt } });
      await this.audit.record(tx, {
        action: 'BREAK_GLASS_OPENED',
        entityType: 'Booking',
        entityId: bookingId,
        after: { scope, reason, expiresAt: expiresAt.toISOString(), adminId: user.id },
      });
      return g;
    });
    return { grantId: grant.id, expiresAt: expiresAt.toISOString() };
  }

  async privacy(): Promise<AdminPrivacyView> {
    const [closing, docViews] = await Promise.all([
      this.prisma.user.findMany({ where: { closeRequestedAt: { not: null } }, select: { id: true, firstName: true, lastName: true, email: true, closeRequestedAt: true }, take: 20 }),
      this.prisma.auditLog.findMany({ where: { action: 'DOCUMENT_VIEWED', createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);

    const byActor = new Map<string, number>();
    for (const d of docViews) if (d.actorId) byActor.set(d.actorId, (byActor.get(d.actorId) ?? 0) + 1);
    const anomalies = [...byActor.entries()]
      .filter(([, count]) => count >= 10)
      .map(([actorId, count]) => ({
        id: actorId,
        summary: `${count} documents opened in 24 hours`,
        detail: 'Unusual document access volume detected — review in Audit log.',
        at: new Date().toISOString(),
      }));

    return {
      closeRequests: closing.map((u) => ({ userId: u.id, name: fullName(u), email: u.email, requestedAt: u.closeRequestedAt!.toISOString() })),
      anomalies,
      retentionDays: 90,
    };
  }

  // ------------------------------------------------------------ Set-up: Rules, Mail Failures, Answers, Audit, Worries

  async rules(): Promise<PlatformRulesConfig> {
    const row = await this.prisma.platformRule.findUnique({ where: { key: 'platform_rules' } });
    return { ...DEFAULT_RULES, ...((row?.value ?? {}) as Partial<PlatformRulesConfig>) };
  }

  async updateRules(user: AuthUser, patch: Partial<PlatformRulesConfig>): Promise<PlatformRulesConfig> {
    const next = { ...(await this.rules()), ...patch };
    await this.prisma.$transaction(async (tx) => {
      await tx.platformRule.upsert({
        where: { key: 'platform_rules' },
        create: { key: 'platform_rules', value: next as unknown as Prisma.InputJsonValue, updatedById: user.id },
        update: { value: next as unknown as Prisma.InputJsonValue, updatedById: user.id },
      });
      await this.audit.record(tx, { action: 'PLATFORM_RULES_UPDATED', entityType: 'PlatformRule', entityId: 'platform_rules', after: patch });
    });
    this.platformRules.invalidate();
    return next;
  }

  async getContent(): Promise<SiteContentConfig> {
    const row = await this.prisma.platformRule.findUnique({ where: { key: 'site_content' } });
    return { ...DEFAULT_SITE_CONTENT, ...((row?.value ?? {}) as Partial<SiteContentConfig>) };
  }

  async updateContent(user: AuthUser, content: SiteContentConfig): Promise<SiteContentConfig> {
    await this.prisma.$transaction(async (tx) => {
      await tx.platformRule.upsert({
        where: { key: 'site_content' },
        create: { key: 'site_content', value: content as unknown as Prisma.InputJsonValue, updatedById: user.id },
        update: { value: content as unknown as Prisma.InputJsonValue, updatedById: user.id },
      });
      await this.audit.record(tx, { action: 'SITE_CONTENT_UPDATED', entityType: 'PlatformRule', entityId: 'site_content', after: { faqCount: content.faqs.length, guideCount: content.guideSteps.length } });
    });
    return content;
  }

  async getCohortTypes(): Promise<CohortTypeConfig> {
    const row = await this.prisma.platformRule.findUnique({ where: { key: 'cohort_types' } });
    return { ...DEFAULT_COHORT_TYPES, ...((row?.value ?? {}) as Partial<CohortTypeConfig>) };
  }

  async updateCohortTypes(user: AuthUser, config: CohortTypeConfig): Promise<CohortTypeConfig> {
    await this.prisma.$transaction(async (tx) => {
      await tx.platformRule.upsert({
        where: { key: 'cohort_types' },
        create: { key: 'cohort_types', value: config as unknown as Prisma.InputJsonValue, updatedById: user.id },
        update: { value: config as unknown as Prisma.InputJsonValue, updatedById: user.id },
      });
      await this.audit.record(tx, { action: 'COHORT_TYPES_UPDATED', entityType: 'PlatformRule', entityId: 'cohort_types', after: { count: config.types.length } });
    });
    return config;
  }

  async getTerms(): Promise<PublishedTermsDoc[]> {
    const row = await this.prisma.platformRule.findUnique({ where: { key: 'published_terms' } });
    return Array.isArray(row?.value) ? (row.value as unknown as PublishedTermsDoc[]) : DEFAULT_TERMS;
  }

  async mailFailures(): Promise<AdminMailFailuresView> {
    const weekAgo = new Date(Date.now() - 7 * DAY_MS);
    const [total, failedRows] = await Promise.all([
      this.prisma.notification.count({ where: { channel: 'EMAIL', createdAt: { gte: weekAgo } } }),
      this.prisma.notification.findMany({ where: { channel: 'EMAIL', status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    const userIds = [...new Set(failedRows.map((f) => f.userId))];
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const byId = new Map(users.map((u) => [u.id, fullName(u)]));

    return {
      sentThisWeek: total,
      arrived: Math.max(0, total - failedRows.length),
      failed: failedRows.length,
      items: failedRows.map((f) => ({
        id: f.id,
        recipient: byId.get(f.userId) ?? f.userId,
        subject: f.subject ?? f.templateKey,
        error: f.error ?? 'Delivery failed',
        createdAt: f.createdAt.toISOString(),
      })),
    };
  }

  async saveAnswer(user: AuthUser, input: { id?: string; category: string; question: string; answer: string }): Promise<AnswerGuideView> {
    const admin = await this.prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true, email: true } });
    const checkedBy = fullName(admin);
    const row = await this.prisma.$transaction(async (tx) => {
      const saved = input.id
        ? await tx.answerGuideEntry.update({ where: { id: input.id }, data: { category: input.category, question: input.question, answer: input.answer, checkedBy, checkedAt: new Date() } })
        : await tx.answerGuideEntry.create({ data: { category: input.category, question: input.question, answer: input.answer, checkedBy } });
      await this.audit.record(tx, { action: 'ANSWER_GUIDE_UPDATED', entityType: 'AnswerGuideEntry', entityId: saved.id, after: { category: saved.category } });
      return saved;
    });
    return { id: row.id, category: row.category as AnswerGuideView['category'], question: row.question, answer: row.answer, checkedBy: row.checkedBy, checkedAt: row.checkedAt.toISOString() };
  }

  async auditLog(filter: { q?: string; category?: AuditCategory; before?: string }): Promise<AdminAuditPage> {
    const categoryWhere = (): Prisma.AuditLogWhereInput => {
      if (!filter.category) return {};
      if (filter.category === 'PRIVATE') {
        return { OR: ['DOCUMENT_VIEWED', 'NEEDS_VIEWED', 'BREAK_GLASS', 'MANIFEST'].map((k) => ({ action: { contains: k } })) };
      }
      if (filter.category === 'MONEY') {
        return { OR: ['PAYMENT', 'REFUND', 'DISPUTE', 'PAYOUT', 'TWO_PERSON'].map((k) => ({ action: { contains: k } })) };
      }
      if (filter.category === 'SIGN_INS') {
        return { OR: ['SIGNED_IN', 'SESSION', 'MFA', 'TWO_STEP'].map((k) => ({ action: { contains: k } })) };
      }
      if (filter.category === 'SETTINGS') {
        return { OR: ['RULE', 'TEMPLATE', 'NOTICE', 'AGREEMENT'].map((k) => ({ action: { contains: k } })) };
      }
      // TRIPS: everything not in the other four categories
      return {
        NOT: {
          OR: ['DOCUMENT_VIEWED', 'NEEDS_VIEWED', 'BREAK_GLASS', 'MANIFEST', 'PAYMENT', 'REFUND', 'DISPUTE', 'PAYOUT', 'TWO_PERSON', 'SIGNED_IN', 'SESSION', 'MFA', 'TWO_STEP', 'RULE', 'TEMPLATE', 'NOTICE', 'AGREEMENT'].map(
            (k) => ({ action: { contains: k } }),
          ),
        },
      };
    };

    const rows = await this.prisma.auditLog.findMany({
      where: {
        AND: [
          categoryWhere(),
          ...(filter.before ? [{ id: { lt: BigInt(filter.before) } }] : []),
          ...(filter.q?.trim()
            ? [
                {
                  OR: [
                    { action: { contains: filter.q.trim(), mode: 'insensitive' as const } },
                    { entityType: { contains: filter.q.trim(), mode: 'insensitive' as const } },
                    { entityId: { contains: filter.q.trim(), mode: 'insensitive' as const } },
                  ],
                },
              ]
            : []),
        ],
      },
      orderBy: { id: 'desc' },
      take: 31,
    });

    const actorIds = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
    const users = actorIds.length ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const byId = new Map(users.map((u) => [u.id, fullName(u)]));

    const shown = rows.slice(0, 30).map((r) => ({
      id: r.id.toString(),
      when: r.createdAt.toISOString(),
      who: r.actorId ? (byId.get(r.actorId) ?? r.actorRole) : 'Automated job',
      role: r.actorRole,
      category: auditCategoryOf(r.action),
      what: `${r.action.toLowerCase().replaceAll('_', ' ')} (${r.entityType})`,
      entityType: r.entityType,
      entityId: r.entityId,
    }));
    return { entries: shown, next: rows.length > 30 ? shown.at(-1)!.id : null };
  }

  async actOnWorry(user: AuthUser, id: string, action: 'WARN' | 'INVESTIGATE' | 'CLOSE', note?: string): Promise<{ ok: true }> {
    await this.prisma.$transaction((tx) => this.gov.actOnWorry(tx, id, user.id, action, note));
    return { ok: true };
  }

  async decideEscalation(user: AuthUser, id: string, decision: 'APPROVED' | 'DECLINED', note?: string): Promise<{ ok: true }> {
    await this.prisma.$transaction((tx) => this.gov.decideEscalation(tx, id, user.id, decision, note));
    return { ok: true };
  }

  async retryMailFailure(user: AuthUser, notificationId: string): Promise<{ ok: true }> {
    await this.prisma.$transaction((tx) => this.gov.retryMailFailure(tx, notificationId, user.id));
    return { ok: true };
  }

  async completeAccountClosure(user: AuthUser, targetUserId: string): Promise<{ ok: true }> {
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target || !target.closeRequestedAt) throw ApiError.notFound('Account closure request not found.');
    const activeBookings = await this.prisma.booking.count({
      where: { userId: targetUserId, status: { in: ['PENDING_APPROVAL', 'HELD', 'PAID'] } },
    });
    if (activeBookings > 0) {
      throw new ApiError('CONFLICT', 'This user still has active bookings. Settle or cancel them before closing the account.', HttpStatus.CONFLICT);
    }
    await this.staffUsers.setStatus(user.id, targetUserId, 'SUSPENDED');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: targetUserId },
        data: {
          firstName: 'Closed',
          lastName: 'Account',
          email: `closed-${targetUserId.slice(0, 8)}@deleted.hajjly.local`,
          phone: null,
          whatsapp: null,
          googleSub: null,
          profession: null,
          city: null,
          avatarUrl: null,
          closeRequestedAt: null,
        },
      });
      await this.audit.record(tx, { action: 'ACCOUNT_CLOSURE_COMPLETED', entityType: 'User', entityId: targetUserId, after: { completedById: user.id } });
    });
    return { ok: true };
  }
}
