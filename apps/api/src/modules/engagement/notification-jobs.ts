import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { DomainEventHandlers } from '../../platform/outbox/domain-event-handlers';
import type { PublishedEvent } from '../../platform/outbox/outbox.service';
import { bullConnection, QUEUES } from '../../platform/queues/queues';
import { NotificationRules } from './notification-rules';
import { NotificationsService } from './notifications.service';

import type { DeliveryReport } from '../../integrations/messaging/delivery-reports';

type SendJob = { notificationId: string };
/** TRD 11.1 step 4. */
export const SEND_ATTEMPTS = 5;

/**
 * Worker side of the pipeline: the dispatcher subscribes to the events that
 * have notices, and channel sends run on their own queue with retries.
 */
@Injectable()
export class NotificationJobs implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(NotificationJobs.name);
  readonly queue: Queue<SendJob>;
  private worker?: Worker<SendJob>;
  private reportsWorker?: Worker<{ reports: DeliveryReport[] }>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly notifications: NotificationsService,
    private readonly events: DomainEventHandlers,
  ) {
    this.queue = new Queue<SendJob>(QUEUES.NOTIFICATIONS, {
      connection: bullConnection(config.REDIS_URL),
      defaultJobOptions: { attempts: SEND_ATTEMPTS, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: { age: 7 * 24 * 3600 }, removeOnFail: { age: 30 * 24 * 3600 } },
    });
  }

  onModuleInit(): void {
    for (const type of NotificationRules.EVENTS) this.events.on(type, async (e) => void (await this.dispatch(e)));
  }

  onApplicationBootstrap(): void {
    if (process.env.NOTIFICATION_JOBS_AUTOSTART === 'false') return;
    this.worker = new Worker<SendJob>(QUEUES.NOTIFICATIONS, (job) => this.process(job), { connection: bullConnection(this.config.REDIS_URL), concurrency: 10 });
    this.worker.on('failed', (job, err) => {
      if (job && job.attemptsMade >= (job.opts.attempts ?? SEND_ATTEMPTS)) void this.giveUp(job.data.notificationId, String(err)).catch(() => undefined);
    });
    this.reportsWorker = new Worker<{ reports: DeliveryReport[] }>(QUEUES.DELIVERY_REPORTS, (job) => this.applyReports(job.data.reports), { connection: bullConnection(this.config.REDIS_URL), concurrency: 5 });
  }

  /** Public for tests. */
  async applyReports(reports: DeliveryReport[]): Promise<void> {
    await this.enqueue(await this.notifications.applyDeliveryReports(reports));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    await this.reportsWorker?.close();
    await this.queue.close();
  }

  /** Public for tests. */
  async dispatch(e: PublishedEvent): Promise<string[]> {
    const ids = await this.notifications.dispatch(e);
    await this.enqueue(ids);
    return ids;
  }

  async process(job: Pick<Job<SendJob>, 'data'>): Promise<string> {
    return this.notifications.send(job.data.notificationId);
  }

  async giveUp(notificationId: string, error: string): Promise<void> {
    const fallback = await this.notifications.failed(notificationId, error);
    if (fallback) await this.enqueue([fallback]);
  }

  /** Job ID is the notification ID: a row is sent by one job, however often it is queued. */
  async enqueue(ids: string[]): Promise<void> {
    for (const id of ids) await this.queue.add('send', { notificationId: id }, { jobId: id });
  }
}
