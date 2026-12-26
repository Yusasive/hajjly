import { Injectable } from '@nestjs/common';
import type { Document } from '@prisma/client';
import { nextStagesFor, STAGE_LABELS, staffNextAction, type BookingFileView, type OperatorBookingRow, type Person, type QueueRow, type Stage } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService, type BookingFileContext } from '../booking';
import { CohortsService, scopeOf } from '../catalogue';
import type { AuthUser } from '../identity';
import { checklistOf, tally } from './checklist';
import { canSeeBooking, checklistFor, DocumentsService } from './documents.service';
import { toCsv } from './manifest';
import { StageStateMachine } from './stage.state-machine';

export interface QueueFilter {
  cohortId?: string;
  stage?: Stage | 'NONE';
  needs?: 'REVIEW' | 'FIXING' | 'MISSING' | 'OPERATOR';
  mine?: boolean;
}

const personOf = (b: BookingFileContext): Person => ({
  id: b.userId,
  name: [b.user.firstName, b.user.lastName].filter(Boolean).join(' ') || '(no name yet)',
  email: b.user.email,
  phone: b.user.phone ?? b.user.whatsapp,
});

const decisionOf = (b: BookingFileContext) => (b.operatorDecision as 'CONFIRMED' | 'REJECTED' | null) ?? null;

