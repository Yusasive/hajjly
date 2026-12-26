import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_REFUND_SCHEDULE } from './catalogue-defaults';
import { calculateRefund, daysBeforeDeparture, ruleFor, type RefundInput } from './refunds';

// DEFAULT_REFUND_SCHEDULE: 61+ days 90% + fee; 30-60 days 50%, no fee; under 30 days 0%.
const base: RefundInput = {
  cause: 'TRAVELLER',
  schedule: DEFAULT_REFUND_SCHEDULE,
  packagePriceMinor: 420_000_000n, // ₦4,200,000
  serviceFeeMinor: 5_000_000n, // ₦50,000
  paidMinor: 425_000_000n,
  alreadyRefundedMinor: 0n,
  departureDate: '2027-03-01',
  at: new Date('2027-01-01T10:00:00Z'),
};
const at = (daysBefore: number) => new Date(Date.parse('2027-03-01T00:00:00Z') - daysBefore * 86_400_000 - 3_600_000); // an hour before the day boundary: exactly daysBefore whole days

test('days before departure count whole days to the start of departure day', () => {
  assert.equal(daysBeforeDeparture('2027-03-01', new Date('2027-01-01T10:00:00Z')), 58);
  assert.equal(daysBeforeDeparture('2027-03-01', new Date('2027-02-28T23:59:00Z')), 0);
  assert.equal(daysBeforeDeparture('2027-03-01', new Date('2027-03-01T08:00:00Z')), -1);
});

test('the schedule row is the highest minimum not above the days left, at each boundary', () => {
  assert.equal(ruleFor(DEFAULT_REFUND_SCHEDULE, 61)?.percentOfPackage, 90);
  assert.equal(ruleFor(DEFAULT_REFUND_SCHEDULE, 60)?.percentOfPackage, 50);
  assert.equal(ruleFor(DEFAULT_REFUND_SCHEDULE, 30)?.percentOfPackage, 50);
  assert.equal(ruleFor(DEFAULT_REFUND_SCHEDULE, 29)?.percentOfPackage, 0);
  assert.equal(ruleFor(DEFAULT_REFUND_SCHEDULE, 0)?.percentOfPackage, 0);
  assert.equal(ruleFor(DEFAULT_REFUND_SCHEDULE, -1), null);
});

test('traveller cancellation follows the schedule snapshot', () => {
  const early = calculateRefund({ ...base, at: at(61) });
  assert.deepEqual([early.packageRefundMinor, early.serviceFeeRefundMinor, early.amountMinor], ['378000000', '5000000', '383000000']);
  assert.match(early.explanation, /90% of the package price and the service fee/);
  const mid = calculateRefund({ ...base, at: at(45) });
  assert.deepEqual([mid.amountMinor, mid.serviceFeeRefundMinor], ['210000000', '0']);
  const late = calculateRefund({ ...base, at: at(10) });
  assert.equal(late.amountMinor, '0');
  const after = calculateRefund({ ...base, at: new Date('2027-03-02T00:00:00Z') });
  assert.equal(after.rule, null);
  assert.match(after.explanation, /after departure/);
});

test('percentages round down to the kobo, never up', () => {
  const r = calculateRefund({ ...base, packagePriceMinor: 333n, serviceFeeMinor: 0n, paidMinor: 333n, at: at(61) });
  assert.equal(r.amountMinor, '299'); // 90% of 333 = 299.7
});

test('cohort cancellation, operator rejection and payment issues refund everything', () => {
  for (const cause of ['COHORT_CANCELLED', 'OPERATOR_REJECTED', 'PAYMENT_ISSUE'] as const) {
    assert.equal(calculateRefund({ ...base, cause, at: at(5) }).amountMinor, '425000000', cause);
  }
});

test('visa refusal refunds the package less the operator costs, not the fee', () => {
  const r = calculateRefund({ ...base, cause: 'VISA_REFUSED', operatorCostsMinor: 20_000_000n, at: at(5) });
  assert.deepEqual([r.packageRefundMinor, r.serviceFeeRefundMinor, r.amountMinor, r.operatorCostsMinor], ['400000000', '0', '400000000', '20000000']);
  assert.match(r.explanation, /less ₦200,000/);
  assert.equal(calculateRefund({ ...base, cause: 'VISA_REFUSED', operatorCostsMinor: 999_000_000n }).amountMinor, '0');
});

test('never more than what is left after earlier refunds', () => {
  const r = calculateRefund({ ...base, cause: 'COHORT_CANCELLED', alreadyRefundedMinor: 400_000_000n });
  assert.equal(r.amountMinor, '25000000');
  assert.equal(r.capped, true);
  assert.match(r.explanation, /Limited to ₦250,000/);
  assert.equal(calculateRefund({ ...base, cause: 'COHORT_CANCELLED', alreadyRefundedMinor: 500_000_000n }).amountMinor, '0');
});

test('a part-paid seat: the operator’s costs come out of what was paid', () => {
  const half = calculateRefund({ ...base, paidMinor: 212_500_000n, at: at(61) });
  assert.deepEqual([half.amountMinor, half.keptMinor], ['170500000', '42000000']); // 10% of the package is kept
  assert.equal(calculateRefund({ ...base, paidMinor: 30_000_000n, at: at(61) }).amountMinor, '0');
  assert.equal(calculateRefund({ ...base, cause: 'COHORT_CANCELLED', paidMinor: 30_000_000n }).amountMinor, '30000000');
});

test('moving to a cheaper trip refunds only the difference', () => {
  assert.equal(calculateRefund({ ...base, cause: 'PRICE_DIFFERENCE', paidMinor: 430_000_000n }).amountMinor, '5000000');
  assert.equal(calculateRefund({ ...base, cause: 'PRICE_DIFFERENCE', paidMinor: 430_000_000n, alreadyRefundedMinor: 5_000_000n }).amountMinor, '0');
});
