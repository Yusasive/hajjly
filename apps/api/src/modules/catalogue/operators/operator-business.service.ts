import { HttpStatus, Injectable } from '@nestjs/common';
import type { InviteTeamMember, OperatorBusinessView, OperatorTeamRole, UpdateBusiness } from '@hajjly/shared';
import { AuditService } from '../../../platform/audit/audit.service';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { StaffUsersService, type AuthUser } from '../../identity';

@Injectable()
export class OperatorBusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly staffUsers: StaffUsersService,
  ) {}

  private requireOperatorId(user: AuthUser): string {
    if (!user.operatorId) throw ApiError.notFound('Operator workspace not found.');
    return user.operatorId;
  }

  /** Restricts business settings, legal agreement acceptance, and team management to OWNER accounts. */
  private async requireOwner(user: AuthUser): Promise<string> {
    const operatorId = this.requireOperatorId(user);
    const member = await this.prisma.user.findUnique({ where: { id: user.id }, select: { operatorRole: true } });
    if (member?.operatorRole === 'OWNER') return operatorId;
    if (!member?.operatorRole) {
      // Backwards-compatible fallback for legacy accounts created before operatorRole was populated:
      // treat the earliest active member of the operator as OWNER.
      const first = await this.prisma.user.findFirst({
        where: { operatorId, status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (first?.id === user.id) return operatorId;
    }
    throw ApiError.forbidden('Only an operator owner can change business settings, agreements, or team access.');
  }

  async get(user: AuthUser): Promise<OperatorBusinessView> {
    const operatorId = this.requireOperatorId(user);
    const op = await this.prisma.operator.findUnique({
      where: { id: operatorId },
      include: {
        users: {
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'asc' },
          include: {
            refreshTokens: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
          },
        },
      },
    });
    if (!op) throw ApiError.notFound('Operator not found.');

    return {
      id: op.id,
      name: op.name,
      city: op.city,
      contactEmail: op.contactEmail,
      contactPhone: op.contactPhone,
      about: op.about,
      licenceNumber: op.licenceNumber,
      licenceExpiresAt: op.licenceExpiresAt?.toISOString().slice(0, 10) ?? null,
      licenceFileKey: op.licenceFileKey,
      bankName: op.bankName,
      bankAccountLast4: op.bankAccountLast4,
      paystackSubaccount: op.paystackSubaccount,
      status: op.status,
      agreementAcceptedAt: op.agreementAcceptedAt?.toISOString() ?? null,
      team: op.users.map((u, idx) => ({
        id: u.id,
        name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || 'Team member',
        email: u.email,
        operatorRole: (u.operatorRole as OperatorTeamRole | null) ?? (idx === 0 ? 'OWNER' : 'OPERATIONS'),
        mfaEnrolled: !!u.mfaSecret,
        lastActiveAt: u.refreshTokens[0]?.createdAt.toISOString() ?? null,
        isCurrentUser: u.id === user.id,
      })),
    };
  }

  async update(user: AuthUser, input: UpdateBusiness): Promise<OperatorBusinessView> {
    const operatorId = await this.requireOwner(user);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.operator.findUnique({ where: { id: operatorId } });
      if (!before) throw ApiError.notFound('Operator not found.');
      await tx.operator.update({
        where: { id: operatorId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.city !== undefined ? { city: input.city || null } : {}),
          ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
          ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
          ...(input.about !== undefined ? { about: input.about || null } : {}),
        },
      });
      await this.audit.record(tx, {
        action: 'OPERATOR_UPDATED',
        entityType: 'Operator',
        entityId: operatorId,
        before: { name: before.name, city: before.city, contactEmail: before.contactEmail, contactPhone: before.contactPhone },
        after: input,
      });
    });
    return this.get(user);
  }

  async acceptAgreement(user: AuthUser): Promise<OperatorBusinessView> {
    const operatorId = await this.requireOwner(user);
    await this.prisma.$transaction(async (tx) => {
      const op = await tx.operator.findUnique({ where: { id: operatorId } });
      if (!op) throw ApiError.notFound('Operator not found.');
      if (!op.agreementAcceptedAt) {
        const now = new Date();
        await tx.operator.update({
          where: { id: operatorId },
          data: { agreementAcceptedAt: now, agreementAcceptedById: user.id },
        });
        await this.audit.record(tx, {
          action: 'OPERATOR_AGREEMENT_ACCEPTED',
          entityType: 'Operator',
          entityId: operatorId,
          after: { acceptedById: user.id, acceptedAt: now.toISOString() },
        });
      }
    });
    return this.get(user);
  }

  async inviteMember(user: AuthUser, input: InviteTeamMember): Promise<OperatorBusinessView> {
    const operatorId = await this.requireOwner(user);
    const localPart = input.email.split('@')[0] ?? 'Member';
    const firstName = input.firstName?.trim() || localPart.slice(0, 1).toUpperCase() + localPart.slice(1);
    const lastName = input.lastName?.trim() || 'Team';
    const role = input.operatorRole ?? 'OPERATIONS';

    const invited = await this.prisma.$transaction(async (tx) => {
      const person = await this.staffUsers.invite(tx, {
        email: input.email,
        firstName,
        lastName,
        role: 'OPERATOR',
        operatorId,
      });
      await tx.user.update({ where: { id: person.id }, data: { operatorRole: role } });
      await this.audit.record(tx, {
        action: 'OPERATOR_TEAM_INVITED',
        entityType: 'Operator',
        entityId: operatorId,
        after: { invitedUserId: person.id, operatorRole: role },
      });
      return person;
    });
    await this.staffUsers.sendInviteEmail(invited);
    return this.get(user);
  }

  async removeMember(user: AuthUser, targetUserId: string): Promise<OperatorBusinessView> {
    const operatorId = await this.requireOwner(user);
    if (targetUserId === user.id) {
      throw new ApiError('CONFLICT', 'You cannot remove yourself from the team.', HttpStatus.CONFLICT);
    }
    const target = await this.prisma.user.findFirst({ where: { id: targetUserId, operatorId, status: 'ACTIVE' } });
    if (!target) throw ApiError.notFound('Team member not found.');
    if (target.operatorRole === 'OWNER') {
      throw new ApiError('CONFLICT', 'An owner cannot be removed here. Ask Hajjly if you need to change the owner.', HttpStatus.CONFLICT);
    }
    await this.staffUsers.setStatus(user.id, targetUserId, 'SUSPENDED');
    await this.prisma.$transaction((tx) =>
      this.audit.record(tx, {
        action: 'OPERATOR_TEAM_REMOVED',
        entityType: 'Operator',
        entityId: operatorId,
        after: { removedUserId: targetUserId },
      }),
    );
    return this.get(user);
  }
}
