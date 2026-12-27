import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { IdempotencyInterceptor } from '../../platform/http/idempotency.interceptor';
import { OperatorPayoutsController } from './operator-payouts.controller';
import { PaymentStateMachine } from './payment.state-machine';
import { StaffPaymentsController, TravellerPaymentsController, WebhooksController } from './payments.controller';
import { PublicPaymentLinksController, TravellerPaymentLinksController } from './payment-links.controller';
import { PaymentLinksService } from './payment-links.service';
import { PaymentsService } from './payments.service';
import { ReceiptsService } from './receipts/receipts.service';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationRunStateMachine } from './reconciliation.state-machine';
import { RefundStateMachine } from './refund.state-machine';
import { StaffRefundsController, TravellerRefundsController } from './refunds.controller';
import { RefundsService } from './refunds.service';
import { WebhookQueue } from './webhook-queue';

@Module({
  imports: [BookingModule, IdentityModule],
  controllers: [TravellerPaymentLinksController, PublicPaymentLinksController, TravellerPaymentsController, StaffPaymentsController, WebhooksController, TravellerRefundsController, StaffRefundsController, ReconciliationController, OperatorPayoutsController],
  providers: [PaymentStateMachine, PaymentsService, PaymentLinksService, ReceiptsService, WebhookQueue, IdempotencyInterceptor, RefundStateMachine, RefundsService, ReconciliationRunStateMachine, ReconciliationService],
  exports: [PaymentsService, ReceiptsService, RefundsService, ReconciliationService],
})
export class MoneyModule {}
