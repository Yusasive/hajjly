import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { addFamilySchema } from '@hajjly/shared';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingStateMachine } from './booking.state-machine';
import { BookingsService, snapshotOf } from './bookings.service';

const MAX_FAMILY = 6;

/**
 * Family members travel on their own booking, looked after by the traveller who added them.
 * They join the same cohort without the community application, but staff still confirm the
 * seat, which then holds like any other. Someone with an email address can sign in and take over.
 */
@Injectable()
export class FamilyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly states: BookingStateMachine,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async add(userId: string, bookingId: string, input: z.output<typeof addFamilySchema>, now = new Date()): Promise<string> {
    const id = await this.prisma.$transaction(async (tx) => {
      const mine = await this.states.lock(tx, bookingId);
      if (mine.userId !== userId) throw ApiError.notFound('Booking not found.');
      if (mine.status !== 'PAID' || mine.operatorDecision === 'REJECTED') throw new ApiError('CONFLICT', 'Confirm your own seat first, then add your family.', HttpStatus.CONFLICT);
      const me = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (input.email && input.email === me.email) throw new ApiError('VALIDATION_FAILED', 'That is your own email address.', HttpStatus.BAD_REQUEST, { fields: { email: ['That is your own email address.'] } });
      const cohort = await tx.cohort.findUniqueOrThrow({ where: { id: mine.cohortId }, include: { package: true } });
      if (cohort.status !== 'OPEN' || cohort.paymentDeadline <= now || cohort.seatsTaken >= cohort.capacity) {
        throw new ApiError('COHORT_FULL', 'There is no free seat in your cohort right now.', HttpStatus.CONFLICT);
      }
      const count = await tx.booking.count({ where: { managerId: userId, cohortId: cohort.id, status: { in: ['PENDING_APPROVAL', 'HELD', 'PAID'] } } });
      if (count >= MAX_FAMILY) throw new ApiError('CONFLICT', `You can add up to ${MAX_FAMILY} people. Message us if your family is bigger.`, HttpStatus.CONFLICT);

      // No email on the account itself: that address is only trusted once its owner verifies it.
      const person = await tx.user.create({ data: { firstName: input.firstName, lastName: input.lastName } });
      const name = `${input.firstName} ${input.lastName}`;
      const answers = { profession: `Family of ${[me.firstName, me.lastName].filter(Boolean).join(' ')}`, motivation: `Added as family (${input.relation.toLowerCase()}) on booking ${mine.reference}. No community application is needed.` };
      const application = await tx.application.create({ data: { cohortId: cohort.id, userId: person.id, answers: answers as Prisma.InputJsonValue } });
      const booking = await tx.booking.create({
        data: {
          reference: await this.bookings.nextReference(tx, now),
          userId: person.id,
          cohortId: cohort.id,
          applicationId: application.id,
          status: 'PENDING_APPROVAL',
          ...snapshotOf(cohort.package),
          managerId: userId,
          claimEmail: input.email || null,
          relation: input.relation,
          keepTogether: mine.keepTogether,
        },
      });
      await this.audit.record(tx, { action: 'FAMILY_ADDED', entityType: 'Booking', entityId: booking.id, after: { managerId: userId, relation: input.relation, name, agreed: true } });
      await this.outbox.write(tx, { eventType: 'application.submitted', aggregateType: 'Application', aggregateId: application.id, payload: { applicationId: application.id, bookingId: booking.id, userId: person.id, cohortId: cohort.id } });
      return booking.id;
    });
    return id;
  }

  /** One answer for the whole family. */
  async setKeepTogether(userId: string, bookingId: string, keepTogether: boolean): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const mine = await this.states.lock(tx, bookingId);
      if (mine.userId !== userId) throw ApiError.notFound('Booking not found.');
      await tx.booking.updateMany({ where: { OR: [{ id: bookingId }, { managerId: userId }] }, data: { keepTogether } });
      await this.audit.record(tx, { action: 'FAMILY_KEEP_TOGETHER', entityType: 'Booking', entityId: bookingId, after: { keepTogether } });
    });
  }
}
