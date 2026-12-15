import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { IdempotencyInterceptor } from '../../platform/http/idempotency.interceptor';
import { PaymentStateMachine } from './payment.state-machine';
import { StaffPaymentsController, TravellerPaymentsController, WebhooksController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { ReceiptsService } from './receipts/receipts.service';
import { WebhookQueue } from './webhook-queue';

@Module({
  imports: [BookingModule, IdentityModule],
  controllers: [TravellerPaymentsController, StaffPaymentsController, WebhooksController],
  providers: [PaymentStateMachine, PaymentsService, ReceiptsService, WebhookQueue, IdempotencyInterceptor],
  exports: [PaymentsService, ReceiptsService],
})
export class MoneyModule {}
