/**
 * Payment provider adapter (TRD 7.1). Domain code depends only on this, so
 * Flutterwave (Phase 2) is a second implementation, not a rewrite.
 */
export interface InitialiseInput {
  reference: string;
  email: string;
  amountMinor: bigint;
  currency: 'NGN';
  /** Operator's subaccount: the package price settles there (TRD 7.2). */
  subaccountCode: string;
  /** Flat amount Hajjly keeps: the service fee. */
  hajjlyFeeMinor: bigint;
  feeBearer: 'account' | 'subaccount';
  callbackUrl: string;
  /** Only these ways to pay. Everything the provider offers when empty. */
  channels?: string[];
  metadata: Record<string, string>;
}

export type ProviderPaymentStatus = 'success' | 'failed' | 'abandoned' | 'pending';

export interface VerifiedPayment {
  reference: string;
  status: ProviderPaymentStatus;
  amountMinor: bigint;
  currency: string;
  paidAt: Date | null;
  channel: string | null;
  /** Provider's processing fee, if reported. */
  feesMinor: bigint | null;
  raw: unknown;
}

export type WebhookEvent =
  | { type: 'CHARGE_SUCCESS'; reference: string; raw: unknown }
  /** Refund events: only hints. The worker asks the provider for the refund before changing anything. */
  | { type: 'REFUND'; reference: string; status: string; refundId: string | null; merchantNote: string | null; raw: unknown }
  | { type: 'DISPUTE'; disputeId: string; reference: string | null; amountMinor: bigint; currency: string; dueAt: Date | null; reason: string; raw: unknown }
  | { type: 'OTHER'; name: string; raw: unknown };

export interface Bank {
  name: string;
  code: string;
}

export type ProviderRefundStatus = 'pending' | 'processing' | 'processed' | 'failed';

export interface ProviderRefund {
  id: string;
  status: ProviderRefundStatus;
  amountMinor: bigint;
  transactionReference: string | null;
  /** We put our refund ID here, so a refund can be found again after a crash. */
  merchantNote: string | null;
}

/** Nightly reconciliation (TRD 7.7): what the provider says happened in a period. */
export interface ProviderTransaction {
  reference: string;
  status: ProviderPaymentStatus;
  amountMinor: bigint;
  paidAt: Date | null;
}

export interface ProviderSettlement {
  id: string;
  status: string;
  totalMinor: bigint;
  settledAt: Date | null;
}

export interface PaymentProvider {
  readonly name: 'paystack' | 'flutterwave';
  initialise(input: InitialiseInput): Promise<{ authorizationUrl: string; providerReference: string }>;
  verify(reference: string): Promise<VerifiedPayment>;
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean;
  parseWebhook(rawBody: Buffer): WebhookEvent;
  listBanks(): Promise<Bank[]>;
  resolveAccount(accountNumber: string, bankCode: string): Promise<{ accountName: string }>;
  createSubaccount(input: { businessName: string; bankCode: string; accountNumber: string; contactEmail: string }): Promise<{ subaccountCode: string }>;
  /** TRD 7.6 step 4. Not idempotent at the provider: callers check listRefunds first. */
  refund(input: { transactionReference: string; amountMinor: bigint; merchantNote: string; customerNote: string }): Promise<ProviderRefund>;
  getRefund(id: string): Promise<ProviderRefund>;
  listRefunds(transactionReference: string): Promise<ProviderRefund[]>;
  listTransactions(from: Date, to: Date): Promise<ProviderTransaction[]>;
  listRefundsBetween(from: Date, to: Date): Promise<ProviderRefund[]>;
  listSettlements(from: Date, to: Date): Promise<ProviderSettlement[]>;
  /** Transaction references paid out in one settlement. */
  listSettlementTransactions(settlementId: string): Promise<{ reference: string; amountMinor: bigint }[]>;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

/** Thrown for provider failures; the API maps it to 502 PROVIDER_ERROR. Never contains secrets. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
