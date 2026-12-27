import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Payment, type PaymentLink } from '@prisma/client';
import { transactionCharge, type PayChannel, type PaymentStart, type RefundCalculation } from '@hajjly/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { AuditService } from '../../platform/audit/audit.service';
import { ApiError } from '../../platform/http/api-error';
import { OutboxService } from '../../platform/outbox/outbox.service';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service';
import { PAYMENT_PROVIDER, ProviderError, type PaymentProvider, type VerifiedPayment } from '../../integrations/payments/payment.provider';
import { MALWARE_SCANNER, type MalwareScanner } from '../../integrations/scanning/malware-scanner';
import { FILE_STORAGE, type FileStorage } from '../../integrations/storage/file-storage';
import { sniffMime, stripMetadata } from '../../platform/files/file-sanitiser';
import { actsFor, BookingsService, PausesService } from '../booking';
import { PaymentStateMachine } from './payment.state-machine';

/** TRD 6.3: no new checkout when less than this is left on the hold. */
export const MIN_PAYMENT_WINDOW_MS = 10 * 60_000;
/** TRD 7.3: stale check looks at INITIATED payments older than this. */
export const STALE_AFTER_MS = 10 * 60_000;
/** INITIATED this long without success becomes ABANDONED. */
export const ABANDON_AFTER_MS = 24 * 3600_000;

export type ApplyOutcome = 'PAID' | 'ALREADY_APPLIED' | 'NOT_SUCCESSFUL' | 'UNKNOWN_REFERENCE' | 'AMOUNT_MISMATCH' | 'REFUND_REQUIRED';

