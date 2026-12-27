import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ADMIN_ONLY_COMPLAINTS, COMPLAINT_WORKING_DAYS, type ComplaintAbout, type complaintSchema, type ComplaintView, type StaffComplaintView } from '@hajjly/shared';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { addDays, BookingsService, endOfLagosDay, lagosDate, mayAct } from '../booking';
import type { AuthUser } from '../identity';

const MAX_OPEN = 10;
const include = { user: true, booking: { include: { cohort: { include: { package: { include: { operator: true } } } } } } } satisfies Prisma.ComplaintInclude;
type Row = Prisma.ComplaintGetPayload<{ include: typeof include }>;

export const complaintNumber = (n: number) => `HC-${n.toString().padStart(4, '0')}`;

/** The end of the fifth working day from now, Monday to Friday. */
export function answerDue(now: Date): Date {
  let day = lagosDate(now);
  for (let left = COMPLAINT_WORKING_DAYS; left > 0; ) {
    day = addDays(day, 1);
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return endOfLagosDay(day);
}

/** Complaints: an answer within five working days, and one second look by an admin. */
@Injectable()
export class ComplaintsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ Traveller

  async listForTraveller(userId: string): Promise<ComplaintView[]> {
    const rows = await this.prisma.complaint.findMany({ where: { userId }, include, orderBy: { createdAt: 'desc' }, take: 50 });
    const names = await this.names(rows);
    return rows.map((r) => toView(r, names));
  }

  async create(userId: string, input: z.output<typeof complaintSchema>, now = new Date()): Promise<ComplaintView> {
    if (input.bookingId) {
      const b = await this.bookings.fileContext(input.bookingId);
      if (!b || !mayAct(b, userId)) throw new ApiError('VALIDATION_FAILED', 'That booking is not yours.', HttpStatus.BAD_REQUEST, { fields: { bookingId: ['Not your booking'] } });
    }
    if ((await this.prisma.complaint.count({ where: { userId, answeredAt: null } })) >= MAX_OPEN) throw new ApiError('RATE_LIMITED', 'You have 10 complaints waiting for an answer. Please add to one of those by message.', HttpStatus.TOO_MANY_REQUESTS);
    const row = await this.prisma.$transaction(async (tx) => {
      const c = await tx.complaint.create({ data: { userId, bookingId: input.bookingId ?? null, about: input.about, body: input.body, wanted: input.wanted || null, dueAt: answerDue(now), createdAt: now }, include });
      await this.audit.record(tx, { action: 'COMPLAINT_MADE', entityType: 'Complaint', entityId: c.id, after: { number: complaintNumber(c.number), about: c.about } });
      await this.outbox.write(tx, { eventType: 'complaint.made', aggregateType: 'Complaint', aggregateId: c.id, payload: { complaintId: c.id } });
      return c;
    });
    return toView(row, new Map());
  }

  /** "Not happy with the answer?" Once, and only an admin can answer it. */
  async askAgain(userId: string, id: string, reason: string | undefined, now = new Date()): Promise<ComplaintView> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.complaint.updateMany({ where: { id, userId, answeredAt: { not: null }, reviewAskedAt: null }, data: { reviewAskedAt: now, reviewReason: reason || null, dueAt: answerDue(now) } });
      if (!count) {
        if (!(await tx.complaint.count({ where: { id, userId } }))) throw ApiError.notFound('Complaint not found.');
        throw new ApiError('CONFLICT', 'An admin can look again once, after the first answer.', HttpStatus.CONFLICT);
      }
      await this.audit.record(tx, { action: 'COMPLAINT_REVIEW_ASKED', entityType: 'Complaint', entityId: id });
      await this.outbox.write(tx, { eventType: 'complaint.review_asked', aggregateType: 'Complaint', aggregateId: id, payload: { complaintId: id } });
    });
    return this.one(id);
  }

  // ------------------------------------------------------------ Staff

  /** Waiting ones first, soonest date at the top. */
  async listForStaff(staff: AuthUser, now = new Date()): Promise<StaffComplaintView[]> {
    const rows = (await this.prisma.complaint.findMany({ where: visibleTo(staff), include, orderBy: { dueAt: 'asc' }, take: 300 })).sort((a, b) => Number(!owed(a)) - Number(!owed(b)));
    const names = await this.names(rows);
    return rows.map((r) => toStaff(r, names, now));
  }

  async answer(staff: AuthUser, id: string, answer: string, now = new Date()): Promise<StaffComplaintView> {
    await this.prisma.$transaction(async (tx) => {
      const c = await tx.complaint.findFirst({ where: { id, ...visibleTo(staff) } });
      if (!c) throw ApiError.notFound('Complaint not found.');
      const again = !!c.reviewAskedAt;
      const { count } = again
        ? await tx.complaint.updateMany({ where: { id, reviewAnsweredAt: null }, data: { reviewAnswer: answer, reviewAnsweredById: staff.id, reviewAnsweredAt: now } })
        : await tx.complaint.updateMany({ where: { id, answeredAt: null }, data: { answer, answeredById: staff.id, answeredAt: now } });
      if (!count) throw new ApiError('CONFLICT', 'This complaint was already answered.', HttpStatus.CONFLICT);
      await this.audit.record(tx, { action: 'COMPLAINT_ANSWERED', entityType: 'Complaint', entityId: id, after: { review: again } });
      await this.outbox.write(tx, { eventType: 'complaint.answered', aggregateType: 'Complaint', aggregateId: id, payload: { complaintId: id } });
    });
    const row = await this.prisma.complaint.findUniqueOrThrow({ where: { id }, include });
    return toStaff(row, await this.names([row]), now);
  }

  // ------------------------------------------------------------ Helpers

  private async one(id: string): Promise<ComplaintView> {
    const row = await this.prisma.complaint.findUniqueOrThrow({ where: { id }, include });
    return toView(row, await this.names([row]));
  }

  private async names(rows: Row[]): Promise<Map<string, string>> {
    const ids = rows.flatMap((r) => [r.answeredById, r.reviewAnsweredById]).filter((x): x is string => !!x);
    const people = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true } });
    return new Map(people.map((p) => [p.id, p.firstName ?? 'Hajjly']));
  }
}

