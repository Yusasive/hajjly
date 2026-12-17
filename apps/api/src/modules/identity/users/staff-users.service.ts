import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Role, type User } from '@prisma/client';
import type { StaffUserView } from '@hajjly/shared';
import { AuditService } from '../../../platform/audit/audit.service';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service';
import { EmailCodeService } from '../auth/email-code.service';
import { SessionService } from '../auth/session.service';
import { UserStatusStateMachine } from './user-status.state-machine';

export interface InviteUser {
  email: string;
  firstName: string;
  lastName: string;
  role: Extract<Role, 'OPERATOR' | 'AGENT' | 'ADMIN'>;
  operatorId?: string;
}

/**
 * Staff and operator accounts are created by an admin, never by sign-up. They
 * receive an automatic set-password email on invite and sign in with email +
 * password + TOTP MFA.
 */
@Injectable()
export class StaffUsersService {
  private readonly logger = new Logger(StaffUsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly status: UserStatusStateMachine,
    private readonly sessions: SessionService,
    private readonly codes: EmailCodeService,
  ) {}

  /** Used by the Catalogue context for operator users, inside its own transaction. */
  async invite(tx: Tx, input: InviteUser): Promise<User> {
    const existing = await tx.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ApiError('CONFLICT', 'An account with this email already exists.', HttpStatus.CONFLICT, { email: input.email });
    }
    const user = await tx.user.create({
      data: { email: input.email, firstName: input.firstName, lastName: input.lastName, role: input.role, operatorId: input.operatorId ?? null, onboardedAt: new Date() },
    });
    await this.audit.record(tx, { action: 'USER_INVITED', entityType: 'User', entityId: user.id, after: { email: input.email, role: input.role, operatorId: input.operatorId } });
    return user;
  }

  /** Sends the set-password invite email after the DB transaction commits. */
  async sendInviteEmail(user: Pick<User, 'id' | 'email' | 'firstName' | 'role'>): Promise<void> {
    if (!user.email) return;
    try {
      await this.codes.sendInviteSetPassword(user.email, user.firstName, user.role);
    } catch (err) {
      this.logger.warn({ err, userId: user.id }, 'Failed to send invite set-password email; user can use Forgot password');
    }
  }

  async listStaff(): Promise<StaffUserView[]> {
    const users = await this.prisma.user.findMany({ where: { role: { in: ['AGENT', 'ADMIN'] } }, orderBy: { createdAt: 'asc' } });
    return users.map(toStaffView);
  }

  async createStaff(input: InviteUser): Promise<StaffUserView> {
    const user = await this.prisma.$transaction((tx) => this.invite(tx, input));
    await this.sendInviteEmail(user);
    return toStaffView(user);
  }

  async setStatus(actorId: string, userId: string, to: 'ACTIVE' | 'SUSPENDED'): Promise<StaffUserView> {
    if (actorId === userId) throw ApiError.forbidden('You cannot change your own account status.');
    await this.prisma.$transaction((tx) => this.status.transition(tx, userId, to));
    if (to === 'SUSPENDED') await this.revokeAllSessions(userId, 'SESSION_REVOKED_BY_ADMIN');
    return toStaffView(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }

  /** Lost phone: the user enrols a new authenticator on next sign-in. */
  async resetMfa(actorId: string, userId: string): Promise<void> {
    if (actorId === userId) throw ApiError.forbidden('Ask another admin to reset your MFA.');
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (user.role === 'TRAVELLER') throw ApiError.forbidden('Travellers do not use MFA.');
      await tx.user.update({ where: { id: userId }, data: { mfaSecret: null } });
      await this.audit.record(tx, { action: 'MFA_RESET', entityType: 'User', entityId: userId });
    });
    await this.revokeAllSessions(userId, 'SESSION_REVOKED_BY_ADMIN');
  }

  private async revokeAllSessions(userId: string, action: string): Promise<void> {
    const families = await this.prisma.refreshToken.findMany({ where: { userId, revokedAt: null }, distinct: ['familyId'], select: { familyId: true } });
    for (const f of families) await this.sessions.revokeFamily(f.familyId, userId, action);
  }
}

export function toStaffView(u: User): StaffUserView {
  return { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, role: u.role as 'AGENT' | 'ADMIN', status: u.status, mfaEnrolled: !!u.mfaSecret };
}

export const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
