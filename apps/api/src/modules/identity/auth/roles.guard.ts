import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';
import { ApiError } from '../../../platform/http/api-error';
import type { AuthUser } from './auth.types';
import { IS_PUBLIC, ROLES } from './decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [context.getHandler(), context.getClass()]);
    // Deny by default: a route that forgot to declare roles is closed (and the route-policy test fails CI).
    if (!roles?.length) throw ApiError.forbidden();
    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    if (!user || !roles.includes(user.role)) throw ApiError.forbidden();
    if (user.role === 'OPERATOR' && !user.operatorId) throw ApiError.forbidden('This operator account is not linked to an operator.');
    return true;
  }
}
