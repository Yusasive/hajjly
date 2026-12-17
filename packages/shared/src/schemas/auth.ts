import { z } from 'zod';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.'));

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be 128 characters or fewer.')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must include at least one letter and one number.');

const codeSchema = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.');

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
});
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(128),
});
export type LoginInput = z.input<typeof loginSchema>;

export const verifyEmailSchema = z.object({
  email: emailSchema,
  code: codeSchema,
});
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>;

export const resendVerificationSchema = z.object({
  email: emailSchema,
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  email: emailSchema,
  code: codeSchema,
  newPassword: passwordSchema,
});
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.').max(128),
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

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

export interface RegisterResult extends CodeRequestResult {
  email: string;
  verificationRequired: true;
}

export interface SessionResult {
  kind: 'SESSION';
  user: MeResponse;
  /** True when the user still needs to complete onboarding. */
  needsOnboarding: boolean;
}

/** Staff and operators get this instead of a session after password verification. */
export interface MfaChallenge {
  kind: 'MFA_REQUIRED';
  /** Short-lived token proving the password was verified. Send it with the TOTP code. */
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
  avatarUrl: string | null;
  interests: string[];
  communityTags: string[];
  onboardedAt: string | null;
  /** Set for operator users: the operator they act for. */
  operatorId: string | null;
  consents: { type: string; version: string; granted: boolean }[];
}
