import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeRefundSchedule } from './refunds';
import { minorToNairaInput, parseNairaToMinor } from './money';
import { DEFAULT_REFUND_SCHEDULE, createPackageSchema, refundScheduleSchema } from './schemas/package';
import { proposeCohortSchema } from './schemas/cohort';

test('parses naira into kobo', () => {
  assert.equal(parseNairaToMinor('450,000'), '45000000');
  assert.equal(parseNairaToMinor('₦1,250.5'), '125050');
  assert.equal(parseNairaToMinor('NGN 12.05'), '1205');
  assert.equal(parseNairaToMinor('12.345'), null);
  assert.equal(parseNairaToMinor('-5'), null);
  assert.equal(minorToNairaInput('45000050'), '450000.50');
  assert.equal(minorToNairaInput('45000000'), '450000');
});

test('describes the default refund schedule in plain language', () => {
  const lines = describeRefundSchedule(DEFAULT_REFUND_SCHEDULE);
  assert.equal(lines[0], 'Cancel 61 days or more before departure: 90% of the package price is refunded, and the Hajjly service fee is refunded.');
  assert.equal(lines[1], 'Cancel 30 to 60 days before departure: 50% of the package price is refunded, and the Hajjly service fee is not refunded.');
  assert.equal(lines[2], 'Cancel less than 30 days before departure: no refund of the package price, and the Hajjly service fee is not refunded.');
  assert.equal(lines.length, 5);
});

test('refund schedules must cover day 0 and have no duplicate rows, and are sorted', () => {
  assert.equal(refundScheduleSchema.safeParse([{ daysBeforeDepartureMin: 30, percentOfPackage: 50, serviceFeeRefundable: false }]).success, false);
  const dup = [0, 0].map((d) => ({ daysBeforeDepartureMin: d, percentOfPackage: 0, serviceFeeRefundable: false }));
  assert.equal(refundScheduleSchema.safeParse(dup).success, false);
  const sorted = refundScheduleSchema.parse([...DEFAULT_REFUND_SCHEDULE].reverse());
  assert.deepEqual(sorted.map((r) => r.daysBeforeDepartureMin), [61, 30, 0]);
});

test('package needs a positive price and real terms; checklist defaults to the PRD list', () => {
  const base = { name: 'Standard Umrah', inclusions: [{ label: 'Flights' }], priceMinor: '0', termsMarkdown: 'x'.repeat(60), refundSchedule: DEFAULT_REFUND_SCHEDULE };
  assert.equal(createPackageSchema.safeParse(base).success, false);
  const ok = createPackageSchema.parse({ ...base, priceMinor: '450000000' });
  assert.equal(ok.documentChecklist[0]?.type, 'PASSPORT');
  assert.equal(ok.currency, 'NGN');
});

test('cohort proposal checks dates and sizes', () => {
  const base = {
    packageId: '01a2432e-071a-7201-9342-82faa651e5f7',
    title: 'Tech Umrah March 2027',
    departureDate: '2027-03-10',
    returnDate: '2027-03-20',
    capacity: 30,
    minimumSize: 15,
    paymentDeadline: '2027-02-01T23:59:00+01:00',
  };
  assert.equal(proposeCohortSchema.safeParse(base).success, true);
  assert.equal(proposeCohortSchema.safeParse({ ...base, returnDate: '2027-03-01' }).success, false);
  assert.equal(proposeCohortSchema.safeParse({ ...base, minimumSize: 31 }).success, false);
});

test('cohort updates never inject defaults', async () => {
  const { updateCohortSchema } = await import('./schemas/cohort');
  assert.deepEqual(updateCohortSchema.parse({ title: 'New title here' }), { title: 'New title here' });
});

test('package updates never inject defaults', async () => {
  const { updatePackageSchema } = await import('./schemas/package');
  assert.deepEqual(updatePackageSchema.parse({ name: 'Renamed package' }), { name: 'Renamed package' });
});
