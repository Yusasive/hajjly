import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Job, Worker } from 'bullmq';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../../integrations/payments/payment.provider';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { DomainEventHandlers } from '../../platform/outbox/domain-event-handlers';
import { bullConnection, QUEUES } from '../../platform/queues/queues';
import { PaymentsService } from './payments.service';
import { ReceiptsService } from './receipts/receipts.service';
import { RefundsService } from './refunds.service';
import type { WebhookJob } from './webhook-queue';

/**
 * Worker-side money jobs:
 * - processes queued Paystack webhooks (verify, then apply)
 * - every 15 minutes, verifies INITIATED payments older than 10 minutes (TRD 7.3)
 * - renders and emails receipts when payment.succeeded is published
 */
@Injectable()
export class MoneyWorker implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MoneyWorker.name);
  private worker?: Worker<WebhookJob>;
  private staleTimer?: NodeJS.Timeout;
  private staleRunning = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    private readonly payments: PaymentsService,
    private readonly receipts: ReceiptsService,
    private readonly refunds: RefundsService,
    private readonly events: DomainEventHandlers,
  ) {}

  onModuleInit(): void {
    this.events.on('payment.succeeded', async (e) => {
      await this.receipts.generate((e.payload as { paymentId: string }).paymentId);
    });
  }

  onApplicationBootstrap(): void {
    if (process.env.MONEY_WORKER_AUTOSTART === 'false') return;
    this.worker = new Worker<WebhookJob>(QUEUES.PAYMENT_WEBHOOKS, (job) => this.processWebhook(job), { connection: bullConnection(this.config.REDIS_URL), concurrency: 5 });
    this.worker.on('failed', (job, err) => {
      this.logger.error({ alert: 'WEBHOOK_FAILURE', jobId: job?.id, err: String(err) }, 'Paystack webhook processing failed');
    });
    const every = Number(process.env.STALE_PAYMENT_INTERVAL_MS ?? 15 * 60_000);
    this.staleTimer = setInterval(() => void this.runStaleCheck(), every);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.staleTimer) clearInterval(this.staleTimer);
    await this.worker?.close();
  }

  /** Public for tests. Never trusts the webhook body: verifies with the provider first. */
  async processWebhook(job: Pick<Job<WebhookJob>, 'data'>): Promise<string> {
    const event = this.provider.parseWebhook(Buffer.from(job.data.body, 'base64'));
    if (event.type === 'CHARGE_SUCCESS') {
      const outcome = await this.payments.verifyByReference(event.reference);
      this.logger.log({ reference: event.reference, outcome }, 'Payment webhook applied');
      return outcome;
    }
    if (event.type === 'REFUND') {
      const outcome = await this.refunds.applyWebhook(event);
      this.logger.log({ reference: event.reference, status: event.status, outcome }, 'Refund webhook applied');
      return `REFUND_${outcome}`;
    }
    return 'IGNORED';
  }

  async runStaleCheck(): Promise<void> {
    if (this.staleRunning) return;
    this.staleRunning = true;
    try {
      const r = await this.payments.checkStalePayments();
      if (r.checked) this.logger.log(r, 'Stale payment check');
      const refunds = await this.refunds.checkStaleRefunds();
      if (refunds.checked) this.logger.log(refunds, 'Stale refund check');
      const unanswered = await this.refunds.refundUnanswered();
      if (unanswered) this.logger.log({ unanswered }, 'Cancelled trips refunded without a choice');
    } catch (err) {
      this.logger.error({ err: String(err) }, 'Stale payment check failed');
    } finally {
      this.staleRunning = false;
    }
  }
}
