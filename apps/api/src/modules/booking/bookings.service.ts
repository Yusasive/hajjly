import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Application, type Booking, type Cohort, type Operator, type Package } from '@prisma/client';
import {
  CONSENT_VERSIONS,
  nextActionFor,
  toMoney,
  type ApplicationStatus,
  type BookingStatus,
  type BookingView,
  type CohortBookingRow,
  type CommunityApplication,
  type RefundRule,
} from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { CohortSeats } from '../catalogue';
import { ApplicationStateMachine } from './application.state-machine';
import { BookingStateMachine, holdExpiry } from './booking.state-machine';

type CohortWithPackage = Cohort & { package: Package & { operator: Operator } };
type FullBooking = Booking & { cohort: CohortWithPackage; application: Application | null };

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** Price, fee, refund schedule and terms version as they are now (TRD 6.1 step 2). */
export function snapshotOf(pkg: Package) {
  return {
    packagePriceMinor: pkg.priceMinor,
    serviceFeeMinor: pkg.serviceFeeMinor,
    totalMinor: pkg.priceMinor + pkg.serviceFeeMinor,
    currency: pkg.currency,
    refundScheduleSnapshot: pkg.refundSchedule as Prisma.InputJsonValue,
    termsVersion: pkg.version,
  };
}

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly seats: CohortSeats,
    private readonly states: BookingStateMachine,
    private readonly applications: ApplicationStateMachine,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ Traveller

  /** T-05: reserve a seat in an Open cohort, creating a time-limited hold. */
  async reserve(userId: string, cohortId: string): Promise<BookingView> {
    await this.assertReadyToBook(userId);
    const cohort = await this.prisma.cohort.findUnique({ where: { id: cohortId }, select: { access: true, status: true } });
    if (!cohort || cohort.status === 'DRAFT') throw ApiError.notFound('Cohort not found.');
    if (cohort.access !== 'OPEN') throw new ApiError('CONFLICT', 'This cohort takes a short application instead of direct reservations.', HttpStatus.CONFLICT);

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const seat = await this.seats.claim(tx, cohortId);
        const pkg = await this.packageOf(tx, cohortId);
        const now = new Date();
        const booking = await tx.booking.create({
          data: {
            reference: await this.nextReference(tx, now),
            userId,
            cohortId,
            status: 'HELD',
            ...snapshotOf(pkg),
            holdExpiresAt: holdExpiry(now, seat.holdHours, seat.paymentDeadline),
          },
        });
        await this.audit.record(tx, { action: 'BOOKING_HELD', entityType: 'Booking', entityId: booking.id, after: { cohortId, holdExpiresAt: booking.holdExpiresAt, totalMinor: booking.totalMinor, termsVersion: booking.termsVersion } });
        await this.outbox.write(tx, {
          eventType: 'booking.held',
          aggregateType: 'Booking',
          aggregateId: booking.id,
          payload: { bookingId: booking.id, userId, cohortId, from: null, to: 'HELD', holdExpiresAt: booking.holdExpiresAt!.toISOString() },
        });
        return booking.id;
      });
      return this.getForUser(userId, id);
    } catch (err) {
      if (isUniqueViolation(err)) throw await this.alreadyBooked(userId, cohortId);
      throw err;
    }
  }

  /** T-06: apply to a community cohort. Creates the application and a PENDING_APPROVAL booking. */
  async apply(userId: string, cohortId: string, answers: CommunityApplication): Promise<BookingView> {
    await this.assertReadyToBook(userId);
    const cohort = await this.prisma.cohort.findUnique({ where: { id: cohortId } });
    if (!cohort || cohort.status === 'DRAFT') throw ApiError.notFound('Cohort not found.');
    if (cohort.access !== 'APPLICATION') throw new ApiError('CONFLICT', 'This cohort takes direct reservations, no application needed.', HttpStatus.CONFLICT);
    const now = new Date();
    const deadline = cohort.applicationDeadline ?? cohort.paymentDeadline;
    if (!['OPEN', 'FULL'].includes(cohort.status) || deadline <= now) {
      throw new ApiError('COHORT_CLOSED', 'Applications for this cohort have closed.', HttpStatus.CONFLICT);
    }

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const application = await tx.application.create({ data: { cohortId, userId, answers: answers as Prisma.InputJsonValue } });
        const pkg = await this.packageOf(tx, cohortId);
        const booking = await tx.booking.create({
          data: { reference: await this.nextReference(tx, now), userId, cohortId, applicationId: application.id, status: 'PENDING_APPROVAL', ...snapshotOf(pkg) },
        });
        await this.audit.record(tx, { action: 'APPLICATION_SUBMITTED', entityType: 'Application', entityId: application.id, after: { cohortId, bookingId: booking.id } });
        await this.outbox.write(tx, { eventType: 'application.submitted', aggregateType: 'Application', aggregateId: application.id, payload: { applicationId: application.id, bookingId: booking.id, userId, cohortId } });
        return booking.id;
      });
      return this.getForUser(userId, id);
    } catch (err) {
      if (isUniqueViolation(err)) throw await this.alreadyBooked(userId, cohortId);
      throw err;
    }
  }

  async listForUser(userId: string): Promise<BookingView[]> {
    const rows = await this.prisma.booking.findMany({ where: { userId }, include: fullInclude, orderBy: { createdAt: 'desc' } });
    return rows.map(toView);
  }

  /** Another traveller's booking is reported as not found (no ID probing). */
  async getForUser(userId: string, bookingId: string): Promise<BookingView> {
    const row = await this.prisma.booking.findFirst({ where: { id: bookingId, userId }, include: fullInclude });
    if (!row) throw ApiError.notFound('Booking not found.');
    return toView(row);
  }

  /** Traveller cancels a held seat or withdraws an application. Paid bookings go through support (T-12 is P1). */
  async cancelForUser(userId: string, bookingId: string, reason?: string): Promise<BookingView> {
    await this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (booking.userId !== userId) throw ApiError.notFound('Booking not found.');
      if (booking.status === 'PAID') {
        throw new ApiError('CONFLICT', 'Paid bookings are cancelled by Hajjly so the right refund applies. Please contact support.', HttpStatus.CONFLICT);
      }
      if (booking.status === 'PENDING_APPROVAL' && booking.applicationId) {
        await this.applications.transition(tx, booking.applicationId, 'WITHDRAWN');
      }
      await this.states.transition(tx, bookingId, 'CANCELLED', { reason: reason ? `TRAVELLER: ${reason}` : 'TRAVELLER_CANCELLED' });
    });
    return this.getForUser(userId, bookingId);
  }

  // ------------------------------------------------------------ System (P-03)

  /**
   * Expires a hold if it is still HELD and past its expiry. Safe to call any
   * number of times from the delayed job and the sweeper. Returns true if it expired.
   */
  async expireHold(bookingId: string, now = new Date()): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (booking.status !== 'HELD' || !booking.holdExpiresAt || booking.holdExpiresAt > now) return false;
      await this.states.transition(tx, bookingId, 'EXPIRED', { now });
      return true;
    });
  }

  /**
   * Records that a "payment due soon" reminder is due, if the hold it was
   * scheduled for is still the current one. Notifications (M6) send it.
   */
  async recordHoldReminder(bookingId: string, hoursLeft: number, scheduledFor: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const booking = await this.states.lock(tx, bookingId);
      if (booking.status !== 'HELD' || booking.holdExpiresAt?.toISOString() !== scheduledFor) return false;
      await this.outbox.write(tx, {
        eventType: 'booking.hold_reminder',
        aggregateType: 'Booking',
        aggregateId: bookingId,
        payload: { bookingId, userId: booking.userId, cohortId: booking.cohortId, hoursLeft, holdExpiresAt: scheduledFor },
      });
      return true;
    });
  }

  /** IDs of holds past expiry, oldest first. Used by the sweeper. */
  async overdueHolds(limit: number): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Booking" WHERE status = 'HELD' AND "holdExpiresAt" < now() ORDER BY "holdExpiresAt" LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }

  // ------------------------------------------------------------ Staff

  async listForCohort(cohortId: string): Promise<CohortBookingRow[]> {
    const rows = await this.prisma.booking.findMany({ where: { cohortId }, include: { user: true }, orderBy: { createdAt: 'asc' } });
    return rows.map((b) => ({
      id: b.id,
      reference: b.reference,
      status: b.status as BookingStatus,
      traveller: { id: b.userId, name: [b.user.firstName, b.user.lastName].filter(Boolean).join(' ') || '(no name yet)', email: b.user.email, phone: b.user.phone },
      holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
      createdAt: b.createdAt.toISOString(),
    }));
  }

  // ------------------------------------------------------------ Helpers

  /** Travellers book only after completing their profile and accepting the privacy notice. */
  private async assertReadyToBook(userId: string): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { consents: { where: { type: 'PRIVACY_NOTICE' }, orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    const privacy = user.consents[0];
    if (!user.onboardedAt || !privacy?.granted || privacy.version !== CONSENT_VERSIONS.PRIVACY_NOTICE) {
      throw new ApiError('PRECONDITION_FAILED', 'Complete your profile and accept the privacy notice before booking.', HttpStatus.UNPROCESSABLE_ENTITY, { next: '/onboarding' });
    }
  }

  private async packageOf(tx: Tx, cohortId: string): Promise<Package> {
    const cohort = await tx.cohort.findUniqueOrThrow({ where: { id: cohortId }, include: { package: true } });
    return cohort.package;
  }

  /** HJL-2027-000123 */
  private async nextReference(tx: Tx, now: Date): Promise<string> {
    const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('booking_reference_seq') AS n`;
    return `HJL-${now.getUTCFullYear()}-${row!.n.toString().padStart(6, '0')}`;
  }

  private async alreadyBooked(userId: string, cohortId: string): Promise<ApiError> {
    const existing = await this.prisma.booking.findFirst({ where: { userId, cohortId, status: { in: ['PENDING_APPROVAL', 'HELD', 'PAID'] } }, select: { id: true } });
    return new ApiError('ALREADY_BOOKED', 'You already have a booking or application for this cohort.', HttpStatus.CONFLICT, { bookingId: existing?.id });
  }
}

export const fullInclude = { cohort: { include: { package: { include: { operator: true } } } }, application: true } satisfies Prisma.BookingInclude;

export function toView(b: FullBooking): BookingView {
  const status = b.status as BookingStatus;
  const appStatus = b.application?.status as ApplicationStatus | undefined;
  return {
    id: b.id,
    reference: b.reference,
    status,
    cohort: {
      id: b.cohort.id,
      slug: b.cohort.slug,
      title: b.cohort.title,
      departureDate: b.cohort.departureDate.toISOString().slice(0, 10),
      returnDate: b.cohort.returnDate.toISOString().slice(0, 10),
      operatorName: b.cohort.package.operator.name,
      access: b.cohort.access,
    },
    price: { packagePrice: toMoney(b.packagePriceMinor, b.currency), serviceFee: toMoney(b.serviceFeeMinor, b.currency), total: toMoney(b.totalMinor, b.currency) },
    refundSchedule: b.refundScheduleSnapshot as unknown as RefundRule[],
    termsVersion: b.termsVersion,
    holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
    paidAt: b.paidAt?.toISOString() ?? null,
    cancelledAt: b.cancelledAt?.toISOString() ?? null,
    cancelReason: b.cancelReason,
    application: b.application ? { id: b.application.id, status: appStatus!, reviewNote: b.application.status === 'DECLINED' ? b.application.reviewNote : null } : null,
    createdAt: b.createdAt.toISOString(),
    nextAction: nextActionFor(status, b.holdExpiresAt?.toISOString() ?? null, appStatus),
  };
}
