import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');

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
    TERMII_API_KEY: z.string().optional(),
    TERMII_BASE_URL: z.string().url().optional(),
    TERMII_SENDER_ID: z.string().max(11).default('Hajjly'),
  })
  .superRefine((env, ctx) => {
    const live = env.NODE_ENV === 'staging' || env.NODE_ENV === 'production';
    if (live && env.SMS_PROVIDER === 'log') {
      ctx.addIssue({ code: 'custom', path: ['SMS_PROVIDER'], message: 'log provider is not allowed outside development and test' });
    }
    if (env.SMS_PROVIDER === 'termii' && (!env.TERMII_API_KEY || !env.TERMII_BASE_URL)) {
      ctx.addIssue({ code: 'custom', path: ['TERMII_API_KEY'], message: 'TERMII_API_KEY and TERMII_BASE_URL are required when SMS_PROVIDER=termii' });
    }
    if (live && !env.COOKIE_DOMAIN) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_DOMAIN'], message: 'required in staging and production (e.g. .hajjly.com)' });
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
