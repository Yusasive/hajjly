import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

interface Txn {
  reference: string;
  amount: number;
  email: string;
  subaccount: string;
  transaction_charge: number;
  bearer: string;
  callback_url: string;
  currency: string;
  status: 'abandoned' | 'success' | 'failed';
  paidAmount?: number;
  paidAt?: string;
}

/**
 * A small stand-in for the Paystack API, so tests exercise the real adapter over HTTP.
 * Shapes follow Paystack's documented envelopes: { status, message, data }.
 */
interface FakeRefund {
  createdAt?: string;
  id: number;
  reference: string;
  amount: number;
  status: 'pending' | 'processing' | 'processed' | 'failed';
  merchant_note: string | null;
}

export class FakePaystack {
  readonly secret = 'sk_test_hajjlyfake';
  readonly txns = new Map<string, Txn>();
  readonly refunds = new Map<number, FakeRefund>();
  /** Every POST /refund call, including refused ones. */
  refundCalls = 0;
  /** Make POST /refund answer 400 (e.g. the transaction was already reversed). */
  refuseRefunds = false;
  readonly subaccounts: Record<string, unknown>[] = [];
  down = false;
  private server!: Server;
  url = '';

  async start(): Promise<this> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  stop(): Promise<void> {
    return new Promise((r) => this.server.close(() => r()));
  }

  /** The customer completes checkout (optionally paying a different amount). */
  pay(reference: string, amount?: number): void {
    const t = this.txns.get(reference);
    if (!t) throw new Error(`unknown reference ${reference}`);
    t.status = 'success';
    t.paidAmount = amount ?? t.amount;
    t.paidAt = new Date().toISOString();
  }

  /** Settlements for reconciliation tests: which transactions each one paid out. */
  readonly settlements: { id: number; total_amount: number; status: string; settled_at: string; references: string[] }[] = [];

  /** A successful transaction created outside checkout (fixtures for refund tests). */
  addPaid(reference: string, amount: number, paidAt = new Date()): void {
    this.txns.set(reference, { reference, amount, paidAmount: amount, email: 'x@example.com', subaccount: 'ACCT_x', transaction_charge: 0, bearer: 'account', callback_url: '', currency: 'NGN', status: 'success', paidAt: paidAt.toISOString() });
  }

  /** Paystack finishes (or fails) a refund. */
  settleRefund(id: number, status: 'processed' | 'failed'): void {
    this.refunds.get(id)!.status = status;
  }

  /** A refund.* webhook, as Paystack sends it after settling. */
  refundWebhook(id: number, secret = this.secret): { body: string; signature: string } {
    const r = this.refunds.get(id)!;
    const body = JSON.stringify({ event: `refund.${r.status}`, data: { status: r.status, transaction_reference: r.reference, refund_reference: String(r.id), amount: r.amount, merchant_note: r.merchant_note } });
    return { body, signature: createHmac('sha512', secret).update(body).digest('hex') };
  }

