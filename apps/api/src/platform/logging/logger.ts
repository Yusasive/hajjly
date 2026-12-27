import { randomUUID } from 'node:crypto';
import type { Params } from 'nestjs-pino';
import type { AppConfig } from '../config/config';

/**
 * Paths that must never reach logs (TRD 13: no passport numbers, NIN, OTPs or tokens).
 * Wildcards cover these keys at any of the first three levels of a logged object.
 */
const SENSITIVE_KEYS = [
  'code',
  'otp',
  'token',
  'accessToken',
  'refreshToken',
  'password',
  'newPassword',
  'passwordHash',
  'idToken',
  'mfaSecret',
  'mfaToken',
  'secret',
  'otpauthUrl',
  'codes',
  'recoveryCodes',
  'accountNumber',
  'bankReference',
  'nin',
  'passportNumber',
  'groupInviteUrl',
  'authorization',
  'cookie',
];

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  ...SENSITIVE_KEYS.flatMap((k) => [k, `*.${k}`, `*.*.${k}`]),
];

/** Pretty logs only in local development, and only if the dev dependency is installed. */
function prettyAvailable(): boolean {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export function loggerParams(config: AppConfig): Params {
  return {
    pinoHttp: {
      level: config.LOG_LEVEL,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      autoLogging: { ignore: (req) => req.url === '/api/v1/health' },
      transport: config.NODE_ENV === 'development' && prettyAvailable() ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
    },
  };
}
