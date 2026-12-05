import { Injectable } from '@nestjs/common';
import type { PublishedEvent } from './outbox.service';

export type DomainEventHandler = (event: PublishedEvent) => Promise<void>;

/**
 * Lets each context subscribe to outbox events without the consumer knowing
 * about contexts (Architecture 5.3: Engagement and timers react to events).
 * Handlers must be idempotent: delivery is at least once.
 */
@Injectable()
export class DomainEventHandlers {
  private readonly handlers = new Map<string, DomainEventHandler[]>();

  on(eventType: string, handler: DomainEventHandler): void {
    this.handlers.set(eventType, [...(this.handlers.get(eventType) ?? []), handler]);
  }

  for(eventType: string): DomainEventHandler[] {
    return this.handlers.get(eventType) ?? [];
  }
}
