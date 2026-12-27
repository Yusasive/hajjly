import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  AdminEscalationView,
  AgentActivityKind,
  AgentActivityPage,
  AgentProfileView,
  AnswerCategory,
  AnswerGuideView,
  EscalationKind,
  StaffTaskView,
  WorryCategory,
  WorryReportView,
} from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import type { AuthUser } from '../identity';

const fullName = (u: { firstName: string | null; lastName: string | null; email?: string | null } | null | undefined) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.email || 'Hajjly staff';

@Injectable()
export class AgentEngagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ Escalations (Artboards 6 & 19)

  async listEscalations(user: AuthUser): Promise<AdminEscalationView[]> {
    const rows = await this.prisma.adminEscalation.findMany({
      where: user.role === 'ADMIN' ? {} : { requestedById: user.id },
      include: { booking: { include: { user: true, cohort: true } } },
      orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
      take: 50,
    });
    return rows.map((r) => ({
      id: r.id,
      bookingId: r.bookingId,
      travellerName: r.booking ? fullName(r.booking.user) : null,
      cohortTitle: r.booking?.cohort.title ?? null,
      kind: r.kind as EscalationKind,
      reason: r.reason,
      urgent: r.urgent,
      status: r.status as 'WAITING' | 'APPROVED' | 'DECLINED',
      decisionNote: r.decisionNote,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createEscalation(user: AuthUser, input: { bookingId?: string; kind: EscalationKind; reason: string; urgent: boolean }): Promise<AdminEscalationView> {
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.adminEscalation.create({
        data: { bookingId: input.bookingId ?? null, requestedById: user.id, kind: input.kind, reason: input.reason, urgent: input.urgent },
        include: { booking: { include: { user: true, cohort: true } } },
      });
      await this.audit.record(tx, { action: 'ADMIN_ESCALATION_CREATED', entityType: 'AdminEscalation', entityId: row.id, after: { kind: input.kind, urgent: input.urgent } });
      await this.outbox.write(tx, { eventType: 'escalation.created', aggregateType: 'AdminEscalation', aggregateId: row.id, payload: { escalationId: row.id, kind: input.kind } });
      return row;
    });
    return {
      id: created.id,
      bookingId: created.bookingId,
      travellerName: created.booking ? fullName(created.booking.user) : null,
      cohortTitle: created.booking?.cohort.title ?? null,
      kind: created.kind as EscalationKind,
      reason: created.reason,
      urgent: created.urgent,
      status: created.status as 'WAITING' | 'APPROVED' | 'DECLINED',
      decisionNote: created.decisionNote,
      decidedAt: created.decidedAt?.toISOString() ?? null,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async markEscalationUrgent(user: AuthUser, id: string): Promise<AdminEscalationView> {
    const row = await this.prisma.adminEscalation.findUnique({ where: { id }, include: { booking: { include: { user: true, cohort: true } } } });
    if (!row || (user.role !== 'ADMIN' && row.requestedById !== user.id)) throw ApiError.notFound('Escalation not found.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.adminEscalation.update({ where: { id }, data: { urgent: true }, include: { booking: { include: { user: true, cohort: true } } } });
      await this.audit.record(tx, { action: 'ADMIN_ESCALATION_MARKED_URGENT', entityType: 'AdminEscalation', entityId: id, after: { by: user.id } });
      return u;
    });
    return {
      id: updated.id,
      bookingId: updated.bookingId,
      travellerName: updated.booking ? fullName(updated.booking.user) : null,
      cohortTitle: updated.booking?.cohort.title ?? null,
      kind: updated.kind as EscalationKind,
      reason: updated.reason,
      urgent: updated.urgent,
      status: updated.status as 'WAITING' | 'APPROVED' | 'DECLINED',
      decisionNote: updated.decisionNote,
      decidedAt: updated.decidedAt?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  // ------------------------------------------------------------ Staff Tasks (Artboard 27)

  async listTasks(user: AuthUser): Promise<StaffTaskView[]> {
    const rows = await this.prisma.staffTask.findMany({
      where: user.role === 'ADMIN' ? {} : { assigneeId: user.id },
      include: { booking: { include: { user: true, cohort: true } } },
      orderBy: [{ completedAt: { sort: 'asc', nulls: 'first' } }, { dueAt: 'asc' }, { createdAt: 'desc' }],
      take: 40,
    });
    const creatorIds = [...new Set(rows.map((r) => r.createdById))];
    const creators = creatorIds.length ? await this.prisma.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const byId = new Map(creators.map((c) => [c.id, fullName(c)]));

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      note: r.note,
      assignedBy: byId.get(r.createdById) ?? 'Hajjly admin',
      bookingId: r.bookingId,
      travellerName: r.booking ? fullName(r.booking.user) : null,
      travellerPhone: r.booking?.user.phone ?? r.booking?.user.whatsapp ?? null,
      cohortTitle: r.booking?.cohort.title ?? null,
      dueAt: r.dueAt?.toISOString() ?? null,
      outcome: r.outcome,
      outcomeNote: r.outcomeNote,
      completedAt: r.completedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async completeTask(user: AuthUser, id: string, outcome: string, note: string): Promise<StaffTaskView> {
    const row = await this.prisma.staffTask.findUnique({ where: { id } });
    if (!row || (user.role !== 'ADMIN' && row.assigneeId !== user.id)) throw ApiError.notFound('Task not found.');
    await this.prisma.$transaction(async (tx) => {
      await tx.staffTask.update({ where: { id }, data: { outcome, outcomeNote: note, completedAt: new Date() } });
      await this.audit.record(tx, { action: 'STAFF_TASK_COMPLETED', entityType: 'StaffTask', entityId: id, after: { outcome, by: user.id } });
    });
    const list = await this.listTasks(user);
    return list.find((t) => t.id === id)!;
  }

  // ------------------------------------------------------------ Worry Reports (Artboard 24)

  async listWorryReports(user: AuthUser): Promise<WorryReportView[]> {
    const rows = await this.prisma.worryReport.findMany({
      where: user.role === 'ADMIN' ? {} : { reporterId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return rows.map((r) => ({
      id: r.id,
      category: r.category as WorryCategory,
      about: r.about,
      details: r.details,
      aboutAdmin: r.aboutAdmin,
      status: r.status as 'OPEN' | 'CLOSED',
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createWorryReport(user: AuthUser, input: { category: WorryCategory; about: string; details: string; aboutAdmin: boolean }): Promise<WorryReportView> {
    const row = await this.prisma.$transaction(async (tx) => {
      const r = await tx.worryReport.create({
        data: { reporterId: user.id, category: input.category, about: input.about, details: input.details, aboutAdmin: input.aboutAdmin },
      });
      await this.audit.record(tx, { action: 'WORRY_REPORT_FILED', entityType: 'WorryReport', entityId: r.id, after: { category: input.category, aboutAdmin: input.aboutAdmin } });
      await this.outbox.write(tx, { eventType: 'worry.reported', aggregateType: 'WorryReport', aggregateId: r.id, payload: { reportId: r.id, category: input.category, aboutAdmin: input.aboutAdmin } });
      return r;
    });
    return {
      id: row.id,
      category: row.category as WorryCategory,
      about: row.about,
      details: row.details,
      aboutAdmin: row.aboutAdmin,
      status: row.status as 'OPEN' | 'CLOSED',
      createdAt: row.createdAt.toISOString(),
    };
  }

  // ------------------------------------------------------------ Answer Guide (Artboard 20)

  async listAnswers(): Promise<AnswerGuideView[]> {
    const rows = await this.prisma.answerGuideEntry.findMany({ orderBy: [{ category: 'asc' }, { question: 'asc' }] });
    return rows.map((r) => ({
      id: r.id,
      category: r.category as AnswerCategory,
      question: r.question,
      answer: r.answer,
      checkedBy: r.checkedBy,
      checkedAt: r.checkedAt.toISOString(),
    }));
  }

  // ------------------------------------------------------------ Agent Profile & Onboarding (Artboards 12 & 26)

  async profile(user: AuthUser): Promise<AgentProfileView> {
    const [me, colleagues] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
      this.prisma.user.findMany({ where: { role: 'AGENT', status: 'ACTIVE', id: { not: user.id } }, select: { id: true, firstName: true, lastName: true, email: true } }),
    ]);
    return {
      id: me.id,
      firstName: me.firstName,
      lastName: me.lastName,
      email: me.email,
      staffLanguages: me.staffLanguages,
      workingHours: me.workingHours,
      coverAgentId: me.coverAgentId,
      onboardingChecklist: (me.onboardingChecklist as Record<string, boolean> | null) ?? {},
      colleagues: colleagues.map((c) => ({ id: c.id, name: fullName(c), email: c.email })),
    };
  }

  async updateProfile(
    user: AuthUser,
    input: { firstName?: string; staffLanguages?: string[]; workingHours?: string; coverAgentId?: string | null; onboardingChecklist?: Record<string, boolean> },
  ): Promise<AgentProfileView> {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
          ...(input.staffLanguages !== undefined ? { staffLanguages: input.staffLanguages } : {}),
          ...(input.workingHours !== undefined ? { workingHours: input.workingHours || null } : {}),
          ...(input.coverAgentId !== undefined ? { coverAgentId: input.coverAgentId } : {}),
          ...(input.onboardingChecklist !== undefined ? { onboardingChecklist: input.onboardingChecklist as Prisma.InputJsonValue } : {}),
        },
      });
      await this.audit.record(tx, { action: 'AGENT_PROFILE_UPDATED', entityType: 'User', entityId: user.id, after: { updatedKeys: Object.keys(input) } });
    });
    return this.profile(user);
  }

  // ------------------------------------------------------------ Agent Activity (Artboard 14)

  async activity(user: AuthUser, filter: { kind?: AgentActivityKind; before?: string }): Promise<AgentActivityPage> {
    const MAP: Record<string, { kind: AgentActivityKind; label: string }> = {
      APPLICATION_APPROVED: { kind: 'APPLICATIONS', label: 'Approved an application' },
      APPLICATION_DECLINED: { kind: 'APPLICATIONS', label: 'Declined an application' },
      APPLICATION_WAITLISTED: { kind: 'APPLICATIONS', label: 'Waitlisted an application' },
      ASSISTED_APPLICATION_CREATED: { kind: 'APPLICATIONS', label: 'Submitted an assisted application' },
      DOCUMENT_VIEWED: { kind: 'PAPERS', label: 'Opened a traveller document' },
      DOCUMENT_APPROVED: { kind: 'PAPERS', label: 'Approved a traveller document' },
      DOCUMENT_NEEDS_FIXING: { kind: 'PAPERS', label: 'Sent a document back for fixing' },
      MANIFEST_DOWNLOADED: { kind: 'PAPERS', label: 'Downloaded a cohort manifest' },
      SUPPORT_ASSIGNED: { kind: 'MESSAGES', label: 'Updated a support conversation' },
      TRAVELLER_CHASED: { kind: 'MESSAGES', label: 'Sent a missing-papers reminder' },
      BOOKING_NOTE_ADDED: { kind: 'MESSAGES', label: 'Added a staff note to a booking' },
      NEEDS_VIEWED: { kind: 'SUPPORT_NEEDS', label: 'Viewed traveller support needs' },
      NEEDS_ANSWERED: { kind: 'SUPPORT_NEEDS', label: 'Replied to traveller support needs' },
      SIGNED_IN: { kind: 'SIGN_INS', label: 'Signed in' },
      SESSION_LOGOUT: { kind: 'SIGN_INS', label: 'Signed out' },
      TWO_STEP_ON: { kind: 'SIGN_INS', label: 'Turned on two-step sign-in' },
    };
    const actions = Object.keys(MAP).filter((a) => !filter.kind || MAP[a]!.kind === filter.kind);
    const rows = await this.prisma.auditLog.findMany({
      where: {
        actorId: user.id,
        action: { in: actions },
        ...(filter.before ? { id: { lt: BigInt(filter.before) } } : {}),
      },
      orderBy: { id: 'desc' },
      take: 31,
    });
    const shown = rows.slice(0, 30);
    return {
      entries: shown.map((r) => ({
        id: r.id.toString(),
        kind: MAP[r.action]!.kind,
        when: r.createdAt.toISOString(),
        who: 'You',
        what: MAP[r.action]!.label,
      })),
      next: rows.length > 30 ? shown.at(-1)!.id.toString() : null,
    };
  }
}
