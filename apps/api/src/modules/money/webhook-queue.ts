import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { bullConnection, QUEUES } from '../../platform/queues/queues';

export interface WebhookJob {
  provider: 'paystack';
  /** Raw request body, base64: re-parsed by the worker. */
  body: string;
}

/** TRD 7.3: the webhook endpoint answers fast and hands the work to this queue (8 retries). */
@Injectable()
export class WebhookQueue implements OnApplicationShutdown {
  readonly queue: Queue<WebhookJob>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.queue = new Queue<WebhookJob>(QUEUES.PAYMENT_WEBHOOKS, {
      connection: bullConnection(config.REDIS_URL),
      defaultJobOptions: { attempts: 8, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: { age: 7 * 24 * 3600 }, removeOnFail: { age: 30 * 24 * 3600 } },
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
  }
}
