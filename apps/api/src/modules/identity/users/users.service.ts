import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type Role, type User } from '@prisma/client';
import { CONSENT_VERSIONS, type ConsentType, type MeResponse, type OtpChannel, type RecordConsent } from '@hajjly/shared';
import type { z } from 'zod';
import type { updateProfileSchema } from '@hajjly/shared';
import { AuditService } from '../../../platform/audit/audit.service';
import { ApiError } from '../../../platform/http/api-error';
import { OutboxService } from '../../../platform/outbox/outbox.service';
import { PrismaService } from '../../../platform/prisma/prisma.service';

type ProfileUpdate = z.output<typeof updateProfileSchema>;

const PROFILE_FIELDS = ['firstName', 'lastName', 'profession', 'city', 'interests', 'communityTags'] as const;
const pickProfile = (u: User) => Object.fromEntries(PROFILE_FIELDS.map((k) => [k, u[k]]));

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /** Called after a successful OTP: returns the user, creating a traveller on first sign-in. */
  async findOrCreateVerified(channel: OtpChannel, identifier: string): Promise<User> {
    const where: Prisma.UserWhereUniqueInput = channel === 'PHONE' ? { phone: identifier } : { email: identifier };
    const verified = channel === 'PHONE' ? { phoneVerified: true } : { emailVerified: true };

    const existing = await this.prisma.user.findUnique({ where });
    if (existing) {
      const alreadyVerified = channel === 'PHONE' ? existing.phoneVerified : existing.emailVerified;
      return alreadyVerified ? existing : this.prisma.user.update({ where: { id: existing.id }, data: verified });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { ...(channel === 'PHONE' ? { phone: identifier } : { email: identifier }), ...verified } });
        await this.audit.record(tx, { action: 'USER_REGISTERED', entityType: 'User', entityId: user.id, actorId: user.id, actorRole: user.role, after: { channel } });
        await this.outbox.write(tx, { eventType: 'user.registered', aggregateType: 'User', aggregateId: user.id, payload: { userId: user.id, channel } });
        return user;
      });
    } catch (err) {
      // Two first sign-ins raced: the other request created the user.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return this.prisma.user.findUniqueOrThrow({ where });
      }
      throw err;
    }
  }

  async getMe(userId: string): Promise<MeResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { consents: { orderBy: { createdAt: 'desc' } } },
    });
    if (!user) throw ApiError.unauthenticated();

    const latest = new Map<string, { type: string; version: string; granted: boolean }>();
    for (const c of user.consents) if (!latest.has(c.type)) latest.set(c.type, { type: c.type, version: c.version, granted: c.granted });

    return {
      id: user.id,
      role: user.role,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      email: user.email,
      phoneVerified: user.phoneVerified,
      emailVerified: user.emailVerified,
      profession: user.profession,
      city: user.city,
      interests: user.interests,
      communityTags: user.communityTags,
      onboardedAt: user.onboardedAt?.toISOString() ?? null,
      operatorId: user.operatorId,
      consents: [...latest.values()],
    };
  }

  /** Onboarding is complete once the profile is filled and the current privacy notice is accepted. */
  needsOnboarding(me: MeResponse): boolean {
    const privacy = me.consents.find((c) => c.type === 'PRIVACY_NOTICE');
    return !me.onboardedAt || !privacy?.granted || privacy.version !== CONSENT_VERSIONS.PRIVACY_NOTICE;
  }

  async updateProfile(userId: string, data: ProfileUpdate): Promise<MeResponse> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const firstTime = !before.onboardedAt;
      const after = await tx.user.update({
        where: { id: userId },
        data: {
          firstName: data.firstName,
          lastName: data.lastName,
          profession: data.profession ?? null,
          city: data.city ?? null,
          interests: data.interests,
          communityTags: data.communityTags,
          ...(firstTime ? { onboardedAt: new Date() } : {}),
        },
      });
      await this.audit.record(tx, { action: 'USER_PROFILE_UPDATED', entityType: 'User', entityId: userId, before: pickProfile(before), after: pickProfile(after) });
      if (firstTime) {
        await this.outbox.write(tx, { eventType: 'user.onboarded', aggregateType: 'User', aggregateId: userId, payload: { userId } });
      }
    });
    return this.getMe(userId);
  }

  // ------------------------------------------------------------ Notifications (Engagement context)

  /** Who a message can reach, and on which channels they allow (PRD 9). */
  async contacts(ids: string[]): Promise<Contact[]> {
    if (!ids.length) return [];
    return this.prisma.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, status: true, operatorId: true, notificationChannels: true },
    });
  }

  /** Active users of a role (e.g. admins for refund alerts) or of an operator. */
  async activeUserIds(filter: { role?: Role; operatorId?: string }): Promise<string[]> {
    const rows = await this.prisma.user.findMany({ where: { status: 'ACTIVE', ...(filter.role ? { role: filter.role } : {}), ...(filter.operatorId ? { operatorId: filter.operatorId } : {}) }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async setNotificationChannels(userId: string, channels: string[]): Promise<string[]> {
    const u = await this.prisma.user.update({ where: { id: userId }, data: { notificationChannels: [...new Set(channels)] }, select: { notificationChannels: true } });
    return u.notificationChannels;
  }

  /** True when the user's latest answer for this consent is "granted" at the current version. */
  async hasCurrentConsent(userId: string, type: ConsentType): Promise<boolean> {
    const latest = await this.prisma.consent.findFirst({ where: { userId, type }, orderBy: { createdAt: 'desc' } });
    return !!latest?.granted && latest.version === CONSENT_VERSIONS[type];
  }

  async recordConsent(userId: string, consent: RecordConsent): Promise<MeResponse> {
    if (consent.version !== CONSENT_VERSIONS[consent.type]) {
      throw new ApiError('VALIDATION_FAILED', 'This notice has been updated. Please review the latest version.', HttpStatus.BAD_REQUEST, {
        currentVersion: CONSENT_VERSIONS[consent.type],
      });
    }
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.consent.create({ data: { userId, ...consent } });
      await this.audit.record(tx, { action: consent.granted ? 'CONSENT_GRANTED' : 'CONSENT_WITHDRAWN', entityType: 'Consent', entityId: row.id, after: consent });
    });
    return this.getMe(userId);
  }
}

export interface Contact {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  role: Role;
  status: string;
  operatorId: string | null;
  notificationChannels: string[];
}
