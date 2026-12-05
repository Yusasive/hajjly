import { Global, Module } from '@nestjs/common';
import { DomainEventHandlers } from './domain-event-handlers';
import { OutboxService } from './outbox.service';

@Global()
@Module({ providers: [OutboxService, DomainEventHandlers], exports: [OutboxService, DomainEventHandlers] })
export class OutboxModule {}
