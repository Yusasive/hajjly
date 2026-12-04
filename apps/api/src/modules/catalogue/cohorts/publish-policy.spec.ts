import { DEFAULT_REFUND_SCHEDULE, STANDARD_UMRAH_CHECKLIST } from '@hajjly/shared';
import { publishBlockers, type PublishFacts } from './publish-policy';

const d = (s: string) => new Date(s);
const ready = (): PublishFacts => ({
  now: d('2027-01-01T00:00:00Z'),
  cohort: {
    title: 'Tech Umrah March 2027',
    access: 'OPEN',
    departureDate: d('2027-03-10'),
    returnDate: d('2027-03-20'),
    capacity: 30,
    minimumSize: 15,
    applicationDeadline: null,
    paymentDeadline: d('2027-02-01T23:59:00Z'),
  },
  pkg: { priceMinor: 450_000_00n, serviceFeeMinor: 25_000_00n, termsMarkdown: 'x'.repeat(80), refundSchedule: DEFAULT_REFUND_SCHEDULE, documentChecklist: STANDARD_UMRAH_CHECKLIST },
  operator: { name: 'Sample Operator', status: 'ACTIVE', paystackSubaccount: 'ACCT_abc123', licenceExpiresAt: d('2028-01-01') },
});

describe('publishBlockers', () => {
  it('allows a complete cohort', () => {
    expect(publishBlockers(ready())).toEqual([]);
  });

  it.each<[string, (f: PublishFacts) => void, RegExp]>([
    ['inactive operator', (f) => (f.operator.status = 'PENDING'), /not an active operator/],
    ['no subaccount', (f) => (f.operator.paystackSubaccount = null), /no Paystack subaccount/],
    ['licence expiring mid-trip', (f) => (f.operator.licenceExpiresAt = d('2027-03-15')), /licence expires before/],
    ['no service fee', (f) => (f.pkg.serviceFeeMinor = 0n), /service fee/],
    ['missing terms', (f) => (f.pkg.termsMarkdown = 'short'), /terms are missing/],
    ['refund schedule gap', (f) => (f.pkg.refundSchedule = [{ daysBeforeDepartureMin: 30, percentOfPackage: 50, serviceFeeRefundable: false }]), /refund schedule/],
    ['departure passed', (f) => (f.now = d('2027-03-11')), /departure date has passed/],
    ['payment deadline after departure', (f) => (f.cohort.paymentDeadline = d('2027-03-11')), /before departure/],
    ['application cohort without deadline', (f) => (f.cohort.access = 'APPLICATION'), /application deadline/],
    ['application deadline after payment deadline', (f) => Object.assign(f.cohort, { access: 'APPLICATION', applicationDeadline: d('2027-02-05') }), /on or before the payment deadline/],
  ])('blocks: %s', (_name, mutate, expected) => {
    const facts = ready();
    mutate(facts);
    const blockers = publishBlockers(facts);
    expect(blockers.some((b) => expected.test(b))).toBe(true);
  });
});
