import { HttpStatus, Injectable } from '@nestjs/common';
import type { GroupChoice, GroupView, HelloView, TripView } from '@hajjly/shared';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService, type BookingFileContext } from '../booking';
import { CohortsService } from '../catalogue';
import { mayHandlePapers } from './documents.service';

const visaApproved = (b: BookingFileContext) => b.currentStage === 'VISA_APPROVED' || b.currentStage === 'READY_TO_TRAVEL';

/** The trip itself: details kept by an admin, the packing list, and meeting the group. */
@Injectable()
export class TripService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly cohorts: CohortsService,
    private readonly audit: AuditService,
  ) {}

  async trip(userId: string, bookingId: string): Promise<TripView> {
    const b = await this.paid(userId, bookingId);
    const [info, needs, hellos] = await Promise.all([
      this.cohorts.tripInfo(b.cohortId),
      this.prisma.travellerNeeds.findUnique({ where: { bookingId }, select: { room: true } }),
      this.prisma.groupHello.count({ where: { booking: { cohortId: b.cohortId, status: 'PAID' } } }),
    ]);
    const choice = b.groupChoice as GroupChoice | null;
    return { bookingId, info, packing: b.packing, room: needs?.room ?? null, visaApproved: visaApproved(b), group: { choice, hellos, ready: !!choice && visaApproved(b) } };
  }

  async setPacking(userId: string, bookingId: string, items: string[]): Promise<TripView> {
    await this.paid(userId, bookingId);
    await this.bookings.setPacking(bookingId, [...new Set(items)]);
    return this.trip(userId, bookingId);
  }

  // ------------------------------------------------------------ Group

  async group(userId: string, bookingId: string): Promise<GroupView> {
    const b = await this.paid(userId, bookingId);
    const choice = b.groupChoice as GroupChoice | null;
    return {
      hellos: await this.hellos(b.cohortId, bookingId),
      choice,
      hasWomensGroup: !!b.cohort.womensInviteUrl,
      visaApproved: visaApproved(b),
      inviteUrl: choice && visaApproved(b) ? await this.cohorts.groupInviteUrl(b.cohortId, choice) : null,
    };
  }

  /** First name, work and city only. */
  async sayHello(userId: string, bookingId: string, body: string): Promise<GroupView> {
    await this.paid(userId, bookingId);
    await this.prisma.$transaction(async (tx) => {
      await tx.groupHello.upsert({ where: { bookingId }, create: { bookingId, body }, update: { body } });
      await this.audit.record(tx, { action: 'GROUP_HELLO_POSTED', entityType: 'Booking', entityId: bookingId });
    });
    return this.group(userId, bookingId);
  }

  async takeHelloDown(userId: string, bookingId: string): Promise<GroupView> {
    await this.paid(userId, bookingId);
    await this.prisma.groupHello.deleteMany({ where: { bookingId } });
    return this.group(userId, bookingId);
  }

  /** Joining a WhatsApp group shows your number to everyone in it, so it waits for a yes, which is recorded. */
  async chooseGroup(userId: string, bookingId: string, choice: GroupChoice | null): Promise<GroupView> {
    const b = await this.paid(userId, bookingId);
    if (choice === 'WOMEN' && !b.cohort.womensInviteUrl) throw new ApiError('CONFLICT', 'This cohort has no women’s group yet.', HttpStatus.CONFLICT);
    await this.prisma.$transaction(async (tx) => {
      await this.bookings.setGroupChoice(tx, bookingId, choice);
      await this.audit.record(tx, { action: choice ? 'GROUP_NUMBER_SHARED' : 'GROUP_NUMBER_WITHDRAWN', entityType: 'Booking', entityId: bookingId, after: { choice } });
    });
    return this.group(userId, bookingId);
  }

  // ------------------------------------------------------------ Staff

  staffHellos(cohortId: string): Promise<HelloView[]> {
    return this.hellos(cohortId);
  }

  async removeHello(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const hello = await tx.groupHello.findUnique({ where: { id } });
      if (!hello) throw ApiError.notFound('Message not found.');
      await tx.groupHello.delete({ where: { id } });
      await this.audit.record(tx, { action: 'GROUP_HELLO_REMOVED', entityType: 'Booking', entityId: hello.bookingId, before: { body: hello.body } });
    });
  }

  // ------------------------------------------------------------ Helpers

  private async hellos(cohortId: string, mine?: string): Promise<HelloView[]> {
    const rows = await this.bookings.paidWithHellos(cohortId);
    return rows
      .map((r) => ({ id: r.hello!.id, name: r.user.firstName ?? 'A traveller', work: [r.user.profession, r.user.city].filter(Boolean).join(', '), body: r.hello!.body, mine: r.id === mine }))
      .sort((a, b) => Number(b.mine) - Number(a.mine));
  }

  private async paid(userId: string, bookingId: string): Promise<BookingFileContext> {
    const b = await this.bookings.fileContext(bookingId);
    if (!b || !mayHandlePapers(b, userId)) throw ApiError.notFound('Booking not found.');
    if (b.status !== 'PAID' || b.operatorDecision === 'REJECTED') throw new ApiError('CONFLICT', 'Trip details open once your seat is confirmed.', HttpStatus.CONFLICT);
    return b;
  }
}
