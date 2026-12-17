import { createHmac, timingSafeEqual } from 'node:crypto';

export type DeliveryStatus = 'SENT' | 'DELIVERED' | 'FAILED';
export interface DeliveryReport {
  providerRef: string;
  status: DeliveryStatus;
  error?: string;
}

function safeEqualHex(expected: Buffer, given: string): boolean {
  if (!/^[a-f0-9]+$/i.test(given) || given.length !== expected.length * 2) return false;
  return timingSafeEqual(expected, Buffer.from(given, 'hex'));
}

/**
 * WhatsApp Cloud API status webhooks (TRD 11.2). X-Hub-Signature-256 is
 * "sha256=" + HMAC-SHA256 of the raw body with the app secret. Returns null
 * when the signature is wrong.
 */
export function parseWhatsAppStatuses(raw: Buffer, signature: string | undefined, appSecret: string): DeliveryReport[] | null {
  const given = signature?.replace(/^sha256=/, '') ?? '';
  if (!safeEqualHex(createHmac('sha256', appSecret).update(raw).digest(), given)) return null;
  const body = JSON.parse(raw.toString('utf8')) as { entry?: { changes?: { value?: { statuses?: { id: string; status: string; errors?: { title?: string }[] }[] } }[] }[] };
  const out: DeliveryReport[] = [];
  for (const e of body.entry ?? []) {
    for (const c of e.changes ?? []) {
      for (const s of c.value?.statuses ?? []) {
        const status: DeliveryStatus | null = s.status === 'delivered' || s.status === 'read' ? 'DELIVERED' : s.status === 'failed' ? 'FAILED' : s.status === 'sent' ? 'SENT' : null;
        if (status) out.push({ providerRef: s.id, status, error: s.errors?.[0]?.title });
      }
    }
  }
  return out;
}

/**
 * Termii delivery reports. X-Termii-Signature is the HMAC-SHA512 of the raw
 * body with the account's secret key. Field names to be confirmed against a
 * live account (as with the SMS request format in M1).
 */
export function parseTermiiReport(raw: Buffer, signature: string | undefined, secret: string): DeliveryReport[] | null {
  if (!safeEqualHex(createHmac('sha512', secret).update(raw).digest(), signature ?? '')) return null;
  const body = JSON.parse(raw.toString('utf8')) as { message_id?: string; id?: string; status?: string };
  const ref = body.message_id ?? body.id;
  if (!ref || !body.status) return [];
  const s = body.status.toLowerCase();
  const status: DeliveryStatus | null = /undeliver|fail|reject|expire/.test(s) ? 'FAILED' : /deliver/.test(s) ? 'DELIVERED' : /sent/.test(s) ? 'SENT' : null;
  return status ? [{ providerRef: ref, status, error: status === 'FAILED' ? body.status : undefined }] : [];
}
