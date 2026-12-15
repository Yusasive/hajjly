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
  | { type: 'REFUND'; reference: string; status: string; raw: unknown }
  | { type: 'OTHER'; name: string; raw: unknown };

export interface Bank {
  name: string;
  code: string;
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
