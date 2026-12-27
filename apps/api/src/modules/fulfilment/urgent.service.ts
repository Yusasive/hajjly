import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type UrgentCase } from '@prisma/client';
import type { operatorUrgentSchema, urgentHelpSchema, UrgentCaseView, UrgentHelpView, UrgentKind } from '@hajjly/shared';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { FieldCipher } from '../../platform/crypto/field-cipher';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { addDays, BookingsService, lagosDate } from '../booking';
import type { AuthUser } from '../identity';
import { canSeeBooking, mayHandlePapers } from './documents.service';

const include = { booking: { include: { user: true, needs: { select: { room: true } }, cohort: { include: { package: true } } } } } satisfies Prisma.UrgentCaseInclude;
type Row = Prisma.UrgentCaseGetPayload<{ include: typeof include }>;

/**
 * "Get help now", from the day before the flight to the day after. The people running the trip
 * and everyone on duty at Hajjly are told at once; what happened stays out of emails and texts.
 */
@Injectable()
export class UrgentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------ Traveller

  /** The phone keeps trying until this answers, so the same request can arrive more than once. */
  async ask(userId: string, bookingId: string, input: z.output<typeof urgentHelpSchema>, now = new Date()): Promise<UrgentHelpView> {
    const b = await this.own(userId, bookingId);
    const again = await this.prisma.urgentCase.findUnique({ where: { requestId: input.requestId } });
    if (again) {
      if (again.bookingId !== bookingId) throw new ApiError('CONFLICT', 'That request was already sent.', HttpStatus.CONFLICT);
      return this.mine(again);
    }
    const today = lagosDate(now);
    const day = (d: Date, n: number) => addDays(d.toISOString().slice(0, 10), n);
    if (b.status !== 'PAID' || today < day(b.cohort.departureDate, -1) || today > day(b.cohort.returnDate, 1)) {
      throw new ApiError('CONFLICT', 'This is for people on their trip. Send us a message instead.', HttpStatus.CONFLICT);
    }
    const asked = new Date(input.askedAt);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const c = await tx.urgentCase.create({
          data: { requestId: input.requestId, bookingId, kind: input.kind, where: this.cipher.encrypt(input.where), wantsWoman: input.wantsWoman, askedAt: asked < now ? asked : now },
        });
        await this.audit.record(tx, { action: 'URGENT_HELP_ASKED', entityType: 'Booking', entityId: bookingId, after: { caseId: c.id } });
        await this.outbox.write(tx, { eventType: 'urgent.asked', aggregateType: 'UrgentCase', aggregateId: c.id, payload: { caseId: c.id, bookingId } });
        return c;
      });
      return await this.mine(row);
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      return this.mine(await this.prisma.urgentCase.findUniqueOrThrow({ where: { requestId: input.requestId } }));
    }
  }

  async latest(userId: string, bookingId: string): Promise<{ help: UrgentHelpView | null }> {
    await this.own(userId, bookingId);
    const row = await this.prisma.urgentCase.findFirst({ where: { bookingId }, orderBy: { createdAt: 'desc' } });
    return { help: row ? await this.mine(row) : null };
  }

  // ------------------------------------------------------------ Operator and staff

  /** Open cases first, the longest waiting at the top. Operators see their own trips. */
  async list(user: AuthUser): Promise<UrgentCaseView[]> {
    if (user.role === 'OPERATOR' && !user.operatorId) return [];
    const rows = await this.prisma.urgentCase.findMany({
      where: user.role === 'OPERATOR' ? { booking: { status: 'PAID', cohort: { package: { operatorId: user.operatorId! } } } } : {},
      include,
      orderBy: [{ closedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'asc' }],
      take: 100,
    });
    const names = await this.names(rows.map((r) => r.takenById));
    return rows.map((r) => this.full(r, names));
  }

  /** Whoever takes it is the one who calls. Taking over from a colleague is allowed. */
  async take(user: AuthUser, id: string, now = new Date()): Promise<UrgentCaseView> {
    return this.change(user, id, 'URGENT_HELP_TAKEN', { takenById: user.id, takenAt: now }, 'urgent.taken');
  }

  async close(user: AuthUser, id: string, note: string, now = new Date()): Promise<UrgentCaseView> {
    return this.change(user, id, 'URGENT_HELP_CLOSED', { closedById: user.id, closedAt: now, closeNote: this.cipher.encrypt(note) });
  }

  /** Guide or operator opens an urgent case on behalf of a paid traveller in their cohort (Artboard 23). */
  async askByOperator(user: AuthUser, input: z.output<typeof operatorUrgentSchema>, now = new Date()): Promise<UrgentCaseView> {
    const b = await this.bookings.fileContext(input.bookingId);
    if (!b || !canSeeBooking(user, b)) throw ApiError.notFound('Booking not found.');
    const again = await this.prisma.urgentCase.findUnique({ where: { requestId: input.requestId }, include });
    if (again) {
      if (again.bookingId !== input.bookingId) throw new ApiError('CONFLICT', 'This request ID was already used for a different booking.', HttpStatus.CONFLICT);
      return this.full(again, await this.names([again.takenById]));
    }
    const asked = input.askedAt ? new Date(input.askedAt) : now;
    const row = await this.prisma.$transaction(async (tx) => {
      const c = await tx.urgentCase.create({
        data: {
          requestId: input.requestId,
          bookingId: input.bookingId,
          kind: input.kind,
          where: this.cipher.encrypt(input.where),
          wantsWoman: input.wantsWoman,
          askedAt: asked < now ? asked : now,
          takenById: user.id,
          takenAt: now,
        },
        include,
      });
      await this.audit.record(tx, { action: 'URGENT_HELP_ASKED', entityType: 'Booking', entityId: input.bookingId, after: { caseId: c.id, openedByOperator: true } });
      await this.outbox.write(tx, { eventType: 'urgent.asked', aggregateType: 'UrgentCase', aggregateId: c.id, payload: { caseId: c.id, bookingId: input.bookingId } });
      return c;
    });
    return this.full(row, await this.names([row.takenById]));
  }

  // ------------------------------------------------------------ Helpers

  private async change(user: AuthUser, id: string, action: string, data: Prisma.UrgentCaseUncheckedUpdateManyInput, event?: string): Promise<UrgentCaseView> {
    const found = await this.prisma.urgentCase.findUnique({ where: { id } });
    const b = found && (await this.bookings.fileContext(found.bookingId));
    if (!found || !b || !canSeeBooking(user, b)) throw ApiError.notFound('Request not found.');
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.urgentCase.updateMany({ where: { id, closedAt: null }, data });
      if (!count) throw new ApiError('CONFLICT', 'This request is already closed.', HttpStatus.CONFLICT);
      await this.audit.record(tx, { action, entityType: 'Booking', entityId: found.bookingId, after: { caseId: id } });
      if (event) await this.outbox.write(tx, { eventType: event, aggregateType: 'UrgentCase', aggregateId: id, payload: { caseId: id, bookingId: found.bookingId, staffId: user.id } });
    });
    const row = await this.prisma.urgentCase.findUniqueOrThrow({ where: { id }, include });
    return this.full(row, await this.names([row.takenById]));
  }

  private async names(ids: (string | null)[]): Promise<Map<string, string>> {
    const people = await this.prisma.user.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, firstName: true } });
    return new Map(people.map((p) => [p.id, p.firstName ?? 'Hajjly']));
  }

  private async mine(r: UrgentCase): Promise<UrgentHelpView> {
    return this.brief(r, await this.names([r.takenById]));
  }

  private brief(r: UrgentCase, names: Map<string, string>): UrgentHelpView {
    return { id: r.id, kind: r.kind as UrgentKind, where: this.cipher.decrypt(r.where), wantsWoman: r.wantsWoman, askedAt: r.askedAt.toISOString(), takenBy: r.takenById ? (names.get(r.takenById) ?? 'Hajjly') : null, closedAt: r.closedAt?.toISOString() ?? null };
  }

  private full(r: Row, names: Map<string, string>): UrgentCaseView {
    const { user, cohort, needs, reference } = r.booking;
    return {
      ...this.brief(r, names),
      receivedAt: r.createdAt.toISOString(),
      bookingId: r.bookingId,
      bookingReference: reference,
      cohortTitle: cohort.title,
      room: needs?.room ?? null,
      traveller: { name: [user.firstName, user.lastName].filter(Boolean).join(' ') || 'Traveller', phone: user.phone, whatsapp: user.whatsapp },
      closeNote: r.closeNote ? this.cipher.decrypt(r.closeNote) : null,
    };
  }

  private async own(userId: string, bookingId: string) {
    const b = await this.bookings.fileContext(bookingId);
    if (!b || !mayHandlePapers(b, userId)) throw ApiError.notFound('Booking not found.');
    return b;
  }
}