  /** A charge.success webhook body and its signature, as Paystack would send them. */
  webhook(reference: string, secret = this.secret): { body: string; signature: string } {
    const t = this.txns.get(reference);
    const body = JSON.stringify({ event: 'charge.success', data: { reference, amount: t?.paidAmount ?? t?.amount, currency: 'NGN', status: 'success' } });
    return { body, signature: createHmac('sha512', secret).update(body).digest('hex') };
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (this.down) return send(503, { status: false, message: 'Service unavailable' });
    if (req.headers.authorization !== `Bearer ${this.secret}`) return send(401, { status: false, message: 'Invalid key' });

    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const url = new URL(req.url!, 'http://x');

    if (req.method === 'POST' && url.pathname === '/transaction/initialize') {
      const t: Txn = { ...body, amount: Number(body.amount), status: 'abandoned' };
      this.txns.set(t.reference, t);
      return send(200, { status: true, message: 'Authorization URL created', data: { authorization_url: `https://checkout.paystack.test/${t.reference}`, access_code: 'ac', reference: t.reference } });
    }
    const verify = url.pathname.match(/^\/transaction\/verify\/(.+)$/);
    if (req.method === 'GET' && verify) {
      const t = this.txns.get(decodeURIComponent(verify[1]!));
      if (!t) return send(400, { status: false, message: 'Transaction reference not found' });
      return send(200, {
        status: true,
        message: 'Verification successful',
        data: { status: t.status, reference: t.reference, amount: t.paidAmount ?? t.amount, currency: t.currency ?? 'NGN', paid_at: t.status === 'success' ? new Date().toISOString() : null, channel: 'card', fees: 15000 },
      });
    }
    if (req.method === 'GET' && url.pathname === '/bank') {
      return send(200, { status: true, message: 'Banks retrieved', data: [{ name: 'Guaranty Trust Bank', code: '058', active: true }, { name: 'Access Bank', code: '044', active: true }] });
    }
    if (req.method === 'GET' && url.pathname === '/bank/resolve') {
      return send(200, { status: true, message: 'Account number resolved', data: { account_number: url.searchParams.get('account_number'), account_name: 'SAMPLE TRAVELS LIMITED' } });
    }
    if (req.method === 'POST' && url.pathname === '/subaccount') {
      this.subaccounts.push(body);
      return send(200, { status: true, message: 'Subaccount created', data: { subaccount_code: `ACCT_fake${this.subaccounts.length}` } });
    }
    if (req.method === 'POST' && url.pathname === '/refund') {
      this.refundCalls++;
      const t = this.txns.get(body.transaction);
      if (!t || t.status !== 'success') return send(400, { status: false, message: 'Transaction not found' });
      if (this.refuseRefunds) return send(400, { status: false, message: 'Transaction has been fully reversed' });
      const already = [...this.refunds.values()].filter((r) => r.reference === t.reference && r.status !== 'failed').reduce((a, r) => a + r.amount, 0);
      if (Number(body.amount) + already > (t.paidAmount ?? t.amount)) return send(400, { status: false, message: 'Refund amount cannot be more than the transaction amount' });
      const r: FakeRefund = { id: 1000 + this.refunds.size, reference: t.reference, amount: Number(body.amount), status: 'pending', merchant_note: body.merchant_note ?? null, createdAt: new Date().toISOString() };
      this.refunds.set(r.id, r);
      return send(200, { status: true, message: 'Refund has been queued for processing', data: { id: r.id, status: r.status, amount: r.amount, currency: 'NGN', merchant_note: r.merchant_note, transaction: { id: 1, reference: t.reference } } });
    }
    const refundById = url.pathname.match(/^\/refund\/(\d+)$/);
    if (req.method === 'GET' && refundById) {
      const r = this.refunds.get(Number(refundById[1]));
      if (!r) return send(404, { status: false, message: 'Refund not found' });
      return send(200, { status: true, message: 'Refund retrieved', data: { id: r.id, status: r.status, amount: r.amount, merchant_note: r.merchant_note, transaction: 1 } });
    }
    const inPeriod = (iso?: string) => !!iso && iso >= (url.searchParams.get('from') ?? '') && iso < (url.searchParams.get('to') ?? '~');
    const page = <T>(rows: T[]) => {
      const per = Number(url.searchParams.get('perPage') ?? 50);
      const n = Number(url.searchParams.get('page') ?? 1);
      return { data: rows.slice((n - 1) * per, n * per), meta: { total: rows.length, page: n, pageCount: Math.max(1, Math.ceil(rows.length / per)) } };
    };
    if (req.method === 'GET' && url.pathname === '/transaction') {
      const rows = [...this.txns.values()].filter((t) => t.status === 'success' && inPeriod(t.paidAt)).map((t) => ({ reference: t.reference, status: t.status, amount: t.paidAmount ?? t.amount, paid_at: t.paidAt }));
      return send(200, { status: true, message: 'Transactions retrieved', ...page(rows) });
    }
    if (req.method === 'GET' && url.pathname === '/settlement') {
      return send(200, { status: true, message: 'Settlements retrieved', ...page(this.settlements.filter((s) => inPeriod(s.settled_at))) });
    }
    const settlementTxns = url.pathname.match(/^\/settlement\/(\d+)\/transactions$/);
    if (req.method === 'GET' && settlementTxns) {
      const s = this.settlements.find((x) => x.id === Number(settlementTxns[1]));
      const rows = (s?.references ?? []).map((ref) => ({ reference: ref, amount: this.txns.get(ref)?.paidAmount ?? 0 }));
      return send(200, { status: true, message: 'Settlement transactions retrieved', ...page(rows) });
    }
    if (req.method === 'GET' && url.pathname === '/refund' && url.searchParams.get('from')) {
      const rows = [...this.refunds.values()].filter((r) => inPeriod(r.createdAt)).map((r) => ({ id: r.id, status: r.status, amount: r.amount, merchant_note: r.merchant_note, transaction: 1 }));
      return send(200, { status: true, message: 'Refunds retrieved', ...page(rows) });
    }
    if (req.method === 'GET' && url.pathname === '/refund') {
      const ref = url.searchParams.get('transaction');
      const rows = [...this.refunds.values()].filter((r) => r.reference === ref);
      return send(200, { status: true, message: 'Refunds retrieved', data: rows.map((r) => ({ id: r.id, status: r.status, amount: r.amount, merchant_note: r.merchant_note, transaction: 1 })) });
    }
    send(404, { status: false, message: 'Not found' });
  }
}
