// One error shape for every API response (TRD 10.1).

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'CSRF_FAILED',
  'OTP_INVALID',
  'OTP_EXPIRED',
  'OTP_TOO_MANY_ATTEMPTS',
  'OTP_RESEND_TOO_SOON',
  'SESSION_REVOKED',
  'MFA_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'MFA_INVALID',
  'INVALID_TRANSITION',
  'PRECONDITION_FAILED',
  'COHORT_FULL',
  'COHORT_CLOSED',
  'ALREADY_BOOKED',
  'PAYMENTS_UNAVAILABLE',
  'PAYMENT_WINDOW_TOO_SHORT',
  'TERMS_NOT_ACCEPTED',
  'PROVIDER_ERROR',
  'UPLOAD_INCOMPLETE',
  'FILE_REJECTED',
  'DOCUMENTS_INCOMPLETE',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details: Record<string, unknown>;
  };
}
