import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit, Optional } from '@nestjs/common';
import { Job, Worker } from 'bullmq';
import { PAYMENT_PROVIDER, type PaymentProvider } from '../../integrations/payments/payment.provider';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { DomainEventHandlers } from '../../platform/outbox/domain-event-handlers';
import { PrismaService } from '../../platform/prisma/prisma.service';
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
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly audit?: AuditService,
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
    if (event.type === 'DISPUTE') {
      if (!this.prisma || !this.audit) return 'DISPUTE_SKIPPED';
      const audit = this.audit;
      const payment = event.reference
        ? await this.prisma.payment.findFirst({ where: { providerReference: event.reference }, include: { booking: { include: { user: true } } } })
        : null;
      const travellerName = payment?.booking
        ? [payment.booking.user.firstName, payment.booking.user.lastName].filter(Boolean).join(' ') || payment.booking.user.email || 'Traveller'
        : event.reference ?? 'Unknown traveller';
      await this.prisma.$transaction(async (tx) => {
        const dispute = await tx.bankDispute.create({
          data: {
            bookingId: payment?.bookingId ?? null,
            traveller: travellerName,
            amountMinor: event.amountMinor > 0n ? event.amountMinor : (payment?.amountMinor ?? 0n),
            currency: event.currency,
            dueAt: event.dueAt ?? new Date(Date.now() + 5 * 86_400_000),
            note: `Paystack dispute ${event.disputeId}: ${event.reason}`,
          },
        });
        await audit.record(tx, { action: 'BANK_DISPUTE_RECEIVED', entityType: 'BankDispute', entityId: dispute.id, after: { disputeId: event.disputeId, reference: event.reference } });
      });
      this.logger.warn({ alert: 'BANK_DISPUTE_RECEIVED', disputeId: event.disputeId, reference: event.reference }, 'Paystack dispute recorded');
      return 'DISPUTE_RECORDED';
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
      await this.pauseExpiredOperatorLicences();
    } catch (err) {
      this.logger.error({ err: String(err) }, 'Stale payment check failed');
    } finally {
      this.staleRunning = false;
    }
  }

  /** Automatically pauses operator payouts when a NAHCON/IATA licence has expired. */
  private async pauseExpiredOperatorLicences(now = new Date()): Promise<void> {
    if (!this.prisma || !this.audit) return;
    const audit = this.audit;
    const expired = await this.prisma.operator.findMany({
      where: { status: 'ACTIVE', payoutsPausedAt: null, licenceExpiresAt: { lt: now } },
      select: { id: true, name: true, licenceExpiresAt: true },
      take: 50,
    });
    for (const op of expired) {
      await this.prisma.$transaction(async (tx) => {
        await tx.operator.update({ where: { id: op.id }, data: { payoutsPausedAt: now } });
        await audit.record(tx, {
          action: 'OPERATOR_PAYOUTS_AUTO_PAUSED_EXPIRED_LICENCE',
          entityType: 'Operator',
          entityId: op.id,
          after: { name: op.name, licenceExpiresAt: op.licenceExpiresAt?.toISOString() ?? null },
        });
      });
      this.logger.warn({ alert: 'OPERATOR_LICENCE_EXPIRED', operatorId: op.id }, 'Paused operator payouts due to expired licence');
    }
  }
}
