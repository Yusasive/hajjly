import type { AuthUser } from '../identity';

/**
 * Ownership policy (TRD 9.2): operator users only ever see their own operator's
 * data; staff see everything. Services take a Scope and apply it to every query.
 */
export type Scope = { kind: 'STAFF' } | { kind: 'OPERATOR'; operatorId: string };

export function scopeOf(user: AuthUser): Scope {
  if (user.role === 'OPERATOR') return { kind: 'OPERATOR', operatorId: user.operatorId! };
  return { kind: 'STAFF' };
}

/** Prisma where-fragment restricting a Package query to the scope. */
export const packageWhere = (scope: Scope) => (scope.kind === 'OPERATOR' ? { operatorId: scope.operatorId } : {});

/** Prisma where-fragment restricting a Cohort query to the scope. */
export const cohortWhere = (scope: Scope) => (scope.kind === 'OPERATOR' ? { package: { operatorId: scope.operatorId } } : {});
