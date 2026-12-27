import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type Role, type User } from '@prisma/client';
import { CONSENT_VERSIONS, DEFAULT_PREFERENCES, MFA_ROLES, type ConsentType, type DataExportResponse, type MeResponse, type NextOfKin, type Preferences, type RecordConsent } from '@hajjly/shared';
import type { z } from 'zod';
import type { preferencesSchema, profileDetailsSchema, updateProfileSchema } from '@hajjly/shared';
import type { GoogleIdentity } from '../../../integrations/google/google-auth.provider';
import { AuditService } from '../../../platform/audit/audit.service';
import { FieldCipher } from '../../../platform/crypto/field-cipher';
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
    private readonly cipher: FieldCipher,
  ) {}

  /**
   * The account behind an email address whose code was just verified. Creates a
   * traveller for a new address; staff and operators exist only by invitation.
   */
  async findOrCreateByVerifiedEmail(email: string): Promise<User> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { email } });
        if (existing && (existing.emailVerified || existing.status !== 'ACTIVE')) return existing;
        const user = existing
          ? await tx.user.update({ where: { id: existing.id }, data: { emailVerified: true } })
          : await tx.user.create({ data: { email, emailVerified: true } });
        if (user.role === 'TRAVELLER') {
          await this.audit.record(tx, { action: 'USER_REGISTERED', entityType: 'User', entityId: user.id, actorId: user.id, actorRole: user.role, after: { method: 'EMAIL_CODE' } });
          await this.outbox.write(tx, { eventType: 'user.registered', aggregateType: 'User', aggregateId: user.id, payload: { userId: user.id, method: 'EMAIL_CODE' } });
        }
        return user;
      });
    } catch (err) {
      // Another sign-in created the same account a moment earlier.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return this.prisma.user.findUniqueOrThrow({ where: { email } });
      }
      throw err;
    }
  }

  /** Finds or creates a traveller account from a verified Google ID token. Rejects staff/operator roles. */
  async findOrCreateGoogleTraveller(identity: GoogleIdentity): Promise<User> {
    const bySub = await this.prisma.user.findUnique({ where: { googleSub: identity.sub } });
    const existing = bySub ?? (await this.prisma.user.findUnique({ where: { email: identity.email } }));

    if (existing) {
      if (existing.status !== 'ACTIVE') {
        throw ApiError.forbidden('This account is suspended. Contact support.');
      }
      if (MFA_ROLES.includes(existing.role)) {
        throw new ApiError('GOOGLE_SSO_NOT_ALLOWED', 'Staff and operator accounts must sign in with an email code.', HttpStatus.FORBIDDEN);
      }
      if (existing.googleSub && existing.googleSub !== identity.sub) {
        throw new ApiError('CONFLICT', 'This email is already linked to a different Google account.', HttpStatus.CONFLICT);
      }
      return this.prisma.user.update({
        where: { id: existing.id },
        data: {
          googleSub: identity.sub,
          emailVerified: true,
          ...(existing.firstName ? {} : identity.firstName ? { firstName: identity.firstName } : {}),
          ...(existing.lastName ? {} : identity.lastName ? { lastName: identity.lastName } : {}),
        },
      });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: identity.email,
            googleSub: identity.sub,
            emailVerified: true,
            firstName: identity.firstName ?? null,
            lastName: identity.lastName ?? null,
          },
        });
        await this.audit.record(tx, { action: 'USER_REGISTERED', entityType: 'User', entityId: user.id, actorId: user.id, actorRole: user.role, after: { method: 'GOOGLE_SSO' } });
        await this.outbox.write(tx, { eventType: 'user.registered', aggregateType: 'User', aggregateId: user.id, payload: { userId: user.id, method: 'GOOGLE_SSO' } });
        return user;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return this.prisma.user.findUniqueOrThrow({ where: { email: identity.email } });
      }
      throw err;
    }
  }

  /** NDPA DSAR export: structured personal data snapshot with audit trail (never includes passwordHash/mfaSecret). */
  async exportUserData(userId: string): Promise<DataExportResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        consents: { orderBy: { createdAt: 'desc' } },
        bookings: { select: { id: true, reference: true, status: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
        supportThreads: { select: { id: true, subject: true, status: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!user) throw ApiError.unauthenticated();

    await this.prisma.$transaction((tx) =>
      this.audit.record(tx, { action: 'DATA_EXPORTED', entityType: 'User', entityId: userId, actorId: userId, actorRole: user.role }),
    );

    return {
      exportedAt: new Date().toISOString(),
      profile: {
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
        avatarUrl: user.avatarUrl,
        interests: user.interests,
        communityTags: user.communityTags,
        onboardedAt: user.onboardedAt?.toISOString() ?? null,
        operatorId: user.operatorId,
        whatsapp: user.whatsapp,
        nextOfKin: user.nextOfKin ? (JSON.parse(this.cipher.decrypt(user.nextOfKin)) as NextOfKin) : null,
        preferences: { ...DEFAULT_PREFERENCES, ...((user.preferences as Partial<Preferences> | null) ?? {}) },
      },
      consents: user.consents.map((c) => ({ type: c.type, version: c.version, granted: c.granted, createdAt: c.createdAt.toISOString() })),
      bookings: user.bookings.map((b) => ({ id: b.id, reference: b.reference, status: b.status, createdAt: b.createdAt.toISOString() })),
      supportThreads: user.supportThreads.map((t) => ({ id: t.id, subject: t.subject, status: t.status, createdAt: t.createdAt.toISOString() })),
    };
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
      avatarUrl: user.avatarUrl,
      interests: user.interests,
      communityTags: user.communityTags,
      onboardedAt: user.onboardedAt?.toISOString() ?? null,
      operatorId: user.operatorId,
      consents: [...latest.values()],
      whatsapp: user.whatsapp,
      nextOfKin: user.nextOfKin ? (JSON.parse(this.cipher.decrypt(user.nextOfKin)) as NextOfKin) : null,
      preferences: { ...DEFAULT_PREFERENCES, ...((user.preferences as Partial<Preferences> | null) ?? {}) },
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

  /** WhatsApp number and next of kin, each saved on its own. */
  async updateDetails(userId: string, input: z.output<typeof profileDetailsSchema>): Promise<MeResponse> {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.whatsapp === undefined ? {} : { whatsapp: input.whatsapp || null }),
          ...(input.nextOfKin === undefined ? {} : { nextOfKin: input.nextOfKin ? this.cipher.encrypt(JSON.stringify(input.nextOfKin)) : null }),
        },
      });
      await this.audit.record(tx, { action: 'USER_PROFILE_UPDATED', entityType: 'User', entityId: userId, after: { changed: Object.keys(input) } });
    });
    return this.getMe(userId);
  }

  async setPreferences(userId: string, preferences: z.output<typeof preferencesSchema>): Promise<MeResponse> {
    await this.prisma.user.update({ where: { id: userId }, data: { preferences } });
    return this.getMe(userId);
  }

  async updateAvatar(userId: string, avatarUrl: string | null): Promise<MeResponse> {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { avatarUrl } });
      await this.audit.record(tx, {
        action: avatarUrl ? 'PROFILE_AVATAR_UPDATED' : 'PROFILE_AVATAR_REMOVED',
        entityType: 'User',
        entityId: userId,
      });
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
