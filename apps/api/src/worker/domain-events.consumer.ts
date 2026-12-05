import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Job, Worker } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../platform/config/config';
import { DomainEventHandlers } from '../platform/outbox/domain-event-handlers';
import type { PublishedEvent } from '../platform/outbox/outbox.service';
import { bullConnection, QUEUES } from '../platform/queues/queues';

/**
 * Consumes the domain-events queue and runs every handler registered for the
 * event type. A failing handler fails the job, which BullMQ retries; handlers
 * are idempotent. Notifications (M6) register here too.
 */
@Injectable()
export class DomainEventsConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DomainEventsConsumer.name);
  private worker?: Worker<PublishedEvent>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly handlers: DomainEventHandlers,
  ) {}

  onApplicationBootstrap(): void {
    this.worker = new Worker<PublishedEvent>(QUEUES.DOMAIN_EVENTS, async (job: Job<PublishedEvent>) => this.handle(job.data), {
      connection: bullConnection(this.config.REDIS_URL),
      concurrency: 10,
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close(); // waits for running jobs to finish (graceful drain)
  }

  /** Public for tests. */
  async handle(event: PublishedEvent): Promise<void> {
    const handlers = this.handlers.for(event.eventType);
    this.logger.debug({ eventId: event.eventId, eventType: event.eventType, handlers: handlers.length }, 'Domain event received');
    for (const handler of handlers) await handler(event);
  }
}
