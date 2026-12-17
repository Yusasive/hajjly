import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ReceiptLink } from '@hajjly/shared';
import { EMAIL_PROVIDER, type EmailProvider } from '../../../integrations/email/email.provider';
import { renderHajjlyEmail } from '../../../integrations/email/email-template';
import { FILE_STORAGE, type FileStorage } from '../../../integrations/storage/file-storage';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { renderReceiptPdf } from './receipt-pdf';

const LINK_TTL_SECONDS = 60;

/** TRD 7.4: on PAID, render the receipt PDF, store it in S3 and email it. */
@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE) private readonly files: FileStorage,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
  ) {}

  /** Idempotent: a payment that already has a receipt file is skipped. Returns the S3 key. */
  async generate(paymentId: string): Promise<string | null> {
    const p = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { booking: { include: { user: true, cohort: { include: { package: { include: { operator: true } } } } } } },
    });
    if (!p || p.status !== 'SUCCESS' || !p.receiptNumber) return null;
    if (p.receiptFileKey) return p.receiptFileKey;

    const b = p.booking;
    const pdf = await renderReceiptPdf({
      receiptNumber: p.receiptNumber,
      paidAt: p.paidAt ?? p.updatedAt,
      travellerName: [b.user.firstName, b.user.lastName].filter(Boolean).join(' ') || 'Traveller',
      bookingReference: b.reference,
      cohortTitle: b.cohort.title,
      departureDate: b.cohort.departureDate.toISOString().slice(0, 10),
      returnDate: b.cohort.returnDate.toISOString().slice(0, 10),
      operatorName: b.cohort.package.operator.name,
      operatorLicence: b.cohort.package.operator.licenceNumber,
      packagePriceMinor: b.packagePriceMinor,
      serviceFeeMinor: b.serviceFeeMinor,
      totalMinor: p.amountMinor,
      currency: p.currency,
      method: p.method === 'PAYSTACK' ? 'Paystack' : 'Bank transfer to operator',
      providerReference: p.providerReference,
      termsVersion: b.termsVersion,
    });

    const key = `receipts/${b.id}/${p.receiptNumber}.pdf`;
    await this.files.put('receipts', key, pdf, 'application/pdf');
    // Conditional: if two workers raced, only one records the key (both wrote the same object).
    const updated = await this.prisma.payment.updateMany({ where: { id: p.id, receiptFileKey: null }, data: { receiptFileKey: key } });

    const to = p.customerEmail ?? b.user.email;
    if (updated.count === 1 && to) {
      try {
        await this.email.send({
          to,
          subject: `Your Hajjly receipt ${p.receiptNumber}`,
          text: `Assalamu alaikum,\n\nWe received your payment for ${b.cohort.title} (booking ${b.reference}). Your seat is confirmed. Your receipt is attached.\n\nNext: upload your documents from your booking page.\n\nHajjly`,
          html: renderHajjlyEmail({
            eyebrow: 'Payment Receipt',
            title: 'Your seat is confirmed',
            paragraphs: [
              'Assalamu alaikum,',
              `We have received your payment for ${b.cohort.title}. Your PDF receipt is attached to this email and is also available anytime on your booking page.`,
              'Next step: upload your passport, photo, and required travel documents from your dashboard so our agents can begin your visa review.',
            ],
            details: [
              { label: 'Receipt number', value: p.receiptNumber },
              { label: 'Booking reference', value: b.reference },
              { label: 'Cohort', value: b.cohort.title },
              { label: 'Payment method', value: p.method === 'PAYSTACK' ? 'Paystack' : 'Bank transfer to operator' },
            ],
            footnote: 'Keep this receipt for your records. Package funds are settled directly to your licensed operator.',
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

  /** Short-lived download link for the traveller's latest receipt (TRD 8.2 style: 60 seconds). */
  async linkForUser(userId: string, bookingId: string): Promise<ReceiptLink> {
    const p = await this.prisma.payment.findFirst({ where: { bookingId, status: 'SUCCESS', booking: { userId } }, orderBy: { paidAt: 'desc' } });
    if (!p) throw ApiError.notFound('No payment found for this booking.');
    if (!p.receiptFileKey) throw ApiError.notFound('Your receipt is being prepared. Try again in a minute.');
    return { url: await this.files.presignGet('receipts', p.receiptFileKey, LINK_TTL_SECONDS, `${p.receiptNumber}.pdf`), receiptNumber: p.receiptNumber!, expiresInSeconds: LINK_TTL_SECONDS };
  }
}
