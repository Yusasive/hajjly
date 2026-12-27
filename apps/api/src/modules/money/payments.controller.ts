import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { initiatePaymentSchema, offlinePaymentSchema, verifyPaymentSchema, type BookingView, type PaymentStart, type ReceiptLink } from '@hajjly/shared';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../../integrations/payments/payment.provider';
import { ApiError } from '../../platform/http/api-error';
import { Idempotent } from '../../platform/http/idempotency.interceptor';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { BookingsService } from '../booking';
import { CurrentUser, Public, Roles, SkipCsrf, STAFF, type AuthUser } from '../identity';
import { PaymentsService } from './payments.service';
import { ReceiptsService } from './receipts/receipts.service';
import { WebhookQueue } from './webhook-queue';

/** One receipt per payment; without an ID, the latest. */
const receiptQuery = z.object({ payment: z.uuid().optional() });

/** P-01, P-02: traveller pays for their seat, at once or by instalments. */
@Roles('TRAVELLER')
@Controller('bookings/:id')
export class TravellerPaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly receipts: ReceiptsService,
    private readonly bookings: BookingsService,
  ) {}

  @Post('payments')
  @Idempotent()
  start(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(initiatePaymentSchema)) body: z.output<typeof initiatePaymentSchema>): Promise<PaymentStart> {
    return this.payments.initiate(user.id, id, body.email, body.pay, body.channel);
  }

  /** The callback page calls this with Paystack's reference, then shows the booking. */
  @Post('payments/verify')
  @HttpCode(HttpStatus.OK)
  async verify(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(verifyPaymentSchema)) body: z.output<typeof verifyPaymentSchema>): Promise<BookingView> {
    await this.payments.verifyForUser(user.id, id, body.reference);
    return this.bookings.getForUser(user.id, id);
  }

  @Get('receipt')
  receipt(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(receiptQuery)) q: z.output<typeof receiptQuery>): Promise<ReceiptLink> {
    return this.receipts.linkForUser(user.id, id, q.payment);
  }
}

/** P-05: admins record offline payments; staff see a booking's payments. */
@Controller('staff/bookings/:id')
export class StaffPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Roles(...STAFF)
  @Get('payments')
  list(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.listForBooking(id);
  }

  @Roles('ADMIN')
  @Post('offline-payments')
  @UseInterceptors(FileInterceptor('proof', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  async offline(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(offlinePaymentSchema)) body: z.output<typeof offlinePaymentSchema>,
    @UploadedFile() proof: { buffer: Buffer; mimetype: string; size: number } | undefined,
  ) {
    if (!proof) throw new ApiError('VALIDATION_FAILED', 'Attach the proof of payment.', HttpStatus.BAD_REQUEST, { fields: { proof: ['Required'] } });
    const p = await this.payments.recordOffline(id, body, proof, admin.id);
    return { id: p.id, status: p.status, receiptNumber: p.receiptNumber, amountMinor: p.amountMinor.toString() };
  }
}

/**
 * Paystack webhooks (TRD 7.3). Authenticated by HMAC signature, not cookies.
 * Answers fast; the worker verifies with Paystack and applies the result.
 * Identical deliveries share a job ID, so duplicates are dropped at the queue.
 */
@Public()
@SkipCsrf()
@SkipThrottle()
@Controller('webhooks')
export class WebhooksController {
  constructor(
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    private readonly webhooks: WebhookQueue,
  ) {}

  @Post('paystack')
  @HttpCode(HttpStatus.OK)
  async paystack(@Req() req: RawBodyRequest<Request>, @Headers('x-paystack-signature') signature?: string): Promise<{ received: true }> {
    const raw = req.rawBody;
    if (!raw || !this.provider.verifyWebhookSignature(raw, signature)) throw ApiError.unauthenticated('Invalid signature.');
    const id = createHash('sha256').update(raw).digest('hex');
    await this.webhooks.queue.add('paystack', { provider: 'paystack', body: raw.toString('base64') }, { jobId: `paystack-${id}` });
    return { received: true };
  }
}
