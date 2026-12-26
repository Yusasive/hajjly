import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { cancelSeatSchema, initiateRefundSchema, REFUND_STATUSES, refundDecisionSchema, refundQuoteQuery, rejectRefundSchema, type BookingView, type RefundQuote, type RefundView, type TravellerRefundView } from '@hajjly/shared';
import { z } from 'zod';
import { Idempotent } from '../../platform/http/idempotency.interceptor';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { BookingsService } from '../booking';
import { CurrentUser, MfaService, Roles, STAFF, type AuthUser } from '../identity';
import { RefundsService } from './refunds.service';

/** P-06: the traveller sees refund status; T-12 (P1): what a cancellation would refund. */
@Roles('TRAVELLER')
@Controller('bookings/:id')
export class TravellerRefundsController {
  constructor(
    private readonly refunds: RefundsService,
    private readonly bookings: BookingsService,
    private readonly mfa: MfaService,
  ) {}

  @Get('refunds')
  list(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<TravellerRefundView[]> {
    return this.refunds.listForTraveller(user.id, id);
  }

  @Get('refund-quote')
  quote(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<RefundQuote> {
    return this.refunds.quoteForTraveller(user.id, id);
  }

  /** Cancels a paid seat for the refund just shown. Asks for an authenticator code when two-step sign-in is on. */
  @Post('cancel-seat')
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  async cancelSeat(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelSeatSchema)) body: z.output<typeof cancelSeatSchema>): Promise<BookingView> {
    await this.mfa.assertStepUp(user.id, body.code);
    await this.refunds.cancelForTraveller(user.id, id, BigInt(body.expectedRefundMinor));
    return this.bookings.getForUser(user.id, id);
  }
}

const listQuery = z.object({ status: z.enum(REFUND_STATUSES).optional(), bookingId: z.uuid().optional() });
const manualSchema = z.object({ bankReference: z.string().trim().min(3).max(100) });

/** A-07, P-06, TRD 7.6: agents request, admins initiate and approve (four-eyes above the threshold). */
@Controller('staff')
export class StaffRefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Roles(...STAFF)
  @Get('refunds')
  list(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>): Promise<RefundView[]> {
    return this.refunds.list(q);
  }

  @Roles(...STAFF)
  @Get('bookings/:id/refund-quote')
  quote(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(refundQuoteQuery)) q: z.output<typeof refundQuoteQuery>): Promise<RefundQuote> {
    return this.refunds.quote(id, q.cause, q.operatorCostsMinor ? BigInt(q.operatorCostsMinor) : undefined);
  }

  @Roles(...STAFF)
  @Post('bookings/:id/refunds')
  @Idempotent()
  cancelAndRefund(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(initiateRefundSchema)) body: z.output<typeof initiateRefundSchema>) {
    return this.refunds.cancelAndRefund(user, id, body);
  }

  @Roles('ADMIN')
  @Post('refunds/:id/approve')
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(refundDecisionSchema)) body: z.output<typeof refundDecisionSchema>): Promise<RefundView> {
    return this.refunds.approve(user, id, body.note);
  }

  @Roles('ADMIN')
  @Post('refunds/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(rejectRefundSchema)) body: z.output<typeof rejectRefundSchema>): Promise<RefundView> {
    return this.refunds.reject(user, id, body.note);
  }

  @Roles('ADMIN')
  @Post('refunds/:id/retry')
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  retry(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<RefundView> {
    return this.refunds.retry(user, id);
  }

  @Roles('ADMIN')
  @Post('refunds/:id/complete-manually')
  @HttpCode(HttpStatus.OK)
  completeManually(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(manualSchema)) body: z.output<typeof manualSchema>): Promise<RefundView> {
    return this.refunds.completeManually(user, id, body.bankReference);
  }

  @Roles('ADMIN')
  @Post('cohorts/:id/refunds/approve')
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  approveCohort(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.approveForCohort(user, id);
  }
}
