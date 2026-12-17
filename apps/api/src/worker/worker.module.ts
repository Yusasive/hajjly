import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { BookingWorkerModule } from '../modules/booking';
import { CatalogueWorkerModule } from '../modules/catalogue';
import { EngagementWorkerModule } from '../modules/engagement';
import { FulfilmentWorkerModule } from '../modules/fulfilment';
import { MoneyWorkerModule } from '../modules/money';
import { OutboxRelay } from '../platform/outbox/outbox.relay';
import { HousekeepingService } from '../platform/observability/housekeeping.service';
import { OpsMonitorService } from '../platform/observability/ops-monitor.service';
import { PlatformModule } from '../platform/platform.module';
import { DomainEventsConsumer } from './domain-events.consumer';

/** Worker process: queues, cron and the outbox relay. No HTTP routes (TRD 3.2). */
@Module({
  imports: [PlatformModule, IntegrationsModule, CatalogueWorkerModule, BookingWorkerModule, MoneyWorkerModule, FulfilmentWorkerModule, EngagementWorkerModule],
  providers: [OutboxRelay, DomainEventsConsumer, OpsMonitorService, HousekeepingService],
})
export class WorkerModule {}
