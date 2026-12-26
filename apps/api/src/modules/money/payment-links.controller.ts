import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createPaymentLinkSchema, payByLinkSchema, verifyPaymentSchema, type PaymentLinkView, type PaymentStart, type PublicPaymentLinkView } from '@hajjly/shared';
import type { z } from 'zod';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { CurrentUser, Public, Roles, type AuthUser } from '../identity';
import { PaymentLinksService } from './payment-links.service';

@Roles('TRAVELLER')
@Controller()
export class TravellerPaymentLinksController {
  constructor(private readonly links: PaymentLinksService) {}

  @Get('bookings/:id/payment-links')
  list(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<PaymentLinkView[]> {
    return this.links.list(user.id, id);
  }

  @Post('bookings/:id/payment-links')
  create(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(createPaymentLinkSchema)) body: z.output<typeof createPaymentLinkSchema>): Promise<PaymentLinkView> {
    return this.links.create(user.id, id, body);
  }

  @Delete('payment-links/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  turnOff(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.links.turnOff(user.id, id);
  }
}

/** No account: the unguessable token is the permission, for one payment only. */
@Public()
@Controller('pay/:token')
export class PublicPaymentLinksController {
  constructor(private readonly links: PaymentLinksService) {}

  @Get()
  open(@Param('token') token: string): Promise<PublicPaymentLinkView> {
    return this.links.open(token);
  }

  @Post('payments')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  pay(@Param('token') token: string, @Body(new ZodPipe(payByLinkSchema)) body: z.output<typeof payByLinkSchema>): Promise<PaymentStart> {
    return this.links.pay(token, body);
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async verify(@Param('token') token: string, @Body(new ZodPipe(verifyPaymentSchema)) body: z.output<typeof verifyPaymentSchema>): Promise<PublicPaymentLinkView> {
    return (await this.links.verify(token, body.reference)).link;
  }
}
