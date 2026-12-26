import { Inject, Injectable, Logger } from '@nestjs/common';
import { formatMoney, type ReceiptLink } from '@hajjly/shared';
import { EMAIL_PROVIDER, type EmailProvider } from '../../../integrations/email/email.provider';
import { renderHajjlyEmail } from '../../../integrations/email/email-template';
import { FILE_STORAGE, type FileStorage } from '../../../integrations/storage/file-storage';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { BookingsService, lagosDate, mayAct, paidTowards } from '../../booking';
import { renderReceiptPdf } from './receipt-pdf';

const LINK_TTL_SECONDS = 60;

/** TRD 7.4: on PAID, render the receipt PDF, store it in S3 and email it. */
@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    @Inject(FILE_STORAGE) private readonly files: FileStorage,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Idempotent: a payment that already has a receipt file is skipped. Returns the S3 key. */
  async generate(paymentId: string): Promise<string | null> {
    const p = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { booking: { include: { user: true, instalments: { orderBy: { sequence: 'asc' } }, cohort: { include: { package: { include: { operator: true } } } } } } },
    });
    if (!p || p.status !== 'SUCCESS' || !p.receiptNumber) return null;
    if (p.receiptFileKey) return p.receiptFileKey;

    const b = p.booking;
    // As things stood after this payment, even if the receipt is made later.
    const upTo = b.instalments.filter((i) => i.paidAt && i.paidAt <= (p.paidAt ?? p.updatedAt));
    const paidMinor = b.instalments.length ? paidTowards(b, upTo).amount : b.totalMinor;
    const leftMinor = b.totalMinor > paidMinor ? b.totalMinor - paidMinor : 0n;
    const first = b.carriedMinor === 0n && !b.instalments.some((i) => i.paidAt && i.paymentId !== p.id && i.paidAt < (p.paidAt ?? p.updatedAt));
    const next = b.instalments.find((i) => !upTo.includes(i));
    const pdf = await renderReceiptPdf({
      receiptNumber: p.receiptNumber,
      paidAt: p.paidAt ?? p.updatedAt,
      travellerName: [b.user.firstName, b.user.lastName].filter(Boolean).join(' ') || 'Traveller',
      payerName: p.payerName,
      bookingReference: b.reference,
      cohortTitle: b.cohort.title,
      departureDate: b.cohort.departureDate.toISOString().slice(0, 10),
      returnDate: b.cohort.returnDate.toISOString().slice(0, 10),
      operatorName: b.cohort.package.operator.name,
      operatorLicence: b.cohort.package.operator.licenceNumber,
      packagePriceMinor: b.packagePriceMinor,
      serviceFeeMinor: b.serviceFeeMinor,
      bookingTotalMinor: b.totalMinor,
      amountMinor: p.amountMinor,
      chargeMinor: p.chargeMinor,
      paidMinor,
      leftMinor,
      currency: p.currency,
      method: p.method === 'PAYSTACK' ? 'Paystack' : 'Bank transfer to operator',
      providerReference: p.providerReference,
      termsVersion: b.termsVersion,
    });

    const key = `receipts/${b.id}/${p.receiptNumber}.pdf`;
    await this.files.put('receipts', key, pdf, 'application/pdf');
    // Conditional: if two workers raced, only one records the key (both wrote the same object).
    const updated = await this.prisma.payment.updateMany({ where: { id: p.id, receiptFileKey: null }, data: { receiptFileKey: key } });

    // Family without an email address: whoever looks after their seat gets the receipt.
    const manager = !p.customerEmail && !b.user.email && b.managerId ? await this.prisma.user.findUnique({ where: { id: b.managerId }, select: { email: true } }) : null;
    const to = p.customerEmail ?? b.user.email ?? manager?.email;
    const hello = `Assalamu alaikum${p.payerName ? ` ${p.payerName}` : b.user.firstName ? ` ${b.user.firstName}` : ''}`;
    const whose = p.payerName ? `Your payment towards ${b.user.firstName ?? 'the traveller'}’s seat in ${b.cohort.title} arrived` : '';
    if (updated.count === 1 && to) {
      const money = (v: bigint) => formatMoney({ amountMinor: String(v), currency: p.currency });
      const status = first ? 'Your seat is confirmed.' : leftMinor === 0n ? 'Your seat is fully paid.' : `Your next payment is on ${lagosDate(next?.dueAt ?? b.cohort.paymentDeadline)}.`;
      try {
        await this.email.send({
          to,
          subject: `Your Hajjly receipt ${p.receiptNumber}`,
          text: p.payerName ? `${hello},\n\n${whose}. Jazakallahu khairan. Your receipt is attached.\n\nHajjly` : `Assalamu alaikum,\n\nWe received your payment for ${b.cohort.title} (booking ${b.reference}). ${status} Your receipt is attached.\n\n${first ? 'Next: upload your documents from your booking page.' : 'See your payments from your booking page.'}\n\nHajjly`,
          html: renderHajjlyEmail({
            origin: this.config.WEB_ORIGIN,
            title: 'Your receipt',
            paragraphs: [{ text: p.payerName ? `${hello}. ${whose}. Jazakallahu khairan. Your receipt is attached.` : `${hello}, we’ve received your payment for ${b.cohort.title}. ${status} Your receipt is attached.`, strong: [b.cohort.title] }],
            details: {
              rows: [
                { label: 'Receipt', value: p.receiptNumber },
                ...(p.payerName ? [] : [{ label: 'Booking', value: b.reference }]),
                { label: 'Paid by', value: p.method === 'PAYSTACK' ? 'Paystack' : 'Bank transfer to operator' },
                { label: 'Seat payment', value: money(p.amountMinor) },
                ...(p.chargeMinor ? [{ label: 'Transaction charge', value: money(p.chargeMinor) }] : []),
                ...(leftMinor && !p.payerName ? [{ label: 'Left to pay', value: money(leftMinor) }] : []),
              ],
              total: { label: 'Paid today', value: money(p.amountMinor + p.chargeMinor) },
            },
            cta: p.payerName ? undefined : first ? { label: 'Upload my documents', url: `${this.config.WEB_ORIGIN}/bookings/${b.id}/documents` } : { label: 'See my payments', url: `${this.config.WEB_ORIGIN}/bookings/${b.id}/pay` },
            after: p.payerName ? ['If the trip is refunded, your share comes back to you, less any costs the terms allow. The transaction charge isn’t refunded.'] : !first ? [] : ['Next, we need your passport, photo and other papers so your visa application can start. Only upload documents inside Hajjly, never by email or WhatsApp.'],
          }),
          attachments: [{ filename: `${p.receiptNumber}.pdf`, content: pdf, contentType: 'application/pdf' }],
        });
      } catch (err) {
        // The receipt is stored and downloadable; email failure must not fail the job and re-render.
        this.logger.warn({ err: String(err), paymentId }, 'Receipt email failed');
      }
    }
    return key;
  }

  /** Short-lived download link for one payment's receipt, or the latest (TRD 8.2 style: 60 seconds). Payments made before a move count. */
  async linkForUser(userId: string, bookingId: string, paymentId?: string): Promise<ReceiptLink> {
    const current = await this.bookings.fileContext(bookingId);
    if (!current || !mayAct(current, userId)) throw ApiError.notFound('No payment found for this booking.');
    const bookings = await this.bookings.chain(this.prisma, bookingId);
    const p = await this.prisma.payment.findFirst({ where: { bookingId: { in: bookings }, ...(paymentId ? { id: paymentId } : {}), status: 'SUCCESS' }, orderBy: { paidAt: 'desc' } });
    if (!p) throw ApiError.notFound('No payment found for this booking.');
    if (!p.receiptFileKey) throw ApiError.notFound('Your receipt is being prepared. Try again in a minute.');
    return { url: await this.files.presignGet('receipts', p.receiptFileKey, LINK_TTL_SECONDS, `${p.receiptNumber}.pdf`), receiptNumber: p.receiptNumber!, expiresInSeconds: LINK_TTL_SECONDS };
  }
}
