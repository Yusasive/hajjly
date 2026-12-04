// Mirrors of database enums that the web app also needs. Keep in step with
// apps/api/prisma/schema.prisma. Values are uppercase snake case (TRD 4.1).

export const ROLES = ['TRAVELLER', 'OPERATOR', 'AGENT', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

/** Roles that must use MFA on every new device (TRD 9.1). */
export const MFA_ROLES: readonly Role[] = ['OPERATOR', 'AGENT', 'ADMIN'];

export const CONSENT_TYPES = ['PRIVACY_NOTICE', 'DOCUMENT_STORAGE', 'ANALYTICS', 'MARKETING'] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

/** Current versions of the notices a user consents to. Bump when the text changes. */
export const CONSENT_VERSIONS: Record<ConsentType, string> = {
  PRIVACY_NOTICE: '2026-12-01',
  DOCUMENT_STORAGE: '2026-12-01',
  ANALYTICS: '2026-12-01',
  MARKETING: '2026-12-01',
};

export const COMMUNITY_TAGS = ['TECH', 'DOCTORS', 'STUDENTS', 'FINANCE', 'CREATIVES', 'OPEN'] as const;
export type CommunityTag = (typeof COMMUNITY_TAGS)[number];
