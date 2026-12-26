import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseNigerianPhone } from './phone';
import { formatMoney } from './money';
import { requestCodeSchema, verifyCodeSchema } from './schemas/auth';

test('normalises common Nigerian phone formats', () => {
  for (const input of ['08031234567', '8031234567', '2348031234567', '+234 803 123 4567', '0803-123-4567']) {
    assert.equal(normaliseNigerianPhone(input), '+2348031234567', input);
  }
});

test('rejects non-mobile and malformed numbers', () => {
  for (const input of ['0123456789', '01234567890', '+14155550100', 'abc', '0803123456']) {
    assert.equal(normaliseNigerianPhone(input), null, input);
  }
});

test('formats kobo as naira', () => {
  assert.equal(formatMoney({ amountMinor: '45000000', currency: 'NGN' }), '₦450,000.00');
  assert.equal(formatMoney({ amountMinor: '5', currency: 'NGN' }), '₦0.05');
});

test('sign-in schemas normalise email and require a 6-digit code', () => {
  assert.equal(requestCodeSchema.parse({ email: ' Aisha@Example.com ' }).email, 'aisha@example.com');
  assert.equal(requestCodeSchema.safeParse({ email: 'not-an-email' }).success, false);
  assert.equal(verifyCodeSchema.parse({ email: ' Aisha@Example.com ', code: '012345' }).email, 'aisha@example.com');
  assert.equal(verifyCodeSchema.safeParse({ email: 'aisha@example.com', code: '12345' }).success, false);
});
