import { CircuitBreaker } from '../resilience/circuit-breaker';
import { SmsMessage, SmsProvider } from './sms.provider';

export interface TermiiConfig {
  apiKey: string;
  /** Account-specific base URL from the Termii dashboard, e.g. https://v3.api.termii.com */
  baseUrl: string;
  /** Registered sender ID (TRD 11.2: "Hajjly"). */
  senderId: string;
}

/**
 * Termii SMS adapter (TRD 11.2). OTPs use the DND route so they reach numbers
 * on Nigeria's Do-Not-Disturb list; other messages use the generic route.
 * The API key is never included in errors or logs.
 */
export class TermiiSmsProvider implements SmsProvider {
  private readonly breaker = new CircuitBreaker({
    name: 'termii-sms',
    failureThreshold: 5,
    cooldownMs: 30_000,
    isTransientError: (err) => !(err instanceof Error && /HTTP 4\d\d/.test(err.message)),
  });

  constructor(
    private readonly config: TermiiConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: SmsMessage): Promise<{ providerRef?: string }> {
    return this.breaker.execute(async () => {
      const res = await this.fetchImpl(`${this.config.baseUrl.replace(/\/$/, '')}/api/sms/send`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          api_key: this.config.apiKey,
          to: message.to.replace(/^\+/, ''), // Termii expects 234XXXXXXXXXX
          from: this.config.senderId,
          sms: message.body,
          type: 'plain',
          channel: message.kind === 'OTP' ? 'dnd' : 'generic',
        }),
        signal: AbortSignal.timeout(10_000),
      });

      const body = (await res.json().catch(() => ({}))) as { message_id?: string; message?: string; code?: string };
      if (!res.ok || !body.message_id) {
        throw new Error(`Termii send failed: HTTP ${res.status} ${body.code ?? ''} ${body.message ?? ''}`.trim());
      }
      return { providerRef: body.message_id };
    });
  }
}
