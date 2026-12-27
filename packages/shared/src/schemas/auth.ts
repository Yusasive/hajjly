import type { Preferences } from '../trip';
import type { NextOfKin } from './fulfilment';
import { z } from 'zod';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.'));

const codeSchema = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.');

/** One flow for signing up and signing in: ask for a code, then send it back. */
export const requestCodeSchema = z.object({ email: emailSchema });
export type RequestCodeInput = z.input<typeof requestCodeSchema>;

export const verifyCodeSchema = z.object({ email: emailSchema, code: codeSchema });
export type VerifyCodeInput = z.input<typeof verifyCodeSchema>;

export interface ActiveSessionView {
  familyId: string;
  current: boolean;
  ip: string | null;
  userAgent: string | null;
  lastActiveAt: string;
  expiresAt: string;
}

export interface DataExportResponse {
  exportedAt: string;
  profile: Omit<MeResponse, 'consents'>;
  consents: Array<{ type: string; version: string; granted: boolean; createdAt: string }>;
  bookings: Array<{ id: string; reference: string; status: string; createdAt: string }>;
  supportThreads: Array<{ id: string; subject: string; status: string; createdAt: string }>;
}

export const googleAuthSchema = z.object({
  idToken: z.string().min(20, 'Invalid Google token.').max(4096),
});
export type GoogleAuthInput = z.input<typeof googleAuthSchema>;

export interface CodeRequestResult {
  /** Seconds until another code can be requested. */
  resendAfterSeconds: number;
  /** Seconds until the code expires. */
  expiresInSeconds: number;
}

export interface SessionResult {
  kind: 'SESSION';
  user: MeResponse;
  /** True when the user still needs to complete onboarding. */
  needsOnboarding: boolean;
}

/** Staff and operators get this instead of a session after the email code. */
export interface MfaChallenge {
  kind: 'MFA_REQUIRED';
  /** Short-lived token proving the email code was verified. Send it with the TOTP code. */
  mfaToken: string;
  /** True on first sign-in: call /auth/mfa/enrol to get a secret for the authenticator app. */
  enrolmentRequired: boolean;
}

export type SignInResult = SessionResult | MfaChallenge;

export const mfaTokenSchema = z.object({ mfaToken: z.string().min(20).max(2000) });

export const mfaVerifySchema = z.object({
  mfaToken: z.string().min(20).max(2000),
  /** From the authenticator app, or one of a traveller's recovery codes. */
  code: z.string().trim().toUpperCase().regex(/^(\d{6}|[A-Z0-9]{4,5}-?[A-Z0-9]{4,5})$/, 'Enter the 6-digit code from your authenticator app.'),
});

/** Two-step sign-in is optional for travellers. */
export const twoStepCodeSchema = z.object({ code: codeSchema });
export interface TwoStepStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}
/** Shown once: only hashes are stored. */
export interface RecoveryCodes {
  codes: string[];
}

export interface MfaEnrolment {
  /** Base32 secret for manual entry. */
  secret: string;
  /** otpauth:// URI for the QR code. */
  otpauthUrl: string;
}

export interface MeResponse {
  id: string;
  role: 'TRAVELLER' | 'OPERATOR' | 'AGENT' | 'ADMIN';
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  phoneVerified: boolean;
  emailVerified: boolean;
  profession: string | null;
  city: string | null;
  avatarUrl: string | null;
  interests: string[];
  communityTags: string[];
  onboardedAt: string | null;
  /** Set for operator users: the operator they act for. */
  operatorId: string | null;
  consents: { type: string; version: string; granted: boolean }[];
  whatsapp: string | null;
  nextOfKin: NextOfKin | null;
  preferences: Preferences;
}