const PROOF_TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly pauses: PausesService,
    private readonly states: PaymentStateMachine,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    @Inject(FILE_STORAGE) private readonly files: FileStorage,
    @Inject(MALWARE_SCANNER) private readonly scanner: MalwareScanner,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ------------------------------------------------------------ Traveller (P-01, P-02)

  /**
   * Starts a Paystack checkout for the next payment on the plan, or everything left. The provider's
   * charge goes on top at cost, so the seat payment arrives whole. Idempotency is enforced by the controller.
   */
  async initiate(userId: string, bookingId: string, emailFromBody?: string, pay: 'NEXT' | 'ALL' = 'NEXT', channel?: PayChannel, now = new Date()): Promise<PaymentStart> {
    const b = await this.bookings.forPayment(userId, bookingId);
    return this.start(b, { email: b.payerEmail ?? emailFromBody, pay, channel, returnPath: `/bookings/${b.id}${b.status === 'PAID' ? '/pay' : ''}` }, now);
  }

  /** Family or friends pay one date through a link, without an account (see PaymentLinksService). */
  async initiateByLink(link: PaymentLink, payer: { name: string; email: string }, now = new Date()): Promise<PaymentStart> {
    const b = await this.bookings.forPaymentLink(link.bookingId);
    return this.start(b, { email: payer.email, pay: { instalmentId: link.instalmentId }, returnPath: `/pay/${link.token}`, link: { id: link.id, payerName: payer.name } }, now);
  }

  private async start(
    b: Awaited<ReturnType<BookingsService['forPaymentLink']>>,
    { email, pay, channel, returnPath, link }: { email?: string; pay: 'NEXT' | 'ALL' | { instalmentId: string }; channel?: PayChannel; returnPath: string; link?: { id: string; payerName: string } },
    now: Date,
  ): Promise<PaymentStart> {
    await this.pauses.assertPayable();
    if (b.status !== 'HELD' && b.status !== 'PAID') throw new ApiError('CONFLICT', 'There is no seat to pay for on this booking.', HttpStatus.CONFLICT, { status: b.status });
    if (b.operatorDecision === 'REJECTED') throw new ApiError('CONFLICT', 'Your operator could not accept this booking, so there is nothing more to pay.', HttpStatus.CONFLICT);
    if (b.status === 'PAID' && b.fullyPaidAt) throw new ApiError('CONFLICT', 'Your seat is fully paid.', HttpStatus.CONFLICT);
    if (!b.termsAcceptedAt) throw new ApiError('TERMS_NOT_ACCEPTED', 'Please accept the price and terms before paying.', HttpStatus.CONFLICT);
    if (b.status === 'HELD' && (!b.holdExpiresAt || b.holdExpiresAt.getTime() - now.getTime() < MIN_PAYMENT_WINDOW_MS)) {
      throw new ApiError('PAYMENT_WINDOW_TOO_SHORT', 'Your hold ends in less than 10 minutes, which is not enough time to pay safely.', HttpStatus.CONFLICT, { holdExpiresAt: b.holdExpiresAt?.toISOString() });
    }
    const operator = b.cohort.package.operator;
    const subaccount = operator.paystackSubaccount;
    if (!subaccount) throw new ApiError('PAYMENTS_UNAVAILABLE', 'This operator cannot take payments yet. Please contact support.', HttpStatus.SERVICE_UNAVAILABLE);
    if (operator.payoutsPausedAt || operator.pendingBank !== null) {
      throw new ApiError('PAYMENTS_UNAVAILABLE', 'Payments to this operator are temporarily paused while Hajjly completes a verification check. Please try again later.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (!email) {
      throw new ApiError('VALIDATION_FAILED', 'Add an email address for your receipt.', HttpStatus.BAD_REQUEST, { fields: { email: ['Paystack needs an email address for your receipt.'] } });
    }

    const reference = `${b.reference}-${randomBytes(4).toString('hex')}`;
    const payment = await this.prisma.$transaction(async (tx) => {
      const locked = await this.bookings.lockForPayment(tx, b.id);
      const due = locked.status === b.status ? await this.bookings.amountDue(tx, locked, pay, now) : null;
      if (!due) throw new ApiError('CONFLICT', 'There is nothing left to pay.', HttpStatus.CONFLICT);
      const p = await tx.payment.create({
        data: {
          bookingId: b.id,
          amountMinor: due.amountMinor,
          chargeMinor: transactionCharge(due.amountMinor),
          currency: b.currency,
          method: 'PAYSTACK',
          provider: this.provider.name,
          providerReference: reference,
          operatorShareMinor: due.amountMinor - due.hajjlyFeeMinor,
          hajjlyFeeMinor: due.hajjlyFeeMinor,
          customerEmail: email,
          linkId: link?.id ?? null,
          payerName: link?.payerName ?? null,
        },
      });
      await this.audit.record(tx, { action: 'PAYMENT_INITIATED', entityType: 'Payment', entityId: p.id, after: { bookingId: b.id, reference, amountMinor: p.amountMinor, chargeMinor: p.chargeMinor } });
      return p;
    });

    try {
      const res = await this.provider.initialise({
        reference,
        email,
        amountMinor: payment.amountMinor + payment.chargeMinor,
        currency: 'NGN',
        subaccountCode: subaccount,
        // The charge goes to whoever Paystack takes its fee from, so nobody gains or loses on it.
        hajjlyFeeMinor: payment.hajjlyFeeMinor! + (this.config.PAYSTACK_FEE_BEARER === 'account' ? payment.chargeMinor : 0n),
        feeBearer: this.config.PAYSTACK_FEE_BEARER,
        callbackUrl: `${this.config.WEB_ORIGIN}${returnPath}`,
        channels: channel ? [channel] : undefined,
        metadata: { bookingId: b.id, bookingReference: b.reference, cohortId: b.cohortId },
      });
      return { authorizationUrl: res.authorizationUrl, reference: res.providerReference };
    } catch (err) {
      await this.prisma.$transaction((tx) => this.states.transition(tx, payment.id, 'FAILED', { rawProviderData: { initialiseError: String((err as Error).message) } }));
      if (err instanceof ProviderError) throw new ApiError('PROVIDER_ERROR', 'We could not reach the payment provider. Please try again in a moment.', HttpStatus.BAD_GATEWAY);
      throw err;
    }
  }

  /** Callback page: checks its own reference so the traveller is not left waiting on a slow webhook. */
  async verifyForUser(userId: string, bookingId: string, reference: string): Promise<ApplyOutcome> {
    const payment = await this.prisma.payment.findFirst({ where: { providerReference: reference, bookingId, booking: actsFor(userId) } });
    if (!payment) throw ApiError.notFound('Payment not found.');
    return this.verifyByReference(reference);
  }

  /** Asks the provider for the truth, then applies it. Used by webhooks, the callback page and the stale check. */
  async verifyByReference(reference: string): Promise<ApplyOutcome> {
    const verified = await this.provider.verify(reference);
    return this.applyVerified(verified);
  }

  /**
   * The single place a provider result changes our records. Idempotent: the
   * payment row is locked and an already-successful payment is left alone,
   * so duplicate and out-of-order webhooks have no extra effect (TRD 7.3).
   */
  async applyVerified(v: VerifiedPayment, now = new Date()): Promise<ApplyOutcome> {
    const result = await this.prisma.$transaction(async (tx) => {
      const payment = await this.states.lockByReference(tx, v.reference);
      if (!payment) return { outcome: 'UNKNOWN_REFERENCE' as const };
      if (payment.status === 'SUCCESS') return { outcome: 'ALREADY_APPLIED' as const };

      if (v.status !== 'success') {
        if (v.status === 'failed' && payment.status === 'INITIATED') await this.states.transition(tx, payment.id, 'FAILED', { rawProviderData: v.raw as Prisma.InputJsonValue });
        return { outcome: 'NOT_SUCCESSFUL' as const };
      }

      // Never trust the redirect or webhook body alone: amount and currency must match what we asked for.
      const expected = payment.amountMinor + payment.chargeMinor;
      if (v.amountMinor !== expected || v.currency !== payment.currency) {
        await this.audit.record(tx, { action: 'PAYMENT_AMOUNT_MISMATCH', entityType: 'Payment', entityId: payment.id, after: { expected, got: v.amountMinor, currency: v.currency } });
        return { outcome: 'AMOUNT_MISMATCH' as const, payment };
      }

      const paidAt = v.paidAt ?? now;
      await this.states.transition(tx, payment.id, 'SUCCESS', { paidAt, rawProviderData: v.raw as Prisma.InputJsonValue, receiptNumber: await this.nextReceiptNumber(tx, paidAt) });
      const link = payment.linkId ? await tx.paymentLink.findUnique({ where: { id: payment.linkId } }) : null;
      const { result: booking, excessMinor } = await this.bookings.takePayment(tx, payment.bookingId, { ...payment, instalmentId: link?.instalmentId }, paidAt);
      if (booking === 'PAID') {
        // Two checkouts overlapped: what the plan had no room for goes back.
        if (excessMinor > 0n) await this.requireRefund(tx, payment, 'DUPLICATE_PAYMENT', excessMinor);
        await this.outbox.write(tx, { eventType: 'payment.succeeded', aggregateType: 'Payment', aggregateId: payment.id, payload: { paymentId: payment.id, bookingId: payment.bookingId, amountMinor: payment.amountMinor } });
        return { outcome: 'PAID' as const };
      }
      // Money arrived for a booking that cannot take it: refund the seat payment, and a person looks at it.
      const reason = booking === 'NO_SEAT' ? 'PAID_AFTER_EXPIRY_NO_SEAT' : booking === 'ALREADY_PAID' ? 'DUPLICATE_PAYMENT' : 'PAID_FOR_INACTIVE_BOOKING';
      await this.requireRefund(tx, payment, reason);
      return { outcome: 'REFUND_REQUIRED' as const, payment, reason };
    });

    if (result.outcome === 'AMOUNT_MISMATCH') this.logger.error({ alert: 'PAYMENT_AMOUNT_MISMATCH', reference: v.reference }, 'Paid amount does not match the booking');
    if (result.outcome === 'REFUND_REQUIRED') this.logger.warn({ alert: result.reason, reference: v.reference }, 'Payment needs a full refund');
    return result.outcome;
  }

  /** TRD 7.3 stale check: catches lost webhooks within minutes; gives up after 24 hours. Returns counts. */
  async checkStalePayments(now = new Date()): Promise<{ checked: number; paid: number; abandoned: number }> {
    const stale = await this.prisma.payment.findMany({
      where: { status: 'INITIATED', method: 'PAYSTACK', createdAt: { lt: new Date(now.getTime() - STALE_AFTER_MS) } },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    let paid = 0;
    let abandoned = 0;
    for (const p of stale) {
      try {
        const outcome = await this.verifyByReference(p.providerReference!);
        if (outcome === 'PAID' || outcome === 'REFUND_REQUIRED') paid++;
        else if (p.createdAt.getTime() < now.getTime() - ABANDON_AFTER_MS) {
          await this.prisma.$transaction(async (tx) => {
            const locked = await this.states.lockByReference(tx, p.providerReference!);
            if (locked?.status === 'INITIATED') await this.states.transition(tx, p.id, 'ABANDONED');
          });
          abandoned++;
        }
      } catch (err) {
        this.logger.warn({ err: String(err), reference: p.providerReference }, 'Stale payment check failed for one payment');
      }
    }
    if (paid > 0) this.logger.warn({ alert: 'WEBHOOK_MISSED', paid }, 'Stale check found successful payments without a webhook');
    return { checked: stale.length, paid, abandoned };
  }

  // ------------------------------------------------------------ Staff (P-05)

  /** Admin records a bank transfer made straight to the operator: the next payment on the plan or everything left, exactly. */
  async recordOffline(bookingId: string, input: { amountMinor: string; paidAt: string; bankReference: string; note?: string }, proof: { buffer: Buffer; mimetype: string }, recordedById: string): Promise<Payment> {
    const ext = PROOF_TYPES[proof.mimetype];
    if (!ext) throw new ApiError('VALIDATION_FAILED', 'Proof must be a PDF, JPEG or PNG.', HttpStatus.BAD_REQUEST, { fields: { proof: ['PDF, JPEG or PNG only'] } });

    const realMime = sniffMime(proof.buffer);
    if (!realMime || realMime !== proof.mimetype) {
      throw new ApiError('VALIDATION_FAILED', 'The proof file content does not match a valid PDF, JPEG or PNG.', HttpStatus.BAD_REQUEST, { fields: { proof: ['File content must be a valid PDF, JPEG or PNG'] } });
    }
    let cleanBuffer: Buffer;
    try {
      cleanBuffer = stripMetadata(proof.buffer, realMime).data;
    } catch {
      throw new ApiError('VALIDATION_FAILED', 'The proof image appears corrupted. Please upload a clean copy.', HttpStatus.BAD_REQUEST, { fields: { proof: ['Malformed image file'] } });
    }
    const scan = await this.scanner.scan(cleanBuffer);
    if (!scan.clean) {
      throw new ApiError('VALIDATION_FAILED', 'The proof file failed our safety scan. Please upload a different copy.', HttpStatus.UNPROCESSABLE_ENTITY, { fields: { proof: ['File failed security scan'] } });
    }

    const amount = BigInt(input.amountMinor);
    const trimmedRef = input.bankReference.trim();
    const check = async (tx: Tx) => {
      const booking = await this.bookings.lockForPayment(tx, bookingId);
      if (booking.status !== 'HELD' && booking.status !== 'PAID') throw new ApiError('CONFLICT', 'Offline payments can be recorded for held or confirmed seats only.', HttpStatus.CONFLICT, { status: booking.status });
      const duplicateRef = await tx.payment.findFirst({
        where: {
          bookingId,
          method: 'OFFLINE_TRANSFER',
          status: 'SUCCESS',
          rawProviderData: { path: ['bankReference'], equals: trimmedRef },
        },
        select: { id: true },
      });
      if (duplicateRef) {
        throw new ApiError('CONFLICT', 'An offline payment with this bank reference has already been recorded for this booking.', HttpStatus.CONFLICT);
      }
      const options = [await this.bookings.amountDue(tx, booking, 'NEXT'), await this.bookings.amountDue(tx, booking, 'ALL')];
      if (!options[0]) throw new ApiError('CONFLICT', 'This seat is fully paid.', HttpStatus.CONFLICT);
      const due = options.find((o) => o?.amountMinor === amount);
      if (!due) {
        const [next, all] = options.map((o) => o!.amountMinor.toString());
        throw new ApiError('VALIDATION_FAILED', 'The amount must equal the next payment or everything left, exactly.', HttpStatus.UNPROCESSABLE_ENTITY, { fields: { amountMinor: [`The next payment is ${next} kobo and ${all} kobo is left.`] }, nextMinor: next, leftMinor: all });
      }
      return { booking, due };
    };
    await this.prisma.$transaction(check); // before storing the proof

    const proofKey = `payment-proofs/${bookingId}/${randomUUID()}.${ext}`;
    await this.files.put('documents', proofKey, cleanBuffer, realMime);

    return this.prisma.$transaction(async (tx) => {
      const { booking, due } = await check(tx);
      const paidAt = new Date(`${input.paidAt}T12:00:00Z`);
      const payment = await tx.payment.create({
        data: {
          bookingId,
          amountMinor: amount,
          currency: booking.currency,
          method: 'OFFLINE_TRANSFER',
          status: 'SUCCESS',
          // The whole amount went to the operator: Hajjly's fee is collected from the operator, flagged in reconciliation.
          operatorShareMinor: amount,
          hajjlyFeeMinor: due.hajjlyFeeMinor,
          proofFileKey: proofKey,
          recordedById,
          paidAt,
          receiptNumber: await this.nextReceiptNumber(tx, paidAt),
          rawProviderData: { bankReference: input.bankReference, note: input.note ?? null, feeOwedByOperator: true },
        },
      });
      await this.audit.record(tx, { action: 'OFFLINE_PAYMENT_RECORDED', entityType: 'Payment', entityId: payment.id, after: { bookingId, amountMinor: payment.amountMinor, bankReference: input.bankReference, proofKey } });
      const outcome = await this.bookings.takePayment(tx, bookingId, payment, paidAt);
      if (outcome.result !== 'PAID') throw new ApiError('CONFLICT', 'The booking could not be marked paid.', HttpStatus.CONFLICT);
      await this.outbox.write(tx, { eventType: 'payment.succeeded', aggregateType: 'Payment', aggregateId: payment.id, payload: { paymentId: payment.id, bookingId, amountMinor: payment.amountMinor, offline: true } });
      return payment;
    });
  }

  async listForBooking(bookingId: string) {
    const rows = await this.prisma.payment.findMany({ where: { bookingId }, orderBy: { createdAt: 'asc' } });
    return rows.map((p) => ({
      id: p.id,
      method: p.method,
      status: p.status,
      amountMinor: p.amountMinor.toString(),
      chargeMinor: p.chargeMinor.toString(),
      reference: p.providerReference,
      receiptNumber: p.receiptNumber,
      paidAt: p.paidAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
    }));
  }

  // ------------------------------------------------------------ Helpers

  /** Refund owed for money we cannot keep. Executed by the refund flow (M6). */
  private async requireRefund(tx: Tx, payment: Payment, reason: string, amountMinor = payment.amountMinor): Promise<void> {
    const refund = await tx.refund.create({
      data: {
        bookingId: payment.bookingId,
        paymentId: payment.id,
        amountMinor,
        reason,
        calculation: {
          cause: 'PAYMENT_ISSUE',
          amountMinor: amountMinor.toString(),
          packageRefundMinor: amountMinor.toString(),
          serviceFeeRefundMinor: '0',
          daysBeforeDeparture: 0,
          rule: null,
          operatorCostsMinor: null,
          capped: false,
          explanation: `The payment could not be honoured (${reason}), so it is refunded.`,
        } satisfies RefundCalculation,
        initiatedById: null,
      },
    });
    await this.audit.record(tx, { action: 'REFUND_REQUESTED', entityType: 'Refund', entityId: refund.id, after: { paymentId: payment.id, amountMinor, reason } });
    await this.outbox.write(tx, { eventType: 'refund.requested', aggregateType: 'Refund', aggregateId: refund.id, payload: { refundId: refund.id, paymentId: payment.id, bookingId: payment.bookingId, amountMinor: amountMinor.toString(), reason } });
  }

  /** HJL-RCT-2027-000123 (TRD 7.4). */
  private async nextReceiptNumber(tx: Tx, at: Date): Promise<string> {
    const [row] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('receipt_number_seq') AS n`;
    return `HJL-RCT-${at.getUTCFullYear()}-${row!.n.toString().padStart(6, '0')}`;
  }
}
