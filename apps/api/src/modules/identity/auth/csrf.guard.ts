import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { ApiError } from '../../../platform/http/api-error';
import { COOKIE, CSRF_HEADER } from './cookies';
import { SKIP_CSRF } from './decorators';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Double-submit CSRF check on state-changing requests (TRD 9.1). Requests that
 * authenticate with a Bearer header and send no cookies (native apps) are exempt,
 * because a browser cannot be tricked into adding that header cross-site.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE.has(req.method)) return true;
    if (this.reflector.getAllAndOverride<boolean>(SKIP_CSRF, [context.getHandler(), context.getClass()])) return true;
    if (req.headers.authorization?.startsWith('Bearer ') && !req.headers.cookie) return true;

    const cookie = req.cookies?.[COOKIE.CSRF];
    const header = req.get(CSRF_HEADER);
    if (typeof cookie === 'string' && typeof header === 'string') {
      const a = Buffer.from(cookie, 'utf8');
      const b = Buffer.from(header, 'utf8');
      if (a.length > 0 && a.length === b.length && timingSafeEqual(a, b)) {
        return true;
      }
    }
    throw new ApiError('CSRF_FAILED', 'Your session check failed. Refresh the page and try again.', HttpStatus.FORBIDDEN);
  }
}
