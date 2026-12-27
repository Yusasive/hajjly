import { HttpStatus, Injectable } from '@nestjs/common';
import type {
  AgentAfterTripView,
  AgentCalendarEvent,
  AgentCalendarView,
  AgentCaseItem,
  AgentHomeView,
  AgentPaperItem,
  AgentSearchHit,
  AgentStartItem,
  AgentVisaRow,
  AgentVisasView,
  BookingNoteView,
  ChecklistItem,
  Stage,
} from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService } from '../booking';
import type { AuthUser } from '../identity';
import { checklistOf, tally } from './checklist';

const DAY_MS = 86_400_000;
const fullName = (u: { firstName: string | null; lastName: string | null; email?: string | null }) =>
  [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || 'Traveller';

@Injectable()
export class AgentPortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ Home (Artboard 1)

  async home(user: AuthUser, now = new Date()): Promise<AgentHomeView> {
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const [tasks, pendingApps, docsToCheck, timeReqs, cases, complaints, openThreads, urgentOpen, cohorts, paidBookings, recentApps, recentDocs, recentThreads] = await Promise.all([
      this.prisma.staffTask.findMany({ where: { assigneeId: user.id, completedAt: null }, orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }], take: 5 }),
      this.prisma.application.findMany({ where: { status: 'PENDING' }, include: { user: true, cohort: true }, orderBy: { createdAt: 'asc' }, take: 20 }),
      this.prisma.document.findMany({ where: { status: { in: ['RECEIVED', 'UNDER_REVIEW'] }, supersededAt: null }, include: { booking: { include: { user: true } } }, orderBy: { createdAt: 'asc' }, take: 30 }),
      this.prisma.timeRequest.findMany({ where: { decidedAt: null }, include: { booking: { include: { user: true } } }, orderBy: { createdAt: 'asc' }, take: 10 }),
      this.prisma.booking.findMany({ where: { OR: [{ operatorDecision: 'REJECTED' }, { currentStage: 'VISA_REFUSED' }] }, include: { user: true, cohort: { include: { package: { include: { operator: true } } } } }, take: 10 }),
      this.prisma.complaint.findMany({ where: { answeredAt: null }, include: { user: true }, orderBy: { dueAt: 'asc' }, take: 10 }),
      this.prisma.supportThread.count({ where: { status: 'OPEN' } }),
      this.prisma.urgentCase.count({ where: { closedAt: null } }),
      this.prisma.cohort.findMany({ where: { status: { in: ['OPEN', 'FULL', 'CONFIRMED'] } }, orderBy: { departureDate: 'asc' }, take: 6 }),
      this.prisma.booking.findMany({ where: { status: 'PAID' }, include: { documents: { where: { supersededAt: null } }, cohort: { include: { package: true } } }, take: 500 }),
      this.prisma.application.findMany({ where: { reviewedAt: { gte: weekAgo } }, select: { createdAt: true, reviewedAt: true }, take: 300 }),
      this.prisma.document.findMany({ where: { reviewedAt: { gte: weekAgo } }, select: { createdAt: true, reviewedAt: true }, take: 300 }),
      this.prisma.supportThread.findMany({ where: { updatedAt: { gte: weekAgo }, status: { in: ['PENDING_TRAVELLER', 'RESOLVED'] } }, select: { createdAt: true, updatedAt: true }, take: 300 }),
    ]);

    const startHere: AgentStartItem[] = [];
    if (tasks[0]) {
      startHere.push({
        id: `task-${tasks[0].id}`,
        urgent: true,
        title: tasks[0].title,
        detail: tasks[0].note,
        badge: 'Today',
        actionLabel: 'Open',
        href: '/staff/tasks',
      });
    }
    if (pendingApps[0]) {
      const a = pendingApps[0];
      startHere.push({
        id: `app-${a.id}`,
        urgent: true,
        title: `Read ${fullName(a.user)}’s application`,
        detail: `${a.cohort.title}. We promised an answer within 5 working days.`,
        badge: 'Due soon',
        actionLabel: 'Read it',
        href: `/staff/applications/${a.id}`,
      });
    }
    if (docsToCheck.length > 0) {
      const firstDoc = docsToCheck[0]!;
      const oldestDays = Math.max(0, Math.floor((now.getTime() - firstDoc.createdAt.getTime()) / DAY_MS));
      startHere.push({
        id: 'papers',
        urgent: oldestDays >= 2,
        title: `Check ${docsToCheck.length} ${docsToCheck.length === 1 ? 'paper' : 'papers'}`,
        detail: `${fullName(firstDoc.booking.user)} sent a document waiting for review.`,
        badge: oldestDays === 0 ? 'Today' : `Oldest: ${oldestDays}d`,
        actionLabel: 'Check them',
        href: '/staff/papers',
      });
    }
    if (timeReqs[0]) {
      const tr = timeReqs[0];
      startHere.push({
        id: `time-${tr.id}`,
        urgent: false,
        title: `${fullName(tr.booking.user)} needs more time to pay`,
        detail: 'Add your view, and an admin decides.',
        badge: 'Pending',
        actionLabel: 'Open',
        href: '/staff/time-requests',
      });
    }
    if (cases[0]) {
      const c = cases[0];
      startHere.push({
        id: `case-${c.id}`,
        urgent: true,
        title: `${c.cohort.package.operator.name} couldn’t take ${fullName(c.user)}`,
        detail: 'Help them move to another departure or arrange a refund.',
        badge: 'New',
        actionLabel: 'Help them',
        href: '/staff/cases',
      });
    }
    if (complaints[0]) {
      const cm = complaints[0];
      startHere.push({
        id: `complaint-${cm.id}`,
        urgent: false,
        title: `${fullName(cm.user)} made a complaint`,
        detail: cm.body.slice(0, 120),
        badge: 'Open',
        actionLabel: 'Answer it',
        href: '/staff/complaints',
      });
    }

    let travellerPapers = 0;
    let operatorConfirm = 0;
    const issuesByCohort = new Map<string, number>();
    for (const b of paidBookings) {
      const c = b.cohort.package.documentChecklist as unknown as ChecklistItem[];
      const t = tally(checklistOf(c, b.documents));
      if (!t.allApproved) {
        travellerPapers += 1;
        issuesByCohort.set(b.cohortId, (issuesByCohort.get(b.cohortId) ?? 0) + 1);
      }
      if (!b.operatorDecision && b.cohort.access === 'APPLICATION') operatorConfirm += 1;
    }

    const appsByCohort = new Map<string, number>();
    for (const a of pendingApps) appsByCohort.set(a.cohortId, (appsByCohort.get(a.cohortId) ?? 0) + 1);

    return {
      startHere,
      promises: {
        applicationsOnTime: [recentApps.filter((a) => a.reviewedAt && a.reviewedAt.getTime() - a.createdAt.getTime() <= 5 * DAY_MS).length, recentApps.length],
        papersOnTime: [recentDocs.filter((d) => d.reviewedAt && d.reviewedAt.getTime() - d.createdAt.getTime() <= 2 * DAY_MS).length, recentDocs.length],
        messagesSameDay: [recentThreads.filter((t) => t.updatedAt.getTime() - t.createdAt.getTime() <= DAY_MS).length, recentThreads.length],
      },
      waitingOnOthers: {
        operatorConfirm,
        adminExtraTime: timeReqs.length,
        travellerPapers,
      },
      cohorts: cohorts.map((c) => {
        const paperIssues = issuesByCohort.get(c.id) ?? 0;
        const appCount = appsByCohort.get(c.id) ?? 0;
        const summary =
          paperIssues > 0
            ? `${paperIssues} ${paperIssues === 1 ? 'person has' : 'people have'} papers to sort out`
            : appCount > 0
              ? `${appCount} ${appCount === 1 ? 'application' : 'applications'} to read`
              : `${c.seatsTaken} of ${c.capacity} seats taken`;
        return {
          id: c.id,
          title: c.title,
          departureDate: c.departureDate.toISOString().slice(0, 10),
          returnDate: c.returnDate.toISOString().slice(0, 10),
          summary,
        };
      }),
      counts: {
        applications: pendingApps.length,
        papers: docsToCheck.length,
        messages: openThreads,
        tasks: tasks.length,
        complaints: complaints.length,
        urgent: urgentOpen,
      },
    };
  }

  // ------------------------------------------------------------ Papers Queue (Artboard 4)

  async papers(): Promise<AgentPaperItem[]> {
    const docs = await this.prisma.document.findMany({
      where: { status: { in: ['RECEIVED', 'UNDER_REVIEW'] }, supersededAt: null, booking: { status: 'PAID' } },
      include: { booking: { include: { user: true, cohort: { include: { package: true } } } } },
      orderBy: { createdAt: 'asc' },
      take: 60,
    });

    // Batch-fetch prior documents in one query instead of N+1 inside the loop.
    const bookingIds = [...new Set(docs.map((d) => d.bookingId))];
    const allPrior = bookingIds.length
      ? await this.prisma.document.findMany({
          where: { bookingId: { in: bookingIds } },
          select: { id: true, bookingId: true, type: true, rejectionReason: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const priorByKey = new Map<string, typeof allPrior>();
    for (const p of allPrior) {
      const k = `${p.bookingId}:${p.type}`;
      const arr = priorByKey.get(k) ?? [];
      arr.push(p);
      priorByKey.set(k, arr);
    }

    const out: AgentPaperItem[] = [];
    for (const d of docs) {
      const checklist = d.booking.cohort.package.documentChecklist as unknown as ChecklistItem[];
      const label = checklist.find((c) => c.type === d.type)?.label ?? d.type;
      const prior = (priorByKey.get(`${d.bookingId}:${d.type}`) ?? []).filter((p) => p.id !== d.id);
      out.push({
        documentId: d.id,
        bookingId: d.bookingId,
        reference: d.booking.reference,
        travellerName: fullName(d.booking.user),
        cohortId: d.booking.cohortId,
        cohortTitle: d.booking.cohort.title,
        type: d.type,
        label,
        uploadedAt: d.createdAt.toISOString(),
        attempt: prior.length + 1,
        previousReason: prior[0]?.rejectionReason ?? null,
      });
    }
    return out;
  }

  // ------------------------------------------------------------ Visas Pipeline (Artboard 18)

  async visas(now = new Date()): Promise<AgentVisasView> {
    const bookings = await this.prisma.booking.findMany({
      where: { status: 'PAID' },
      include: {
        user: true,
        cohort: { include: { package: { include: { operator: true } } } },
        stages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'asc' },
      take: 300,
    });

    const summary = { papersFirst: 0, ready: 0, waiting: 0, approved: 0, refused: 0 };
    const rows: AgentVisaRow[] = bookings.map((b) => {
      const st = (b.currentStage as Stage | null) ?? null;
      let statusGroup: AgentVisaRow['statusGroup'] = 'PAPERS_FIRST';
      let detail = 'Waiting on documents';
      if (st === 'VISA_REFUSED') {
        statusGroup = 'REFUSED';
        detail = 'Visa refused — offer next steps';
        summary.refused += 1;
      } else if (st === 'VISA_APPROVED' || st === 'READY_TO_TRAVEL') {
        statusGroup = 'APPROVED';
        detail = st === 'READY_TO_TRAVEL' ? 'Ready to travel' : 'Visa approved';
        summary.approved += 1;
      } else if (st === 'VISA_PROCESSING') {
        statusGroup = 'WAITING';
        detail = `With ${b.cohort.package.operator.name}`;
        summary.waiting += 1;
      } else if (st === 'SENT_TO_OPERATOR') {
        statusGroup = 'READY';
        detail = `Papers approved — ${b.cohort.package.operator.name} can apply`;
        summary.ready += 1;
      } else {
        summary.papersFirst += 1;
      }
      const since = b.stages[0]?.createdAt ?? b.paidAt ?? b.createdAt;
      const daysInStage = Math.max(0, Math.floor((now.getTime() - since.getTime()) / DAY_MS));
      return {
        bookingId: b.id,
        reference: b.reference,
        travellerName: fullName(b.user),
        cohortId: b.cohortId,
        cohortTitle: b.cohort.title,
        operatorName: b.cohort.package.operator.name,
        stage: st,
        statusGroup,
        detail,
        daysInStage,
      };
    });

    const waitingRows = rows.filter((r) => r.statusGroup === 'WAITING').sort((a, b) => b.daysInStage - a.daysInStage);
    return { summary, longestWaiting: waitingRows[0] ?? null, rows };
  }

  // ------------------------------------------------------------ Cases (Artboard 10)

  async cases(): Promise<AgentCaseItem[]> {
    const [flagged, openCohorts] = await Promise.all([
      this.prisma.booking.findMany({
        where: { OR: [{ operatorDecision: 'REJECTED' }, { currentStage: 'VISA_REFUSED' }] },
        include: {
          user: true,
          cohort: { include: { package: { include: { operator: true } } } },
          payments: { where: { status: 'SUCCESS' }, select: { amountMinor: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 30,
      }),
      this.prisma.cohort.findMany({
        where: { status: 'OPEN' },
        orderBy: { departureDate: 'asc' },
        take: 10,
      }),
    ]);

    return flagged.map((b) => {
      const paidMinor = b.carriedMinor + b.payments.reduce((a, p) => a + p.amountMinor, 0n);
      return {
        bookingId: b.id,
        reference: b.reference,
        travellerName: fullName(b.user),
        travellerEmail: b.user.email,
        cohortId: b.cohortId,
        cohortTitle: b.cohort.title,
        operatorName: b.cohort.package.operator.name,
        kind: b.currentStage === 'VISA_REFUSED' ? 'VISA_REFUSED' : 'OPERATOR_REJECTED',
        reason: b.operatorDecisionReason,
        decidedAt: b.operatorDecidedAt?.toISOString() ?? b.updatedAt.toISOString(),
        paidMinor: paidMinor.toString(),
        currency: b.currency,
        alternatives: openCohorts
          .filter((c) => c.id !== b.cohortId && c.capacity > c.seatsTaken)
          .slice(0, 4)
          .map((c) => ({
            id: c.id,
            title: c.title,
            departureDate: c.departureDate.toISOString().slice(0, 10),
            seatsLeft: Math.max(0, c.capacity - c.seatsTaken),
          })),
      };
    });
  }

  // ------------------------------------------------------------ Search (Artboard 16)

  async search(q?: string, scope?: 'ALL' | 'TRAVELLERS' | 'APPLICANTS'): Promise<AgentSearchHit[]> {
    const term = q?.trim() ?? '';
    const hits: AgentSearchHit[] = [];

    if (scope !== 'APPLICANTS') {
      const bookings = await this.prisma.booking.findMany({
        where: term
          ? {
              OR: [
                { reference: { contains: term, mode: 'insensitive' } },
                { user: { firstName: { contains: term, mode: 'insensitive' } } },
                { user: { lastName: { contains: term, mode: 'insensitive' } } },
                { user: { email: { contains: term, mode: 'insensitive' } } },
              ],
            }
          : {},
        include: { user: true, cohort: true },
        orderBy: { updatedAt: 'desc' },
        take: 15,
      });
      for (const b of bookings) {
        hits.push({
          id: b.id,
          kind: 'TRAVELLER',
          name: fullName(b.user),
          reference: b.reference,
          cohortTitle: b.cohort.title,
          stage: b.currentStage ?? b.status,
          href: `/staff/bookings/${b.id}`,
        });
      }
    }

    if (scope !== 'TRAVELLERS') {
      const apps = await this.prisma.application.findMany({
        where: term
          ? {
              OR: [
                { user: { firstName: { contains: term, mode: 'insensitive' } } },
                { user: { lastName: { contains: term, mode: 'insensitive' } } },
                { user: { email: { contains: term, mode: 'insensitive' } } },
              ],
            }
          : {},
        include: { user: true, cohort: true },
        orderBy: { createdAt: 'desc' },
        take: 15,
      });
      for (const a of apps) {
        hits.push({
          id: a.id,
          kind: 'APPLICANT',
          name: fullName(a.user),
          reference: null,
          cohortTitle: a.cohort.title,
          stage: a.status,
          href: `/staff/applications/${a.id}`,
        });
      }
    }

    return hits.slice(0, 25);
  }

  // ------------------------------------------------------------ Calendar (Artboard 17)

  async calendar(month?: string): Promise<AgentCalendarView> {
    const now = new Date();
    const ym = month && /^\d{4}-\d{2}$/.test(month) ? month : now.toISOString().slice(0, 7);
    const [yearNum, monthNum] = ym.split('-').map(Number);
    const monthStart = new Date(Date.UTC(yearNum!, monthNum! - 1, 1));
    const monthEnd = new Date(Date.UTC(yearNum!, monthNum!, 1));
    const [batches, cohorts, instalments, complaints, apps] = await Promise.all([
      this.prisma.batch.findMany({ orderBy: { month: 'asc' }, take: 24 }),
      this.prisma.cohort.findMany({ where: { status: { in: ['OPEN', 'FULL', 'CONFIRMED'] } }, orderBy: { departureDate: 'asc' }, take: 100 }),
      this.prisma.instalment.findMany({ where: { paidAt: null, dueAt: { gte: monthStart, lt: monthEnd } }, select: { id: true, dueAt: true }, take: 2000 }),
      this.prisma.complaint.findMany({ where: { answeredAt: null, dueAt: { gte: monthStart, lt: monthEnd } }, include: { user: true }, take: 200 }),
      this.prisma.application.findMany({ where: { status: 'PENDING' }, include: { user: true }, orderBy: { createdAt: 'asc' }, take: 200 }),
    ]);

    const events: AgentCalendarEvent[] = [];
    const dueByDay = new Map<string, number>();
    for (const i of instalments) {
      const d = i.dueAt.toISOString().slice(0, 10);
      dueByDay.set(d, (dueByDay.get(d) ?? 0) + 1);
    }
    for (const [date, count] of dueByDay.entries()) {
      events.push({
        id: `pay-${date}`,
        date,
        category: 'PAYMENTS',
        title: `${count} ${count === 1 ? 'payment' : 'payments'} due`,
        detail: 'Instalment due date across active departures.',
        href: '/staff/travellers',
      });
    }
    for (const c of complaints) {
      events.push({
        id: `comp-${c.id}`,
        date: c.dueAt.toISOString().slice(0, 10),
        category: 'ANSWERS',
        title: `Answer ${fullName(c.user)}’s complaint`,
        detail: c.body.slice(0, 100),
        href: '/staff/complaints',
      });
    }
    for (const a of apps) {
      const due = new Date(a.createdAt.getTime() + 5 * DAY_MS).toISOString().slice(0, 10);
      events.push({
        id: `app-${a.id}`,
        date: due,
        category: 'ANSWERS',
        title: `Answer ${fullName(a.user)}’s application`,
        detail: '5-working-day promise.',
        href: `/staff/applications/${a.id}`,
      });
    }
    for (const c of cohorts) {
      events.push({
        id: `trip-${c.id}`,
        date: c.departureDate.toISOString().slice(0, 10),
        category: 'TRIPS',
        title: `${c.title} flies`,
        detail: `${c.seatsTaken} of ${c.capacity} seats taken.`,
        href: `/staff/cohorts/${c.id}`,
      });
    }

    const bigDates: { label: string; date: string }[] = [];
    for (const b of batches) {
      bigDates.push({ label: `Last payments, ${b.name}`, date: b.finalPaymentAt.toISOString().slice(0, 10) });
    }
    for (const c of cohorts.slice(0, 4)) {
      bigDates.push({ label: `${c.title} flies`, date: c.departureDate.toISOString().slice(0, 10) });
    }

    return { month: ym, events, bigDates };
  }

  // ------------------------------------------------------------ After a trip (Artboard 25)

  async afterTrip(cohortId: string): Promise<AgentAfterTripView> {
    const cohort = await this.prisma.cohort.findUnique({ where: { id: cohortId } });
    if (!cohort) throw ApiError.notFound('Cohort not found.');
    const [totalTravellers, rows] = await Promise.all([
      this.prisma.booking.count({ where: { cohortId, status: 'PAID' } }),
      this.prisma.tripFeedback.findMany({ where: { booking: { cohortId } }, include: { booking: { include: { user: true } } }, orderBy: { createdAt: 'desc' } }),
    ]);

    const buildScore = (key: 'guide' | 'hajjly' | 'transport' | 'hotels', label: string) => {
      const vals = rows.map((r) => r[key]);
      const avg = vals.length ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)) : 0;
      const dist: [number, number, number, number] = [
        vals.filter((v) => v === 5).length,
        vals.filter((v) => v === 4).length,
        vals.filter((v) => v === 3).length,
        vals.filter((v) => v <= 2).length,
      ];
      return { key, label, average: avg, distribution: dist };
    };

    const deleteNeedsOn = new Date(cohort.returnDate.getTime() + 90 * DAY_MS).toISOString().slice(0, 10);

    return {
      cohortId: cohort.id,
      cohortTitle: cohort.title,
      returnDate: cohort.returnDate.toISOString().slice(0, 10),
      deleteNeedsOn,
      respondedCount: rows.length,
      totalTravellers,
      scores: [
        buildScore('guide', 'Your guides'),
        buildScore('hajjly', 'Hajjly’s help'),
        buildScore('transport', 'Flights and coaches'),
        buildScore('hotels', 'The hotels'),
      ],
      contactMe: rows
        .filter((r) => r.contactMe && r.comment)
        .map((r) => ({
          id: r.id,
          bookingId: r.bookingId,
          travellerName: fullName(r.booking.user),
          email: r.booking.user.email,
          comment: r.comment!,
          createdAt: r.createdAt.toISOString(),
        })),
      travelAgainCount: rows.filter((r) => r.mayShare).length,
      positiveQuotes: rows.filter((r) => r.guide >= 4 && r.comment).slice(0, 4).map((r) => r.comment!),
      improveQuotes: rows.filter((r) => (r.hotels <= 3 || r.transport <= 3) && r.comment).slice(0, 4).map((r) => r.comment!),
    };
  }

  // ------------------------------------------------------------ Booking Notes & Chase (Artboards 5 & 6)

  async listNotes(bookingId: string): Promise<BookingNoteView[]> {
    const rows = await this.prisma.bookingNote.findMany({ where: { bookingId }, orderBy: { createdAt: 'desc' } });
    const ids = [...new Set(rows.map((r) => r.authorId))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
    const byId = new Map(users.map((u) => [u.id, fullName(u)]));
    return rows.map((r) => ({
      id: r.id,
      authorName: byId.get(r.authorId) ?? 'Hajjly staff',
      body: r.body,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async addNote(user: AuthUser, bookingId: string, body: string): Promise<BookingNoteView> {
    const exists = await this.prisma.booking.count({ where: { id: bookingId } });
    if (!exists) throw ApiError.notFound('Booking not found.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.bookingNote.create({ data: { bookingId, authorId: user.id, body } });
      await this.audit.record(tx, { action: 'BOOKING_NOTE_ADDED', entityType: 'Booking', entityId: bookingId, after: { noteId: created.id } });
      return created;
    });
    const author = await this.prisma.user.findUnique({ where: { id: user.id }, select: { firstName: true, lastName: true, email: true } });
    return { id: row.id, authorName: author ? fullName(author) : 'Hajjly staff', body: row.body, createdAt: row.createdAt.toISOString() };
  }

  async chaseBookings(user: AuthUser, bookingIds: string[]): Promise<{ sent: number }> {
    const rows = await this.prisma.booking.findMany({ where: { id: { in: bookingIds }, status: 'PAID' }, select: { id: true, userId: true } });
    await this.prisma.$transaction(async (tx) => {
      for (const b of rows) {
        await this.audit.record(tx, { action: 'TRAVELLER_CHASED', entityType: 'Booking', entityId: b.id, after: { by: user.id } });
        await this.outbox.write(tx, { eventType: 'traveller.chased', aggregateType: 'Booking', aggregateId: b.id, payload: { bookingId: b.id, userId: b.userId } });
      }
    });
    return { sent: rows.length };
  }

  /** Sends an actual support message to the traveller (creates or appends a thread and emits support.staff_replied). */
  async messageTraveller(user: AuthUser, bookingId: string, subject: string, body: string): Promise<{ threadId: string }> {
    const booking = await this.prisma.booking.findUnique({ where: { id: bookingId }, select: { id: true, userId: true } });
    if (!booking) throw ApiError.notFound('Booking not found.');
    const threadId = await this.prisma.$transaction(async (tx) => {
      const thread = await tx.supportThread.create({
        data: {
          userId: booking.userId,
          bookingId: booking.id,
          assigneeId: user.id,
          subject,
          messages: { create: { senderId: user.id, body, internal: false } },
        },
      });
      await this.audit.record(tx, { action: 'TRAVELLER_MESSAGED_BY_STAFF', entityType: 'SupportThread', entityId: thread.id, after: { bookingId, by: user.id } });
      await this.outbox.write(tx, {
        eventType: 'support.staff_replied',
        aggregateType: 'SupportThread',
        aggregateId: thread.id,
        payload: { threadId: thread.id, userId: booking.userId, subject },
      });
      return thread.id;
    });
    return { threadId };
  }

  // ------------------------------------------------------------ Assisted Application (Artboard 21)

  async assistedApplication(
    user: AuthUser,
    input: { fullName: string; email: string; cohortId: string; work: string; why: string; language: string },
  ): Promise<{ applicationId: string }> {
    const cohort = await this.prisma.cohort.findUnique({ where: { id: input.cohortId } });
    if (!cohort || !['OPEN', 'FULL'].includes(cohort.status)) {
      throw new ApiError('CONFLICT', 'This departure is not open for applications.', HttpStatus.CONFLICT);
    }
    const parts = input.fullName.trim().split(/\s+/);
    const firstName = parts[0] ?? input.fullName;
    const lastName = parts.slice(1).join(' ') || null;

    const appId = await this.prisma.$transaction(async (tx) => {
      let traveller = await tx.user.findUnique({ where: { email: input.email } });
      if (!traveller) {
        traveller = await tx.user.create({
          data: {
            email: input.email,
            firstName,
            lastName,
            profession: input.work,
            role: 'TRAVELLER',
            preferences: { language: input.language, textSize: 'NORMAL', lessData: false, listen: false },
          },
        });
      }
      const { applicationId } = await this.bookings.createAssistedApplication(tx, {
        userId: traveller.id,
        cohortId: input.cohortId,
        assistedById: user.id,
        answers: { work: input.work, why: input.why, assistedById: user.id, language: input.language },
      });
      return applicationId;
    });
    return { applicationId: appId };
  }
}
