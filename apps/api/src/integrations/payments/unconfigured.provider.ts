import { HttpStatus } from '@nestjs/common';
import { ApiError } from '../../platform/http/api-error';
import type { PaymentProvider } from './payment.provider';

const off = () => new ApiError('PAYMENTS_UNAVAILABLE', 'Online payment is not set up in this environment.', HttpStatus.SERVICE_UNAVAILABLE);

/** Local development without Paystack keys: everything else works, payments say so clearly. */
export class UnconfiguredPaymentProvider implements PaymentProvider {
  readonly name = 'paystack' as const;
  initialise(): never { throw off(); }
  verify(): never { throw off(); }
  verifyWebhookSignature(): boolean { return false; }
  parseWebhook(): never { throw off(); }
  listBanks(): never { throw off(); }
  resolveAccount(): never { throw off(); }
  createSubaccount(): never { throw off(); }
  refund(): never { throw off(); }
  getRefund(): never { throw off(); }
  listRefunds(): never { throw off(); }
  listTransactions(): never { throw off(); }
  listRefundsBetween(): never { throw off(); }
  listSettlements(): never { throw off(); }
  listSettlementTransactions(): never { throw off(); }
}
