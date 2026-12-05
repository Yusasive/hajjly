import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { BookingWorkerModule } from '../modules/booking';
import { OutboxRelay } from '../platform/outbox/outbox.relay';
import { PlatformModule } from '../platform/platform.module';
import { DomainEventsConsumer } from './domain-events.consumer';

/** Worker process: queues, cron and the outbox relay. No HTTP routes (TRD 3.2). */
@Module({
  imports: [PlatformModule, IntegrationsModule, BookingWorkerModule],
  providers: [OutboxRelay, DomainEventsConsumer],
})
export class WorkerModule {}
