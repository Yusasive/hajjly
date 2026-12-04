import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { requestContext } from '../context/request-context';
import type { Tx } from '../prisma/prisma.service';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  /** Defaults to the signed-in actor from the request context; null/SYSTEM for jobs. */
  actorId?: string | null;
  actorRole?: string;
}

const json = (v: unknown) => (v === undefined ? undefined : (JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))) as Prisma.InputJsonValue));

/**
 * Append-only audit log (TRD 4.4). Always called with the caller's transaction
 * so the change and its audit row commit together (Architecture principle 4).
 */
@Injectable()
export class AuditService {
  async record(tx: Tx, entry: AuditEntry): Promise<void> {
    const ctx = requestContext.get();
    const actorId = entry.actorId !== undefined ? entry.actorId : (ctx.actorId ?? null);
    await tx.auditLog.create({
      data: {
        actorId,
        actorRole: entry.actorRole ?? ctx.actorRole ?? (actorId ? 'UNKNOWN' : 'SYSTEM'),
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: json(entry.before),
        after: json(entry.after),
        requestId: ctx.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });
  }
}
