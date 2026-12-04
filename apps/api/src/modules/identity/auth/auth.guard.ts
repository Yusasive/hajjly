import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { requestContext } from '../../../platform/context/request-context';
import { ApiError } from '../../../platform/http/api-error';
import type { AuthUser } from './auth.types';
import { COOKIE } from './cookies';
import { IS_PUBLIC } from './decorators';
import { SessionService } from './session.service';

/** Global guard: every route needs a valid session unless marked @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();

    const token = this.extractToken(req);
    const claims = token ? this.sessions.verifyAccessToken(token) : null;
    if (claims && !(await this.sessions.isFamilyRevoked(claims.sid))) {
      req.user = { id: claims.sub, role: claims.role, sessionId: claims.sid, operatorId: claims.oid ?? null };
      requestContext.setActor(claims.sub, claims.role);
    }

    if (isPublic) return true;
    if (!req.user) throw ApiError.unauthenticated();
    return true;
  }

  /** Cookie for the web app; Bearer header for future native apps (Architecture 14). */
  private extractToken(req: Request): string | undefined {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) return header.slice(7);
    return req.cookies?.[COOKIE.ACCESS];
  }
}
