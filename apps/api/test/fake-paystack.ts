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
}

/**
 * A small stand-in for the Paystack API, so tests exercise the real adapter over HTTP.
 * Shapes follow Paystack's documented envelopes: { status, message, data }.
 */
export class FakePaystack {
  readonly secret = 'sk_test_hajjlyfake';
  readonly txns = new Map<string, Txn>();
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
    send(404, { status: false, message: 'Not found' });
  }
}
