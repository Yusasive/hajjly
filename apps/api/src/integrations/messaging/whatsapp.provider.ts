/** WhatsApp adapter (TRD 11.2). Only Meta-approved templates can be sent to users outside a chat window. */
export interface WhatsAppMessage {
  /** E.164 */
  to: string;
  /** Approved template name at Meta, e.g. payment_received */
  template: string;
  language: string;
  params: string[];
}

export interface WhatsAppProvider {
  /** False when WhatsApp is switched off: callers skip the channel. */
  readonly enabled: boolean;
  send(message: WhatsAppMessage): Promise<{ providerRef?: string }>;
}

export const WHATSAPP_PROVIDER = Symbol('WHATSAPP_PROVIDER');

/** WhatsApp not set up (no approved templates yet): the channel is skipped. Allowed everywhere. */
export class OffWhatsAppProvider implements WhatsAppProvider {
  readonly enabled = false;
  async send(): Promise<{ providerRef?: string }> {
    throw new Error('WhatsApp is switched off');
  }
}

/** Development only: prints the message. Refused in staging and production. */
export class LogWhatsAppProvider implements WhatsAppProvider {
  readonly enabled = true;
  async send(m: WhatsAppMessage): Promise<{ providerRef?: string }> {
    console.log(`\n[dev whatsapp] to ${m.to}: ${m.template}(${m.params.join(' | ')})\n`);
    return { providerRef: `log-${Date.now()}` };
  }
}

/** WhatsApp Cloud API: POST /{phone-number-id}/messages with a template. */
export class CloudWhatsAppProvider implements WhatsAppProvider {
  readonly enabled = true;
  constructor(
    private readonly config: { token: string; phoneNumberId: string; apiVersion: string },
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(m: WhatsAppMessage): Promise<{ providerRef?: string }> {
    const res = await this.fetchImpl(`https://graph.facebook.com/${this.config.apiVersion}/${this.config.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.config.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: m.to.replace(/^\+/, ''),
        type: 'template',
        template: { name: m.template, language: { code: m.language }, components: [{ type: 'body', parameters: m.params.map((text) => ({ type: 'text', text })) }] },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok || !body.messages?.[0]?.id) throw new Error(`WhatsApp send failed: HTTP ${res.status} ${body.error?.code ?? ''} ${body.error?.message ?? ''}`.trim());
    return { providerRef: body.messages[0].id };
  }
}
