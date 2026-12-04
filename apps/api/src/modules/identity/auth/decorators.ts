import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@prisma/client';
import type { AuthUser } from './auth.types';

export const IS_PUBLIC = 'auth:public';
export const ROLES = 'auth:roles';
export const SKIP_CSRF = 'auth:skip-csrf';

/** Route needs no signed-in user. Everything else requires one (deny by default). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restrict a route to these roles. Every non-public route must declare its roles (deny by default). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Any signed-in user, whatever their role (e.g. their own profile). */
export const AnyRole = () => SetMetadata(ROLES, ['TRAVELLER', 'OPERATOR', 'AGENT', 'ADMIN'] satisfies Role[]);

export const STAFF: Role[] = ['AGENT', 'ADMIN'];

/** For provider webhooks only: they authenticate by signature, not cookie. */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF, true);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});
