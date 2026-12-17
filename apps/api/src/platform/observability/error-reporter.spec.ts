import { captureServerException, parseSentryDsn, scrubPii } from './error-reporter';

describe('error-reporter (Sentry envelope + PII scrubbing)', () => {
  it('parses valid Sentry DSNs and rejects blank/malformed values', () => {
    expect(parseSentryDsn(undefined)).toBeNull();
    expect(parseSentryDsn('')).toBeNull();
    expect(parseSentryDsn('not-a-url')).toBeNull();

    expect(parseSentryDsn('https://abc123@o42.ingest.sentry.io/999')).toEqual({
      dsn: 'https://abc123@o42.ingest.sentry.io/999',
      publicKey: 'abc123',
      envelopeUrl: 'https://o42.ingest.sentry.io/api/999/envelope/',
    });
  });

  it('scrubs emails, Nigerian phone numbers, JWTs, Bearer tokens, and Paystack keys', () => {
    const raw =
      'Failed for amina.bello@example.com (+2348012345678 / 08098765432) with Bearer secret_tok_123 sk_live_abc123 and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig';
    const scrubbed = scrubPii(raw);
    expect(scrubbed).not.toContain('amina.bello@example.com');
    expect(scrubbed).not.toContain('2348012345678');
    expect(scrubbed).not.toContain('08098765432');
    expect(scrubbed).not.toContain('secret_tok_123');
    expect(scrubbed).not.toContain('sk_live_abc123');
    expect(scrubbed).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(scrubbed).toContain('[email]');
    expect(scrubbed).toContain('[phone]');
    expect(scrubbed).toContain('Bearer [redacted]');
    expect(scrubbed).toContain('[paystack_key]');
    expect(scrubbed).toContain('[jwt]');
  });

  it('sends a scrubbed envelope when DSN is set and no-ops when unset', () => {
    const mockFetch = jest.fn().mockResolvedValue({ ok: true });
    captureServerException(new Error('Noop'), { dsn: '', fetchImpl: mockFetch as unknown as typeof fetch });
    expect(mockFetch).not.toHaveBeenCalled();

    captureServerException(new Error('Charge failed for yusuf@hajjly.com'), {
      dsn: 'https://key123@sentry.example.com/7',
      environment: 'staging',
      tags: { component: 'http' },
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://sentry.example.com/api/7/envelope/');
    expect(String(init.body)).not.toContain('yusuf@hajjly.com');
    expect(String(init.body)).toContain('[email]');
  });
});
