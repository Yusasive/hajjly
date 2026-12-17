/**
 * Lightweight, PII-scrubbed browser Sentry Envelope reporter (S3).
 * Active only when NEXT_PUBLIC_SENTRY_DSN is configured.
 */
function scrub(input: string): string {
  return input
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[jwt]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?234|0)[789][01]\d{8}\b/g, '[phone]');
}

export function captureClientException(err: Error & { digest?: string }): void {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;
  try {
    const url = new URL(dsn);
    const publicKey = url.username;
    const projectId = url.pathname.replace(/^\/+/, '').split('/')[0];
    if (!publicKey || !projectId) return;

    const eventId = Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const envelopeUrl = `${url.protocol}//${url.host}/api/${projectId}/envelope/?sentry_version=7&sentry_key=${encodeURIComponent(publicKey)}`;
    const body = [
      JSON.stringify({ event_id: eventId, dsn, sent_at: new Date().toISOString() }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify({
        event_id: eventId,
        timestamp: Math.floor(Date.now() / 1000),
        platform: 'javascript',
        level: 'error',
        tags: { ...(err.digest ? { next_digest: err.digest } : {}) },
        exception: {
          values: [{ type: err.name || 'Error', value: scrub(err.message || 'Client error') }],
        },
      }),
    ].join('\n');

    void fetch(envelopeUrl, { method: 'POST', body, keepalive: true }).catch(() => undefined);
  } catch {
    // Never let error reporting break the fallback UI.
  }
}
