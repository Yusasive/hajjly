import type { Role } from '@prisma/client';

/** The signed-in actor, attached to the request by AuthGuard. */
export interface AuthUser {
  id: string;
  role: Role;
  /** Refresh token family ID: identifies the sign-in session. */
  sessionId: string;
  /** Operator users only: the operator whose data they may see (ownership policy). */
  operatorId: string | null;
}

export interface AccessTokenClaims {
  sub: string;
  role: Role;
  sid: string;
  /** Operator ID for operator users. */
  oid?: string;
}
