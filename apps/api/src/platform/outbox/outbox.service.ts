import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { requestContext } from '../context/request-context';
import type { Tx } from '../prisma/prisma.service';

export interface DomainEvent {
  /** Dotted name, e.g. booking.held, payment.succeeded. */
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

/** Shape a consumer receives from the domain-events queue. */
export interface PublishedEvent extends DomainEvent {
  /** Outbox row ID. Consumers use it to skip events they have already handled. */
  eventId: string;
  occurredAt: string;
  /** Originating HTTP x-request-id propagated for cross-process correlation. */
  requestId?: string;
}

/**
 * Transactional outbox (TRD 5, Architecture 6.2). Events must be written in the
 * same transaction as the change they describe; the relay publishes them later.
 */
@Injectable()
export class OutboxService {
  async write(tx: Tx, event: DomainEvent): Promise<void> {
    const reqId = requestContext.get().requestId;
    const payload = reqId && !('_requestId' in event.payload) ? { ...event.payload, _requestId: reqId } : event.payload;
    await tx.outboxEvent.create({
      data: {
        eventType: event.eventType,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        payload: JSON.parse(JSON.stringify(payload, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))) as Prisma.InputJsonValue,
      },
    });
  }
}