/**
 * Admins see all. Agents never see money cases or second looks, nor a complaint about Hajjly
 * from a traveller they look after: it may be about them.
 */
export const visibleTo = (staff: Pick<AuthUser, 'id' | 'role'>): Prisma.ComplaintWhereInput =>
  staff.role === 'ADMIN'
    ? {}
    : { about: { notIn: [...ADMIN_ONLY_COMPLAINTS] }, reviewAskedAt: null, NOT: { about: 'HAJJLY', booking: { is: { assignedAgentId: staff.id } } } };

const owed = (r: Row) => !r.answeredAt || (!!r.reviewAskedAt && !r.reviewAnsweredAt);

function toView(r: Row, names: Map<string, string>): ComplaintView {
  const said = (text: string | null, by: string | null, at: Date | null) => (text && at ? { text, by: (by && names.get(by)) || 'Hajjly', at: at.toISOString() } : null);
  return {
    id: r.id,
    number: complaintNumber(r.number),
    about: r.about as ComplaintAbout,
    body: r.body,
    wanted: r.wanted,
    state: !r.answeredAt ? 'OPEN' : !r.reviewAskedAt ? 'ANSWERED' : r.reviewAnsweredAt ? 'CLOSED' : 'REVIEW',
    answerBy: lagosDate(r.dueAt),
    answer: said(r.answer, r.answeredById, r.answeredAt),
    review: r.reviewAskedAt ? { reason: r.reviewReason, askedAt: r.reviewAskedAt.toISOString(), answer: said(r.reviewAnswer, r.reviewAnsweredById, r.reviewAnsweredAt) } : null,
    createdAt: r.createdAt.toISOString(),
  };
}

function toStaff(r: Row, names: Map<string, string>, now: Date): StaffComplaintView {
  return {
    ...toView(r, names),
    traveller: { id: r.userId, name: [r.user.firstName, r.user.lastName].filter(Boolean).join(' ') || '(no name)', email: r.user.email },
    booking: r.booking ? { id: r.booking.id, reference: r.booking.reference, cohortTitle: r.booking.cohort.title, operatorName: r.booking.cohort.package.operator.name } : null,
    late: owed(r) && r.dueAt < now,
  };
}
