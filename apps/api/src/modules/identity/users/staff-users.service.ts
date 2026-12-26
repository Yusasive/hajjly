import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Role, type User } from '@prisma/client';
import type { StaffUserView } from '@hajjly/shared';
import { EMAIL_PROVIDER, EmailProvider } from '../../../integrations/email/email.provider';
import { renderHajjlyEmail } from '../../../integrations/email/email-template';
import { AuditService } from '../../../platform/audit/audit.service';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service';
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
 * receive an invitation email and sign in with an emailed code + TOTP MFA.
 */
@Injectable()
export class StaffUsersService {
  private readonly logger = new Logger(StaffUsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly status: UserStatusStateMachine,
    private readonly sessions: SessionService,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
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

  /** Sends the invitation after the DB transaction commits. It carries no code: signing in emails one. */
  async sendInviteEmail(user: Pick<User, 'id' | 'email' | 'firstName' | 'role'>): Promise<void> {
    if (!user.email) return;
    const greeting = user.firstName ? `Hello ${user.firstName},` : 'Hello,';
    const role = user.role.toLowerCase();
    const url = `${this.config.WEB_ORIGIN}/auth`;
    try {
      await this.email.send({
        to: user.email,
        subject: `You're invited to Hajjly (${role})`,
        text: `${greeting}\n\nAn administrator has invited you to Hajjly as: ${role}.\n\nTo sign in:\n1. Go to ${url} and enter this email address (${user.email}).\n2. Type in the six-digit code we email you.\n3. Set up your authenticator app when asked.\n\nThere is no password to create.`,
        html: renderHajjlyEmail({
          origin: this.config.WEB_ORIGIN,
          title: 'You’re invited to Hajjly',
          paragraphs: [
            greeting,
            'An administrator has invited you to join Hajjly. Sign in with this email address and type in the six-digit code we send you. The first time, you’ll also set up an authenticator app. There’s no password to create.',
          ],
          details: {
            rows: [
              { label: 'Your email', value: user.email },
              { label: 'Your role', value: role.charAt(0).toUpperCase() + role.slice(1) },
            ],
          },
          cta: { label: 'Sign in to Hajjly', url },
          reason: 'You’re getting this because a Hajjly administrator added you to the team.',
        }),
      });
    } catch (err) {
      this.logger.warn({ err, userId: user.id }, 'Failed to send invite email; the user can still sign in at /auth');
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
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) throw ApiError.notFound('User not found.');
      if (user.role === 'TRAVELLER' && !user.mfaSecret) throw ApiError.forbidden('This traveller does not use two-step sign-in.');
      await tx.user.update({ where: { id: userId }, data: { mfaSecret: null, mfaRecovery: [] } });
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
