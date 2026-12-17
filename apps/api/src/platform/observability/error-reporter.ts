import { randomBytes } from 'node:crypto';
import { requestContext } from '../context/request-context';

export interface ParsedSentryDsn {
  envelopeUrl: string;
  publicKey: string;
  dsn: string;
}

/** Parses a standard Sentry DSN (`https://<key>@<host>/<projectId>`). Returns null if empty/invalid. */
export function parseSentryDsn(dsn: string | undefined): ParsedSentryDsn | null {
  if (!dsn?.trim()) return null;
  try {
    const url = new URL(dsn.trim());
    const publicKey = url.username;
    const projectId = url.pathname.replace(/^\/+/, '').split('/')[0];
    if (!publicKey || !projectId || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
    const basePath = url.pathname.replace(new RegExp(`/${projectId}/?$`), '');
    return {
      dsn: dsn.trim(),
      publicKey,
      envelopeUrl: `${url.protocol}//${url.host}${basePath}/api/${projectId}/envelope/`,
    };
  } catch {
    return null;
  }
}

/**
 * Redacts PII and credentials before sending error payloads to an external tracker
 * (TRD 15.1 / NDPA). Matches emails, Nigerian/E.164 phone numbers, JWTs, Bearer tokens,
 * and Paystack secret keys.
 */
export function scrubPii(input: string): string {
  return input
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[jwt]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\bsk_(live|test)_[A-Za-z0-9]+/gi, '[paystack_key]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?234|0)[789][01]\d{8}\b/g, '[phone]');
}

/**
 * Non-blocking, PII-scrubbed Sentry Envelope reporter. No-ops cleanly when SENTRY_DSN is unset.
 */
export function captureServerException(
  err: unknown,
  opts: { dsn?: string; environment?: string; tags?: Record<string, string>; fetchImpl?: typeof fetch } = {},
): void {
  const parsed = parseSentryDsn(opts.dsn ?? process.env.SENTRY_DSN);
  if (!parsed) return;

  const ctx = requestContext.get();
  const errorObj = err instanceof Error ? err : new Error(String(err));
  const eventId = randomBytes(16).toString('hex');
  const envelopeHeader = JSON.stringify({ event_id: eventId, dsn: parsed.dsn, sent_at: new Date().toISOString() });
  const itemHeader = JSON.stringify({ type: 'event' });
  const eventPayload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'node',
    level: 'error',
    environment: opts.environment ?? process.env.NODE_ENV ?? 'development',
    tags: {
      ...(ctx.requestId ? { request_id: ctx.requestId } : {}),
      ...(ctx.actorRole ? { actor_role: ctx.actorRole } : {}),
      ...opts.tags,
    },
    exception: {
      values: [
        {
          type: errorObj.name || 'Error',
          value: scrubPii(errorObj.message || 'Unknown error'),
          stacktrace: errorObj.stack
            ? { frames: [{ filename: 'stack', function: scrubPii(errorObj.stack).slice(0, 4000) }] }
            : undefined,
        },
      ],
    },
  });

  const body = `${envelopeHeader}\n${itemHeader}\n${eventPayload}\n`;
  const fetchFn = opts.fetchImpl ?? fetch;
  void fetchFn(parsed.envelopeUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-sentry-envelope',
      'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=hajjly-api/0.1.0`,
    },
    body,
    signal: AbortSignal.timeout(3_000),
  }).catch(() => undefined);
}
