import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { DeliveryReport } from '../../integrations/messaging/delivery-reports';
import { APP_CONFIG, AppConfig } from '../../platform/config/config';
import { bullConnection, QUEUES } from '../../platform/queues/queues';

/** API side: delivery reports go on a queue so the webhook answers fast. */
@Injectable()
export class DeliveryQueue implements OnApplicationShutdown {
  readonly queue: Queue<{ reports: DeliveryReport[] }>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.queue = new Queue(QUEUES.DELIVERY_REPORTS, { connection: bullConnection(config.REDIS_URL), defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: { age: 24 * 3600 } } });
  }

  async add(reports: DeliveryReport[]): Promise<void> {
    if (reports.length) await this.queue.add('reports', { reports });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
  }
}
