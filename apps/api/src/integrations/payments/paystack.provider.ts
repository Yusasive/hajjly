import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Bank, InitialiseInput, PaymentProvider, ProviderPaymentStatus, VerifiedPayment, WebhookEvent } from './payment.provider';
import { ProviderError } from './payment.provider';

interface PaystackEnvelope<T> {
  status: boolean;
  message: string;
  data: T;
}

/**
 * Paystack adapter (TRD 7.2): split settlement through subaccounts. The
 * transaction goes to the operator's subaccount; `transaction_charge` is the
 * flat service fee Hajjly keeps, so Hajjly's account only ever receives the fee.
 */
export class PaystackProvider implements PaymentProvider {
  readonly name = 'paystack' as const;

  constructor(
    private readonly secretKey: string,
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async initialise(input: InitialiseInput) {
    const data = await this.call<{ authorization_url: string; reference: string }>('POST', '/transaction/initialize', {
      email: input.email,
      amount: input.amountMinor.toString(),
      currency: input.currency,
      reference: input.reference,
      callback_url: input.callbackUrl,
      subaccount: input.subaccountCode,
      transaction_charge: Number(input.hajjlyFeeMinor),
      bearer: input.feeBearer,
      metadata: input.metadata,
    });
    return { authorizationUrl: data.authorization_url, providerReference: data.reference };
  }

  async verify(reference: string): Promise<VerifiedPayment> {
    const d = await this.call<{ status: string; reference: string; amount: number; currency: string; paid_at: string | null; channel: string | null; fees: number | null }>(
      'GET',
      `/transaction/verify/${encodeURIComponent(reference)}`,
    );
    return {
      reference: d.reference,
      status: normaliseStatus(d.status),
      amountMinor: BigInt(d.amount),
      currency: d.currency,
      paidAt: d.paid_at ? new Date(d.paid_at) : null,
      channel: d.channel,
      feesMinor: d.fees == null ? null : BigInt(d.fees),
      raw: d,
    };
  }

  /** x-paystack-signature is the HMAC-SHA512 of the raw body with the secret key. */
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!signature || !/^[a-f0-9]{128}$/i.test(signature)) return false;
    const expected = createHmac('sha512', this.secretKey).update(rawBody).digest();
    return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
  }

  parseWebhook(rawBody: Buffer): WebhookEvent {
    const body = JSON.parse(rawBody.toString('utf8')) as { event: string; data?: { reference?: string; status?: string; transaction_reference?: string; transaction?: { reference?: string } } };
    if (body.event === 'charge.success' && body.data?.reference) return { type: 'CHARGE_SUCCESS', reference: body.data.reference, raw: body };
    if (body.event?.startsWith('refund.')) {
      const ref = body.data?.transaction_reference ?? body.data?.transaction?.reference ?? '';
      return { type: 'REFUND', reference: ref, status: body.event.slice('refund.'.length), raw: body };
    }
    return { type: 'OTHER', name: body.event, raw: body };
  }

  async listBanks(): Promise<Bank[]> {
    const banks = await this.call<{ name: string; code: string; active: boolean }[]>('GET', '/bank?country=nigeria&perPage=100');
    return banks.filter((b) => b.active !== false).map((b) => ({ name: b.name, code: b.code }));
  }

  async resolveAccount(accountNumber: string, bankCode: string) {
    const d = await this.call<{ account_name: string }>('GET', `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`);
    return { accountName: d.account_name };
  }

  async createSubaccount(input: { businessName: string; bankCode: string; accountNumber: string; contactEmail: string }) {
    const d = await this.call<{ subaccount_code: string }>('POST', '/subaccount', {
      business_name: input.businessName,
      settlement_bank: input.bankCode,
      account_number: input.accountNumber,
      percentage_charge: 0, // Hajjly takes a flat transaction_charge per payment instead
      primary_contact_email: input.contactEmail,
    });
    return { subaccountCode: d.subaccount_code };
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, '')}${path}`, {
        method,
        headers: { authorization: `Bearer ${this.secretKey}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new ProviderError(`Paystack unreachable: ${(err as Error).name}`);
    }
    const json = (await res.json().catch(() => null)) as PaystackEnvelope<T> | null;
    if (!res.ok || !json?.status) throw new ProviderError(`Paystack ${method} ${path.split('?')[0]} failed: ${json?.message ?? res.statusText}`, res.status);
    return json.data;
  }
}

function normaliseStatus(s: string): ProviderPaymentStatus {
  if (s === 'success') return 'success';
  if (s === 'failed' || s === 'reversed') return 'failed';
  if (s === 'abandoned') return 'abandoned';
  return 'pending'; // ongoing, pending, processing, queued
}
