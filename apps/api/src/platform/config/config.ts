import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');

/** An optional setting where a blank line in .env (KEY=) means "not set". */
const blankIsUnset = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    WEB_ORIGIN: z.string().url(),
    COOKIE_DOMAIN: z.string().optional().transform((v) => v || undefined),
    JWT_ACCESS_SECRET: secret,
    OTP_PEPPER: secret,
    /** id:base64(32 bytes), comma-separated. The first key encrypts; all decrypt (rotation). */
    FIELD_ENCRYPTION_KEYS: z.string().regex(/^[\w-]+:[A-Za-z0-9+/]{43}=(,[\w-]+:[A-Za-z0-9+/]{43}=)*$/, 'must be id:base64(32 bytes)[,...]'),
    SMTP_URL: z.string().url(),
    EMAIL_FROM: z.string().min(3),
    SMS_PROVIDER: z.enum(['log', 'termii']).default('log'),
    TERMII_API_KEY: blankIsUnset(z.string()),
    TERMII_BASE_URL: blankIsUnset(z.string().url()),
    TERMII_SENDER_ID: z.string().max(11).default('Hajjly'),
    /** Termii delivery report signature secret (TRD 11.2). Without it, /webhooks/termii answers 401. */
    TERMII_WEBHOOK_SECRET: blankIsUnset(z.string().min(8)),
    /** TRD 11.2. "off" until Meta approves the templates; "log" is development only. */
    WHATSAPP_PROVIDER: z.enum(['off', 'log', 'cloud']).default('off'),
    WHATSAPP_TOKEN: blankIsUnset(z.string()),
    WHATSAPP_PHONE_NUMBER_ID: blankIsUnset(z.string()),
    WHATSAPP_APP_SECRET: blankIsUnset(z.string()),
    WHATSAPP_VERIFY_TOKEN: blankIsUnset(z.string().min(8)),
    WHATSAPP_API_VERSION: z.string().default('v21.0'),
    WHATSAPP_LANGUAGE: z.string().default('en'),
    /** Paystack secret key (sk_test_… or sk_live_…). Without it, payment endpoints answer 503. */
    PAYSTACK_SECRET_KEY: blankIsUnset(z.string().regex(/^sk_(test|live)_\w+$/)),
    PAYSTACK_BASE_URL: z.string().url().default('https://api.paystack.co'),
    /** TRD 7.2 / ADR-009: who pays Paystack's processing fee. Default Hajjly ("account"). */
    PAYSTACK_FEE_BEARER: z.enum(['account', 'subaccount']).default('account'),
    AWS_REGION: z.string().default('eu-west-1'),
    /** LocalStack in development (http://localhost:4566). Unset in AWS. */
    S3_ENDPOINT: blankIsUnset(z.string().url()),
    RECEIPTS_BUCKET: z.string().default('hajjly-local-receipts'),
    DOCUMENTS_BUCKET: z.string().default('hajjly-local-documents'),
    /**
     * TRD 7.6 four-eyes rule: refunds above this many kobo need a second admin.
     * Default 0 means every refund does, until the business sets the threshold (M6 gate).
     */
    REFUND_APPROVAL_THRESHOLD_MINOR: z.string().regex(/^\d{1,15}$/).default('0').transform((v) => BigInt(v)),
    /** TRD 8.1 step 6. "none" skips the scan and is refused outside development and test. */
    MALWARE_SCANNER: z.enum(['none', 'clamav']).default('none'),
    CLAMAV_HOST: z.string().default('localhost'),
    CLAMAV_PORT: z.coerce.number().int().default(3310),
    /** Optional Sentry DSN for error tracking (TRD 15). Blank disables Sentry. */
    SENTRY_DSN: blankIsUnset(z.string().url()),
    /** Optional Google OAuth 2.0 Client ID for traveller Google SSO. Blank returns 503 on /auth/google. */
    GOOGLE_CLIENT_ID: blankIsUnset(z.string().min(10)),
  })
  .superRefine((env, ctx) => {
    const live = env.NODE_ENV === 'staging' || env.NODE_ENV === 'production';
    if (live && env.SMS_PROVIDER === 'log') {
      ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'log provider is not allowed outside development and test' });
    }
    if (env.SMS_PROVIDER === 'termii' && (!env.TERMII_API_KEY || !env.TERMII_BASE_URL)) {
      ctx.addIssue({ code: 'custom', path: ['TERMII_API_KEY'], message: 'TERMII_API_KEY and TERMII_BASE_URL are required when SMS_PROVIDER=termii' });
    }
    if (live && !env.PAYSTACK_SECRET_KEY) {
      ctx.addIssue({ code: 'custom', path: ['PAYSTACK_SECRET_KEY'], message: 'required in staging and production' });
    }
    if (env.NODE_ENV === 'production' && env.PAYSTACK_SECRET_KEY?.startsWith('sk_test_')) {
      ctx.addIssue({ code: 'custom', path: ['PAYSTACK_SECRET_KEY'], message: 'production must use a live key' });
    }
    if (live && env.WHATSAPP_PROVIDER === 'log') {
      ctx.addIssue({ code: 'custom', path: ['WHATSAPP_PROVIDER'], message: 'log provider is not allowed outside development and test (use off or cloud)' });
    }
    if (env.WHATSAPP_PROVIDER === 'cloud' && (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_APP_SECRET)) {
      ctx.addIssue({ code: 'custom', path: ['WHATSAPP_TOKEN'], message: 'WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_APP_SECRET are required when WHATSAPP_PROVIDER=cloud' });
    }
    if (live && env.MALWARE_SCANNER === 'none') {
      ctx.addIssue({ code: 'custom', path: ['MALWARE_SCANNER'], message: 'documents must be scanned in staging and production (clamav)' });
    }
    if (live && !env.COOKIE_DOMAIN) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_DOMAIN'], message: 'required in staging and production (e.g. .hajjly.com)' });
    }
    if (live && /change-me/i.test(env.JWT_ACCESS_SECRET)) {
      ctx.addIssue({ code: 'custom', path: ['JWT_ACCESS_SECRET'], message: 'must not use a placeholder secret in staging or production' });
    }
    if (live && /change-me/i.test(env.OTP_PEPPER)) {
      ctx.addIssue({ code: 'custom', path: ['OTP_PEPPER'], message: 'must not use a placeholder pepper in staging or production' });
    }
    if (live && env.FIELD_ENCRYPTION_KEYS.split(',').some((entry) => entry.split(':')[1] === 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')) {
      ctx.addIssue({ code: 'custom', path: ['FIELD_ENCRYPTION_KEYS'], message: 'must not use an all-zero encryption key in staging or production' });
    }
  });

export type AppConfig = z.infer<typeof schema> & {
  isProduction: boolean;
  secureCookies: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${lines}`);
  }
  const c = parsed.data;
  return {
    ...c,
    isProduction: c.NODE_ENV === 'production',
    secureCookies: c.NODE_ENV === 'staging' || c.NODE_ENV === 'production',
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
