import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { toMoney, transactionCharge, type createPaymentLinkSchema, type PaymentLinkState, type PaymentLinkView, type PaymentStart, type PublicPaymentLinkView } from '@hajjly/shared';
import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { ApiError } from '../../platform/http/api-error';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { actsFor, BookingsService, lagosDate } from '../booking';
import { PaymentsService, type ApplyOutcome } from './payments.service';

const MAX_OPEN_LINKS = 10;
const include = {
  payments: { where: { status: 'SUCCESS' }, take: 1 },
  booking: { include: { user: true, instalments: true, cohort: { include: { package: { include: { operator: true } } } } } },
} satisfies Prisma.PaymentLinkInclude;
type Row = Prisma.PaymentLinkGetPayload<{ include: typeof include }>;

/**
 * Lets family or friends make one dated payment on someone's plan. The link shows a first name,
 * the trip, the amount and a note, and stops working once paid, turned off or past its date.
 */
@Injectable()
export class PaymentLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ------------------------------------------------------------ Traveller

  async list(userId: string, bookingId: string): Promise<PaymentLinkView[]> {
    await this.bookings.getForUser(userId, bookingId); // not found unless it is theirs
    const rows = await this.prisma.paymentLink.findMany({ where: { bookingId, disabledAt: null }, include, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map((r) => this.view(r));
  }

  async create(userId: string, bookingId: string, input: z.output<typeof createPaymentLinkSchema>, now = new Date()): Promise<PaymentLinkView> {
    const id = await this.prisma.$transaction(async (tx) => {
      const b = await tx.booking.findFirst({ where: { id: bookingId, ...actsFor(userId) }, include: { instalments: true } });
      if (!b) throw ApiError.notFound('Booking not found.');
      const part = b.instalments.find((i) => i.id === input.instalmentId);
      if (b.status !== 'PAID' || b.operatorDecision === 'REJECTED') throw new ApiError('CONFLICT', 'Links are for seats that are confirmed.', HttpStatus.CONFLICT);
      if (!part || part.paidAt || part.dueAt <= now) throw new ApiError('CONFLICT', 'That payment can’t be paid by link. Pick another one.', HttpStatus.CONFLICT);
      if ((await tx.paymentLink.count({ where: { bookingId, disabledAt: null } })) >= MAX_OPEN_LINKS) throw new ApiError('CONFLICT', 'You have 10 links already. Turn one off first.', HttpStatus.CONFLICT);
      const link = await tx.paymentLink.create({ data: { token: randomBytes(18).toString('base64url'), bookingId, instalmentId: part.id, forName: input.forName, note: input.note || null } });
      await this.audit.record(tx, { action: 'PAYMENT_LINK_CREATED', entityType: 'Booking', entityId: bookingId, after: { linkId: link.id, instalmentId: part.id, amountMinor: part.amountMinor } });
      return link.id;
    });
    return this.view(await this.prisma.paymentLink.findUniqueOrThrow({ where: { id }, include }));
  }

  async turnOff(userId: string, linkId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const link = await tx.paymentLink.findFirst({ where: { id: linkId, booking: actsFor(userId) } });
      if (!link) throw ApiError.notFound('Link not found.');
      if (link.disabledAt) return;
      await tx.paymentLink.update({ where: { id: linkId }, data: { disabledAt: new Date() } });
      await this.audit.record(tx, { action: 'PAYMENT_LINK_TURNED_OFF', entityType: 'Booking', entityId: link.bookingId, after: { linkId } });
    });
  }

  // ------------------------------------------------------------ Anyone with the link

  async open(token: string): Promise<PublicPaymentLinkView> {
    const r = await this.byToken(token);
    const { cohort, user, currency } = r.booking;
    const { amountMinor, dueDate } = this.part(r);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    return {
      state: this.state(r),
      travellerFirstName: user.firstName ?? 'A traveller',
      forName: r.forName,
      note: r.note,
      amount: toMoney(amountMinor, currency),
      charge: toMoney(transactionCharge(amountMinor), currency),
      trip: { title: cohort.title, departureDate: iso(cohort.departureDate), returnDate: iso(cohort.returnDate), operatorName: cohort.package.operator.name },
      dueDate,
    };
  }

  async pay(token: string, payer: { name: string; email: string }): Promise<PaymentStart> {
    const r = await this.byToken(token);
    if (this.state(r) !== 'OPEN') throw new ApiError('CONFLICT', 'This link has stopped working, so nothing was charged.', HttpStatus.CONFLICT);
    return this.payments.initiateByLink(r, payer);
  }

  /** Back from checkout. Only a payment made through this very link can be looked up. */
  async verify(token: string, reference: string): Promise<{ outcome: ApplyOutcome; link: PublicPaymentLinkView }> {
    const r = await this.byToken(token);
    if (!(await this.prisma.payment.count({ where: { providerReference: reference, linkId: r.id } }))) throw ApiError.notFound('Payment not found.');
    const outcome = await this.payments.verifyByReference(reference);
    return { outcome, link: await this.open(token) };
  }

  // ------------------------------------------------------------ Helpers

  private async byToken(token: string): Promise<Row> {
    const r = /^[\w-]{24}$/.test(token) ? await this.prisma.paymentLink.findUnique({ where: { token }, include }) : null;
    if (!r) throw ApiError.notFound('We can’t find this link.');
    return r;
  }

  private part(r: Row): { amountMinor: bigint; dueDate: string } {
    const i = r.booking.instalments.find((x) => x.id === r.instalmentId);
    return { amountMinor: r.payments[0]?.amountMinor ?? i?.amountMinor ?? 0n, dueDate: i ? lagosDate(i.dueAt) : '' };
  }

  private state(r: Row, now = new Date()): PaymentLinkState {
    if (r.payments.length) return 'PAID';
    const i = r.booking.instalments.find((x) => x.id === r.instalmentId);
    return r.disabledAt || r.booking.status !== 'PAID' || r.booking.operatorDecision === 'REJECTED' || !i || i.paidAt || i.dueAt <= now ? 'CLOSED' : 'OPEN';
  }

  private view(r: Row): PaymentLinkView {
    const { amountMinor, dueDate } = this.part(r);
    return {
      id: r.id,
      url: `${this.config.WEB_ORIGIN.replace(/\/$/, '')}/pay/${r.token}`,
      forName: r.forName,
      note: r.note,
      amount: toMoney(amountMinor, r.booking.currency),
      dueDate,
      state: this.state(r),
      paidBy: r.payments[0]?.payerName ?? null,
    };
  }
}