/** A-04, O-04 to O-06: queues, booking files, stage changes and the manifest. */
@Injectable()
export class TrackingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly cohorts: CohortsService,
    private readonly documents: DocumentsService,
    private readonly stages: StageStateMachine,
    private readonly audit: AuditService,
  ) {}

  /** A-04: every paid traveller with stage, missing documents and next action. Files waiting for review come first. */
  async queue(user: AuthUser, f: QueueFilter): Promise<QueueRow[]> {
    const rows = await this.bookings.listPaid({ cohortId: f.cohortId, stage: f.stage, assignedAgentId: f.mine ? user.id : undefined });
    const docs = await this.docsByBooking(rows.map((r) => r.id));
    const agents = await this.names(rows.map((r) => r.assignedAgentId).filter((x): x is string => !!x));

    const out: QueueRow[] = rows.map((b) => {
      const t = tally(checklistOf(checklistFor(b), docs.get(b.id) ?? []));
      const stage = (b.currentStage as Stage | null) ?? null;
      return {
        bookingId: b.id,
        reference: b.reference,
        traveller: personOf(b),
        cohort: { id: b.cohortId, title: b.cohort.title, departureDate: b.cohort.departureDate.toISOString().slice(0, 10), operatorName: b.cohort.package.operator.name },
        stage,
        missing: t.missing,
        needsFixing: t.needsFixing,
        awaitingReview: t.awaitingReview,
        operatorDecision: decisionOf(b),
        assignedAgent: b.assignedAgentId ? { id: b.assignedAgentId, name: agents.get(b.assignedAgentId) ?? 'Unknown' } : null,
        nextAction: staffNextAction({ stage, missing: t.missing.length, needsFixing: t.needsFixing.length, awaitingReview: t.awaitingReview, operatorDecision: b.operatorDecision }),
        paidAt: b.paidAt?.toISOString() ?? null,
      };
    });
    const filtered = out.filter((r) => {
      if (f.needs === 'REVIEW') return r.awaitingReview > 0;
      if (f.needs === 'FIXING') return r.needsFixing.length > 0;
      if (f.needs === 'MISSING') return r.missing.length > 0;
      if (f.needs === 'OPERATOR') return r.operatorDecision === 'REJECTED' || r.stage === 'VISA_REFUSED';
      return true;
    });
    return filtered.sort((a, b) => Number(b.awaitingReview > 0) - Number(a.awaitingReview > 0) || (a.paidAt ?? '').localeCompare(b.paidAt ?? ''));
  }

  /** One booking's file for staff or the operator. Anyone else gets "not found". */
  async file(user: AuthUser, bookingId: string): Promise<BookingFileView> {
    const b = await this.visibleBooking(user, bookingId);
    const [docs, history] = await Promise.all([
      this.prisma.document.findMany({ where: { bookingId } }),
      this.prisma.stageEvent.findMany({ where: { bookingId }, orderBy: { createdAt: 'asc' } }),
    ]);
    const names = await this.names([...history.map((h) => h.changedById), b.assignedAgentId].filter((x): x is string => !!x));
    const checklist = checklistOf(checklistFor(b), docs);
    const stage = (b.currentStage as Stage | null) ?? null;
    const t = tally(checklist);
    const rejected = b.operatorDecision === 'REJECTED';
    return {
      bookingId: b.id,
      reference: b.reference,
      status: b.status,
      traveller: personOf(b),
      cohort: {
        id: b.cohortId,
        title: b.cohort.title,
        departureDate: b.cohort.departureDate.toISOString().slice(0, 10),
        returnDate: b.cohort.returnDate.toISOString().slice(0, 10),
        operatorName: b.cohort.package.operator.name,
      },
      stage,
      history: history.map((h) => ({ stage: h.stage as Stage, at: h.createdAt.toISOString(), note: h.note, changedBy: h.changedById ? (names.get(h.changedById) ?? 'Unknown') : 'Hajjly (automatic)' })),
      checklist,
      nextOfKin: this.documents.nextOfKinOf(docs),
      operatorDecision: b.operatorDecision ? { decision: decisionOf(b)!, reason: b.operatorDecisionReason, at: b.operatorDecidedAt!.toISOString() } : null,
      assignedAgent: b.assignedAgentId ? { id: b.assignedAgentId, name: names.get(b.assignedAgentId) ?? 'Unknown' } : null,
      nextStages: b.status === 'PAID' && !rejected ? nextStagesFor(user.role, stage).filter((s) => s !== 'SENT_TO_OPERATOR' || t.allApproved) : [],
      readyForOperator: t.allApproved,
      visaCostMinor: b.visaCostMinor.toString(),
      managedBy: b.managerId ? ((await this.names([b.managerId])).get(b.managerId) ?? 'Unknown') : null,
    };
  }

  async setStage(user: AuthUser, bookingId: string, stage: Stage, note?: string, visaCostMinor?: string): Promise<BookingFileView> {
    await this.visibleBooking(user, bookingId);
    await this.prisma.$transaction(async (tx) => {
      await this.stages.transition(tx, bookingId, stage, { kind: 'USER', id: user.id, role: user.role }, note);
      if (visaCostMinor !== undefined && (stage === 'VISA_PROCESSING' || stage === 'VISA_REFUSED')) await this.bookings.recordVisaCost(tx, bookingId, BigInt(visaCostMinor));
    });
    return this.file(user, bookingId);
  }

  /** O-05. */
  async decide(user: AuthUser, bookingId: string, decision: 'CONFIRM' | 'REJECT', reason?: string): Promise<BookingFileView> {
    await this.visibleBooking(user, bookingId);
    await this.prisma.$transaction((tx) => this.bookings.recordOperatorDecision(tx, bookingId, decision === 'CONFIRM' ? 'CONFIRMED' : 'REJECTED', reason ?? null, user.id));
    return this.file(user, bookingId);
  }

  async assign(user: AuthUser, bookingId: string, agentId: string | null): Promise<BookingFileView> {
    await this.visibleBooking(user, bookingId);
    await this.bookings.assignAgent(bookingId, agentId, user.id);
    return this.file(user, bookingId);
  }

  /** O-04: paid bookings in one of the operator's cohorts. */
  async operatorBookings(user: AuthUser, cohortId: string): Promise<OperatorBookingRow[]> {
    await this.cohorts.getAdmin(scopeOf(user), cohortId); // not found unless it is theirs
    const rows = await this.bookings.listPaid({ cohortId });
    const docs = await this.docsByBooking(rows.map((r) => r.id));
    return rows.map((b) => {
      const t = tally(checklistOf(checklistFor(b), docs.get(b.id) ?? []));
      return {
        bookingId: b.id,
        reference: b.reference,
        status: b.status,
        traveller: personOf(b),
        stage: (b.currentStage as Stage | null) ?? null,
        documents: { approved: t.approvedRequired, required: t.required },
        operatorDecision: decisionOf(b),
        paidAt: b.paidAt?.toISOString() ?? null,
      };
    });
  }

  /**
   * O-06: traveller details and the status of each checklist item for every
   * paid traveller, as CSV. Files themselves are opened one by one through
   * audited links. The download is audited.
   */
  async manifest(user: AuthUser, cohortId: string): Promise<{ fileName: string; csv: string }> {
    const cohort = await this.cohorts.getAdmin(scopeOf(user), cohortId);
    const rows = await this.bookings.listPaid({ cohortId });
    const docs = await this.docsByBooking(rows.map((r) => r.id));
    const items = rows[0] ? checklistFor(rows[0]) : [];
    const head = ['Reference', 'First name', 'Last name', 'Phone', 'Email', 'Stage', 'Operator decision', 'Next of kin', 'Next of kin phone', ...items.filter((i) => i.type !== 'NEXT_OF_KIN').map((i) => i.label)];
    const body = rows.map((b) => {
      const list = docs.get(b.id) ?? [];
      const checklist = checklistOf(checklistFor(b), list);
      const nok = this.documents.nextOfKinOf(list);
      return [
        b.reference,
        b.user.firstName,
        b.user.lastName,
        b.user.phone,
        b.user.email,
        b.currentStage ? STAGE_LABELS[b.currentStage as Stage] : 'Documents outstanding',
        b.operatorDecision ?? '',
        nok?.fullName,
        nok?.phone,
        ...checklist.filter((c) => c.type !== 'NEXT_OF_KIN').map((c) => (c.document ? statusWord(c.document.status) : 'Missing')),
      ];
    });
    await this.prisma.$transaction((tx) => this.audit.record(tx, { action: 'MANIFEST_DOWNLOADED', entityType: 'Cohort', entityId: cohortId, after: { travellers: rows.length, role: user.role } }));
    return { fileName: `manifest-${cohort.slug}.csv`, csv: toCsv([head, ...body]) };
  }

  private async visibleBooking(user: AuthUser, bookingId: string): Promise<BookingFileContext> {
    const b = await this.bookings.fileContext(bookingId);
    if (!b || user.role === 'TRAVELLER' || !canSeeBooking(user, b)) throw ApiError.notFound('Booking not found.');
    return b;
  }

  private async docsByBooking(ids: string[]): Promise<Map<string, Document[]>> {
    const map = new Map<string, Document[]>();
    if (!ids.length) return map;
    for (const d of await this.prisma.document.findMany({ where: { bookingId: { in: ids } } })) map.set(d.bookingId, [...(map.get(d.bookingId) ?? []), d]);
    return map;
  }

  /** Display names for staff and operator users (read-only). */
  private async names(ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, firstName: true, lastName: true, role: true } });
    return new Map(users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.role]));
  }
}

function statusWord(s: string): string {
  return { RECEIVED: 'Received', UNDER_REVIEW: 'Under review', APPROVED: 'Approved', NEEDS_FIXING: 'Needs fixing' }[s] ?? s;
}
