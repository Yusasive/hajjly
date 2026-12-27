import { createHmac, timingSafeEqual } from 'node:crypto';
import { CircuitBreaker, CircuitOpenError } from '../resilience/circuit-breaker';
import type { Bank, InitialiseInput, PaymentProvider, ProviderPaymentStatus, ProviderRefund, ProviderRefundStatus, ProviderSettlement, ProviderTransaction, VerifiedPayment, WebhookEvent } from './payment.provider';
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
  private readonly breaker = new CircuitBreaker({
    name: 'paystack',
    failureThreshold: 5,
    cooldownMs: 30_000,
    isTransientError: (err) => !(err instanceof ProviderError && err.status !== undefined && err.status >= 400 && err.status < 500),
  });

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
      ...(input.channels ? { channels: input.channels } : {}),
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
    const body = JSON.parse(rawBody.toString('utf8')) as {
      event: string;
      data?: {
        reference?: string;
        status?: string;
        transaction_reference?: string;
        transaction?: { reference?: string; amount?: number; currency?: string };
        id?: number | string;
        refund_reference?: string;
        merchant_note?: string | null;
        refund_amount?: number;
        currency?: string;
        dueAt?: string;
        due_at?: string;
        reason?: string;
      };
    };
    if (body.event === 'charge.success' && body.data?.reference) return { type: 'CHARGE_SUCCESS', reference: body.data.reference, raw: body };
    if (body.event?.startsWith('refund.')) {
      const ref = body.data?.transaction_reference ?? body.data?.transaction?.reference ?? '';
      const id = body.data?.id ?? body.data?.refund_reference;
      return { type: 'REFUND', reference: ref, status: body.event.slice('refund.'.length), refundId: id == null ? null : String(id), merchantNote: body.data?.merchant_note ?? null, raw: body };
    }
    if (body.event?.startsWith('charge.dispute.')) {
      const d = body.data;
      const dueStr = d?.dueAt ?? d?.due_at;
      return {
        type: 'DISPUTE',
        disputeId: String(d?.id ?? ''),
        reference: d?.transaction?.reference ?? d?.reference ?? null,
        amountMinor: BigInt(d?.refund_amount ?? d?.transaction?.amount ?? 0),
        currency: d?.currency ?? d?.transaction?.currency ?? 'NGN',
        dueAt: dueStr ? new Date(dueStr) : null,
        reason: d?.reason ?? body.event,
        raw: body,
      };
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

  async refund(input: { transactionReference: string; amountMinor: bigint; merchantNote: string; customerNote: string }): Promise<ProviderRefund> {
    const d = await this.call<PaystackRefund>('POST', '/refund', {
      transaction: input.transactionReference,
      amount: input.amountMinor.toString(),
      currency: 'NGN',
      merchant_note: input.merchantNote,
      customer_note: input.customerNote,
    });
    return toRefund(d, input.transactionReference);
  }

  async getRefund(id: string): Promise<ProviderRefund> {
    return toRefund(await this.call<PaystackRefund>('GET', `/refund/${encodeURIComponent(id)}`));
  }

  async listRefunds(transactionReference: string): Promise<ProviderRefund[]> {
    const rows = await this.call<PaystackRefund[]>('GET', `/refund?transaction=${encodeURIComponent(transactionReference)}&perPage=100`);
    return rows.map((r) => toRefund(r, transactionReference));
  }

  async listTransactions(from: Date, to: Date): Promise<ProviderTransaction[]> {
    const rows = await this.pages<{ reference: string; status: string; amount: number; paid_at: string | null }>(`/transaction?status=success&from=${from.toISOString()}&to=${to.toISOString()}`);
    return rows.map((t) => ({ reference: t.reference, status: normaliseStatus(t.status), amountMinor: BigInt(t.amount), paidAt: t.paid_at ? new Date(t.paid_at) : null }));
  }

  async listRefundsBetween(from: Date, to: Date): Promise<ProviderRefund[]> {
    return (await this.pages<PaystackRefund>(`/refund?from=${from.toISOString()}&to=${to.toISOString()}`)).map((r) => toRefund(r));
  }

  async listSettlements(from: Date, to: Date): Promise<ProviderSettlement[]> {
    const rows = await this.pages<{ id: number | string; status: string; total_amount: number; settlement_date?: string | null; settled_at?: string | null }>(`/settlement?from=${from.toISOString()}&to=${to.toISOString()}`);
    return rows.map((s) => ({ id: String(s.id), status: s.status, totalMinor: BigInt(s.total_amount), settledAt: s.settled_at ?? s.settlement_date ? new Date((s.settled_at ?? s.settlement_date)!) : null }));
  }

  async listSettlementTransactions(settlementId: string): Promise<{ reference: string; amountMinor: bigint }[]> {
    const rows = await this.pages<{ reference: string; amount: number }>(`/settlement/${encodeURIComponent(settlementId)}/transactions?`);
    return rows.map((t) => ({ reference: t.reference, amountMinor: BigInt(t.amount) }));
  }

  /** Follows Paystack's page meta until the last page (100 per page, capped at 50 pages). */
  private async pages<T>(pathWithQuery: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= 50; page++) {
      const sep = pathWithQuery.endsWith('?') ? '' : '&';
      const { data, meta } = await this.callWithMeta<T[]>(`${pathWithQuery}${sep}perPage=100&page=${page}`);
      out.push(...data);
      if (!meta?.pageCount || page >= meta.pageCount || data.length === 0) break;
    }
    return out;
  }

  private async callWithMeta<T>(path: string): Promise<{ data: T; meta?: { pageCount?: number } }> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, '')}${path}`, { headers: { authorization: `Bearer ${this.secretKey}` }, signal: AbortSignal.timeout(30_000) });
    } catch (err) {
      throw new ProviderError(`Paystack unreachable: ${(err as Error).name}`);
    }
    const json = (await res.json().catch(() => null)) as (PaystackEnvelope<T> & { meta?: { pageCount?: number } }) | null;
    if (!res.ok || !json?.status) throw new ProviderError(`Paystack GET ${path.split('?')[0]} failed: ${json?.message ?? res.statusText}`, res.status);
    return { data: json.data, meta: json.meta };
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    try {
      return await this.breaker.execute(async () => {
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
      });
    } catch (err) {
      if (err instanceof CircuitOpenError) throw new ProviderError(err.message, 503);
      throw err;
    }
  }
}

function normaliseStatus(s: string): ProviderPaymentStatus {
  if (s === 'success') return 'success';
  if (s === 'failed' || s === 'reversed') return 'failed';
  if (s === 'abandoned') return 'abandoned';
  return 'pending'; // ongoing, pending, processing, queued
}

/**
 * Paystack refund objects. `transaction` is an object on create and a numeric ID
 * on fetch and list, so the reference is taken from whichever is present.
 * Field names to be confirmed against test-mode responses (as for M4).
 */
interface PaystackRefund {
  id: number | string;
  status: string;
  amount: number | string;
  merchant_note?: string | null;
  transaction?: { reference?: string } | number | string;
  transaction_reference?: string;
}

function toRefund(d: PaystackRefund, fallbackReference?: string): ProviderRefund {
  const ref = typeof d.transaction === 'object' && d.transaction ? d.transaction.reference : undefined;
  return {
    id: String(d.id),
    status: normaliseRefundStatus(d.status),
    amountMinor: BigInt(d.amount),
    transactionReference: ref ?? d.transaction_reference ?? fallbackReference ?? null,
    merchantNote: d.merchant_note ?? null,
  };
}

function normaliseRefundStatus(s: string): ProviderRefundStatus {
  if (s === 'processed') return 'processed';
  if (s === 'failed' || s === 'reversed') return 'failed';
  if (s === 'processing') return 'processing';
  return 'pending'; // pending, needs-attention, queued
}
