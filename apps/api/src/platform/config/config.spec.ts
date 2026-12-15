import { loadConfig } from './config';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'http://localhost:3000',
  JWT_ACCESS_SECRET: 'x'.repeat(40),
  OTP_PEPPER: 'y'.repeat(40),
  FIELD_ENCRYPTION_KEYS: 'k1:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
  SMTP_URL: 'smtp://localhost:1025',
  EMAIL_FROM: 'Hajjly <x@hajjly.com>',
};

describe('loadConfig', () => {
  it('treats blank optional settings as unset (a fresh .env from .env.example boots)', () => {
    const c = loadConfig({ ...base, PAYSTACK_SECRET_KEY: '', S3_ENDPOINT: '', TERMII_API_KEY: '', TERMII_BASE_URL: '' });
    expect(c.PAYSTACK_SECRET_KEY).toBeUndefined();
    expect(c.S3_ENDPOINT).toBeUndefined();
  });

  it('refuses unsafe settings in staging and production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'staging', SMS_PROVIDER: 'log', COOKIE_DOMAIN: '.hajjly.com', PAYSTACK_SECRET_KEY: 'sk_test_abc' })).toThrow(/SMS_PROVIDER/);
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', SMS_PROVIDER: 'termii', TERMII_API_KEY: 'k', TERMII_BASE_URL: 'https://v3.api.termii.com', COOKIE_DOMAIN: '.hajjly.com', PAYSTACK_SECRET_KEY: 'sk_test_abc' })).toThrow(/live key/);
    expect(() => loadConfig({ ...base, NODE_ENV: 'staging', SMS_PROVIDER: 'termii', TERMII_API_KEY: 'k', TERMII_BASE_URL: 'https://v3.api.termii.com', COOKIE_DOMAIN: '.hajjly.com' })).toThrow(/PAYSTACK_SECRET_KEY/);
    const staging = { ...base, NODE_ENV: 'staging', SMS_PROVIDER: 'termii', TERMII_API_KEY: 'k', TERMII_BASE_URL: 'https://v3.api.termii.com', COOKIE_DOMAIN: '.hajjly.com', PAYSTACK_SECRET_KEY: 'sk_test_abc' };
    expect(() => loadConfig(staging)).toThrow(/MALWARE_SCANNER/);
    expect(loadConfig({ ...staging, MALWARE_SCANNER: 'clamav' }).MALWARE_SCANNER).toBe('clamav');
  });
});
