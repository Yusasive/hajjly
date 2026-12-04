import { z } from 'zod';
import { normaliseNigerianPhone } from '../phone';

export const otpChannelSchema = z.enum(['PHONE', 'EMAIL']);
export type OtpChannel = z.infer<typeof otpChannelSchema>;

/** Validates and normalises the identifier for its channel. */
const identifierFor = (channel: OtpChannel, value: string): string | null => {
  if (channel === 'PHONE') return normaliseNigerianPhone(value);
  const email = value.trim().toLowerCase();
  return z.email().safeParse(email).success ? email : null;
};

export const otpRequestSchema = z
  .object({
    channel: otpChannelSchema,
    identifier: z.string().trim().min(3).max(254),
  })
  .transform((v, ctx) => {
    const identifier = identifierFor(v.channel, v.identifier);
    if (!identifier) {
      ctx.addIssue({
        code: 'custom',
        path: ['identifier'],
        message: v.channel === 'PHONE' ? 'Enter a valid Nigerian mobile number.' : 'Enter a valid email address.',
      });
      return z.NEVER;
    }
    return { channel: v.channel, identifier };
  });
export type OtpRequest = z.input<typeof otpRequestSchema>;

export const otpVerifySchema = z
  .object({
    channel: otpChannelSchema,
    identifier: z.string().trim().min(3).max(254),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
  })
  .transform((v, ctx) => {
    const identifier = identifierFor(v.channel, v.identifier);
    if (!identifier) {
      ctx.addIssue({ code: 'custom', path: ['identifier'], message: 'Invalid identifier.' });
      return z.NEVER;
    }
    return { channel: v.channel, identifier, code: v.code };
  });
export type OtpVerify = z.input<typeof otpVerifySchema>;

export interface OtpRequestResult {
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

/** Staff and operators get this instead of a session after the email code (TRD 9.1). */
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
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'),
});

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
  interests: string[];
  communityTags: string[];
  onboardedAt: string | null;
  /** Set for operator users: the operator they act for. */
  operatorId: string | null;
  consents: { type: string; version: string; granted: boolean }[];
}
