import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { DomainEventHandlers } from '../../platform/outbox/domain-event-handlers';
import { bullConnection, QUEUES } from '../../platform/queues/queues';
import { RefundsService } from './refunds.service';

type RefundJob = { refundId: string };
export const REFUND_ATTEMPTS = 5;

/**
 * Worker-side refund jobs (TRD 7.6, 5.2):
 * - refund.approved: send to the provider (5 attempts, then FAILED and an alert)
 * - cohort.cancelled: cancel every booking and refund the paid ones
 */
@Injectable()
export class RefundJobs implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RefundJobs.name);
  readonly queue: Queue<RefundJob>;
  private worker?: Worker<RefundJob>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly refunds: RefundsService,
    private readonly events: DomainEventHandlers,
  ) {
    this.queue = new Queue<RefundJob>(QUEUES.REFUNDS, {
      connection: bullConnection(config.REDIS_URL),
      defaultJobOptions: { attempts: REFUND_ATTEMPTS, backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: { age: 30 * 24 * 3600 }, removeOnFail: { age: 90 * 24 * 3600 } },
    });
  }

  onModuleInit(): void {
    // One job per approval event: a retry after FAILED is a new approval, so it gets a new job.
    this.events.on('refund.approved', async (e) => {
      await this.queue.add('execute', { refundId: e.aggregateId }, { jobId: `refund-${e.eventId}` });
    });
    this.events.on('booking.move_confirmed', async (e) => {
      await this.refunds.refundDifference(e.aggregateId);
    });
    this.events.on('cohort.cancelled', async (e) => {
      const { actorId } = e.payload as { actorId?: string | null };
      await this.refunds.handleCohortCancelled(e.aggregateId, actorId ?? null);
    });
  }

  onApplicationBootstrap(): void {
    if (process.env.REFUND_JOBS_AUTOSTART === 'false') return;
    this.worker = new Worker<RefundJob>(QUEUES.REFUNDS, (job) => this.process(job), { connection: bullConnection(this.config.REDIS_URL), concurrency: 2 });
    this.worker.on('failed', (job, err) => {
      if (job && job.attemptsMade >= (job.opts.attempts ?? REFUND_ATTEMPTS)) void this.refunds.fail(job.data.refundId, String(err)).catch(() => undefined);
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
  }

  /** Public for tests. */
  async process(job: Pick<Job<RefundJob>, 'data'>): Promise<string> {
    const outcome = await this.refunds.execute(job.data.refundId);
    this.logger.log({ refundId: job.data.refundId, outcome }, 'Refund executed');
    return outcome;
  }
}
