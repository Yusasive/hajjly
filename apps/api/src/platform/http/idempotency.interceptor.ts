import { CallHandler, ExecutionContext, HttpStatus, Injectable, NestInterceptor, SetMetadata, UseInterceptors, applyDecorators } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { from, Observable, of } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { PrismaService } from '../prisma/prisma.service';
import { ApiError } from './api-error';

const TTL_MS = 24 * 3600 * 1000;
const LOCK_MS = 60 * 1000;

/**
 * TRD 10.1: endpoints that move money require an Idempotency-Key header. The
 * key is stored in Postgres (the record survives Redis loss) with a hash of
 * the request and, once done, the response:
 * - same key, same request, finished: the stored response is replayed
 * - same key, different request: 422 IDEMPOTENCY_KEY_REUSED
 * - same key while the first is still running: 409
 * Failed requests release the key so the client can retry.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    const res = context.switchToHttp().getResponse<Response>();
    const key = req.get('idempotency-key');
    if (!key || !/^[\w-]{8,100}$/.test(key)) {
      throw new ApiError('VALIDATION_FAILED', 'This request needs an Idempotency-Key header (8 to 100 letters, digits, - or _).', HttpStatus.BAD_REQUEST);
    }
    const userId = req.user?.id;
    if (!userId) throw ApiError.unauthenticated();

    const path = req.originalUrl.split('?')[0]!;
    const requestHash = createHash('sha256').update(`${req.method} ${path}\n${JSON.stringify(req.body ?? {})}`).digest('hex');
    const now = new Date();

    const existing = await this.claim(userId, key, req.method, path, requestHash, now);
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ApiError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different request.', HttpStatus.UNPROCESSABLE_ENTITY);
      }
      if (existing.responseStatus !== null) {
        res.status(existing.responseStatus);
        res.setHeader('idempotent-replay', 'true');
        return of(existing.responseBody);
      }
      throw new ApiError('CONFLICT', 'This request is already being processed.', HttpStatus.CONFLICT);
    }

    return next.handle().pipe(
      mergeMap((body) =>
        from(
          this.prisma.idempotencyKey.update({
            where: { userId_key: { userId, key } },
            data: { responseStatus: res.statusCode, responseBody: (body ?? null) as Prisma.InputJsonValue, lockedUntil: null },
          }),
        ).pipe(mergeMap(() => of(body))),
      ),
      catchError((err) => from(this.prisma.idempotencyKey.deleteMany({ where: { userId, key } })).pipe(mergeMap(() => Promise.reject(err)))),
    );
  }

  /** Inserts the key, or returns the existing row. Expired rows are replaced. */
  private async claim(userId: string, key: string, method: string, path: string, requestHash: string, now: Date) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await this.prisma.idempotencyKey.create({
          data: { userId, key, method, path, requestHash, lockedUntil: new Date(now.getTime() + LOCK_MS), expiresAt: new Date(now.getTime() + TTL_MS) },
        });
        return null;
      } catch (err) {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        const row = await this.prisma.idempotencyKey.findUnique({ where: { userId_key: { userId, key } } });
        if (!row) continue; // released between create and read
        if (row.expiresAt > now && !(row.responseStatus === null && row.lockedUntil && row.lockedUntil < now)) return row;
        await this.prisma.idempotencyKey.deleteMany({ where: { id: row.id } }); // expired, or a crashed request's stale lock
      }
    }
    throw new ApiError('CONFLICT', 'This request is already being processed.', HttpStatus.CONFLICT);
  }
}

export const IDEMPOTENT = 'http:idempotent';

/** Marks a money-moving endpoint: Idempotency-Key required (TRD 10.1). */
export const Idempotent = () => applyDecorators(SetMetadata(IDEMPOTENT, true), UseInterceptors(IdempotencyInterceptor));
