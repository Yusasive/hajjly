import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Job, Worker } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../platform/config/config';
import type { PublishedEvent } from '../platform/outbox/outbox.service';
import { bullConnection, QUEUES } from '../platform/queues/queues';

/**
 * Placeholder consumer for the domain-events queue. In M6 the notification
 * dispatcher, receipts and analytics replace this with real handlers.
 */
@Injectable()
export class DomainEventsConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DomainEventsConsumer.name);
  private worker?: Worker<PublishedEvent>;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  onApplicationBootstrap(): void {
    this.worker = new Worker<PublishedEvent>(QUEUES.DOMAIN_EVENTS, async (job: Job<PublishedEvent>) => this.handle(job.data), {
      connection: bullConnection(this.config.REDIS_URL),
      concurrency: 10,
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close(); // waits for running jobs to finish (graceful drain)
  }

  private async handle(event: PublishedEvent): Promise<void> {
    this.logger.log({ eventId: event.eventId, eventType: event.eventType, aggregateId: event.aggregateId }, 'Domain event received');
  }
}
