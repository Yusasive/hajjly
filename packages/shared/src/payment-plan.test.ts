import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mostPayments, paymentPlan, paymentsThatFit, planFor, transactionCharge } from './payment-plan';

test('a plan starts today, ends on the final date and adds up exactly', () => {
  for (const count of [1, 2, 3, 6, 7, 10, 39]) {
    const plan = paymentPlan(1_000_000, count, '2027-01-15', '2027-06-14');
    assert.equal(plan.length, count);
    assert.equal(plan.reduce((sum, p) => sum + p.amount, 0), 1_000_000);
    assert.equal(plan[0]!.date, '2027-01-15');
    if (count > 1) assert.equal(plan.at(-1)!.date, '2027-06-14');
    assert.deepEqual([...plan].sort((a, b) => a.date.localeCompare(b.date)), plan);
  }
});

test('matches the dates in the design', () => {
  assert.deepEqual(paymentPlan(3_600_000, 6, '2027-01-15', '2027-06-14').map((p) => p.date), ['2027-01-15', '2027-02-14', '2027-03-16', '2027-04-15', '2027-05-15', '2027-06-14']);
});

test('counts how many payments fit', () => {
  assert.equal(paymentsThatFit('2027-01-15', '2027-06-14', 30), 6);
  assert.equal(paymentsThatFit('2027-01-15', '2027-06-14', 7), 22);
  assert.equal(paymentsThatFit('2027-06-14', '2027-06-01', 7), 1);
});

test('a custom plan ends on the final date and never leaves a stub payment', () => {
  const plan = planFor(360_000_000, { everyDays: 30 }, '2027-01-15', '2027-06-14', 100);
  assert.deepEqual(plan.map((p) => p.date), ['2027-01-15', '2027-02-14', '2027-03-16', '2027-04-15', '2027-05-15', '2027-06-14']);
  assert.equal(plan.reduce((a, p) => a + p.amount, 0), 360_000_000);
  assert.deepEqual(planFor(500, { everyDays: 7 }, '2027-01-15', '2027-01-15'), [{ date: '2027-01-15', amount: 500 }]);
});

test('payments are whole naira, each has its own day, and they add up', () => {
  const plan = planFor(425_000_000, { payments: 7 }, '2027-01-15', '2027-06-14', 100);
  assert.ok(plan.slice(0, -1).every((p) => p.amount % 100 === 0));
  assert.equal(plan.reduce((a, p) => a + p.amount, 0), 425_000_000);
  assert.equal(planFor(1000, { payments: 10 }, '2027-01-15', '2027-01-17').length, 3);
  assert.equal(mostPayments('2027-01-15', '2027-01-17'), 3);
});

test('the transaction charge covers the provider’s own charge exactly, with its waiver and cap', () => {
  const providerTakes = (gross: bigint) => { const fee = (gross * 15n) / 1000n + (gross >= 250_000n ? 10_000n : 0n); return fee > 200_000n ? 200_000n : fee; };
  for (const amount of [100_000n, 240_000n, 246_249n, 246_251n, 250_000n, 5_000_000n, 12_000_000n, 12_700_000n, 60_000_000n]) {
    const gross = amount + transactionCharge(amount);
    const short = amount - (gross - providerTakes(gross));
    assert.ok(short <= 0n && short >= -1n, `${amount}: off by ${short}`);
  }
  assert.equal(transactionCharge(60_000_000n), 200_000n);
});
