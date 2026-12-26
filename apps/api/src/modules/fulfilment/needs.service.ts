import { HttpStatus, Injectable } from '@nestjs/common';
import type { TravellerNeeds } from '@prisma/client';
import type { needsReplySchema, needsSchema, NeedsData, NeedsView } from '@hajjly/shared';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { FieldCipher } from '../../platform/crypto/field-cipher';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { BookingsService } from '../booking';
import type { AuthUser } from '../identity';
import { canSeeBooking, mayHandlePapers, RETENTION_DAYS } from './documents.service';

/**
 * Support and room wishes. They can say a lot about someone's health, so they are encrypted,
 * seen only by the operator running the trip and Hajjly staff, never put in an email or the
 * audit log, and deleted 90 days after the trip or as soon as the traveller takes them back.
 */
@Injectable()
export class NeedsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async forTraveller(userId: string, bookingId: string): Promise<NeedsView> {
    await this.own(userId, bookingId);
    return this.view(bookingId);
  }

  async save(userId: string, bookingId: string, input: z.output<typeof needsSchema>): Promise<NeedsView> {
    const b = await this.own(userId, bookingId);
    if (b.status !== 'PAID') throw new ApiError('CONFLICT', 'You can tell us what you need once your seat is confirmed.', HttpStatus.CONFLICT);
    const { agreed, ...needs } = input;
    const data = this.cipher.encrypt(JSON.stringify(needs));
    await this.prisma.$transaction(async (tx) => {
      // A new answer needs a new reply.
      const cleared = { reply: null, arranged: false, repliedAt: null, repliedById: null };
      await tx.travellerNeeds.upsert({ where: { bookingId }, create: { bookingId, data }, update: { data, ...cleared } });
      await this.audit.record(tx, { action: 'NEEDS_SAVED', entityType: 'Booking', entityId: bookingId, after: { agreedToShare: agreed } });
      await this.outbox.write(tx, { eventType: 'needs.saved', aggregateType: 'Booking', aggregateId: bookingId, payload: { bookingId } });
    });
    return this.view(bookingId);
  }

  async takeBack(userId: string, bookingId: string): Promise<void> {
    await this.own(userId, bookingId);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.travellerNeeds.deleteMany({ where: { bookingId } });
      if (count) await this.audit.record(tx, { action: 'NEEDS_TAKEN_BACK', entityType: 'Booking', entityId: bookingId });
    });
  }

  // ------------------------------------------------------------ Operator and staff

  async forViewer(user: AuthUser, bookingId: string): Promise<NeedsView> {
    await this.visible(user, bookingId);
    const view = await this.view(bookingId);
    if (view.needs) await this.prisma.$transaction((tx) => this.audit.record(tx, { action: 'NEEDS_VIEWED', entityType: 'Booking', entityId: bookingId, after: { viewerRole: user.role } }));
    return view;
  }

  async reply(user: AuthUser, bookingId: string, input: z.output<typeof needsReplySchema>, now = new Date()): Promise<NeedsView> {
    await this.visible(user, bookingId);
    await this.prisma.$transaction(async (tx) => {
      if (!(await tx.travellerNeeds.count({ where: { bookingId } }))) throw new ApiError('CONFLICT', 'This traveller hasn’t asked for anything.', HttpStatus.CONFLICT);
      await tx.travellerNeeds.update({ where: { bookingId }, data: { reply: this.cipher.encrypt(input.text), ...(input.room === undefined ? {} : { room: input.room || null }), arranged: input.arranged, repliedAt: now, repliedById: user.id } });
      await this.audit.record(tx, { action: 'NEEDS_ANSWERED', entityType: 'Booking', entityId: bookingId, after: { arranged: input.arranged } });
      await this.outbox.write(tx, { eventType: 'needs.replied', aggregateType: 'Booking', aggregateId: bookingId, payload: { bookingId } });
    });
    return this.view(bookingId);
  }

  // ------------------------------------------------------------ Worker

  /** A move takes the requests along; the new operator has to answer them again. */
  async followMove(fromBookingId: string, toBookingId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (await tx.travellerNeeds.count({ where: { bookingId: toBookingId } })) return;
      await tx.travellerNeeds.updateMany({ where: { bookingId: fromBookingId }, data: { bookingId: toBookingId, reply: null, room: null, arranged: false, repliedAt: null, repliedById: null } });
    });
  }

  /** Needs and group hellos, 90 days after the trip was due back. */
  async purge(now = new Date()): Promise<number> {
    const old = { booking: { cohort: { returnDate: { lt: new Date(now.getTime() - RETENTION_DAYS * 86_400_000) } } } };
    const [needs, hellos] = await this.prisma.$transaction([this.prisma.travellerNeeds.deleteMany({ where: old }), this.prisma.groupHello.deleteMany({ where: old })]);
    return needs.count + hellos.count;
  }

  // ------------------------------------------------------------ Helpers

  private async view(bookingId: string): Promise<NeedsView> {
    const r: TravellerNeeds | null = await this.prisma.travellerNeeds.findUnique({ where: { bookingId } });
    if (!r) return { needs: null, reply: null };
    return {
      needs: { ...(JSON.parse(this.cipher.decrypt(r.data)) as NeedsData), savedAt: r.updatedAt.toISOString() },
      reply: r.reply && r.repliedAt ? { text: this.cipher.decrypt(r.reply), room: r.room, arranged: r.arranged, at: r.repliedAt.toISOString() } : null,
    };
  }

  private async own(userId: string, bookingId: string) {
    const b = await this.bookings.fileContext(bookingId);
    if (!b || !mayHandlePapers(b, userId)) throw ApiError.notFound('Booking not found.');
    return b;
  }

  private async visible(user: AuthUser, bookingId: string): Promise<void> {
    const b = await this.bookings.fileContext(bookingId);
    if (!b || user.role === 'TRAVELLER' || !canSeeBooking(user, b)) throw ApiError.notFound('Booking not found.');
  }
}
