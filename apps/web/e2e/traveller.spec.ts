import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** Every state of the traveller dashboard, on a mocked API. SHOTS=dir saves a picture of each. */
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const ngn = (naira: number) => ({ amountMinor: String(naira * 100), currency: 'NGN' });
const PRICE = { packagePrice: ngn(3_450_000), serviceFee: ngn(150_000), total: ngn(3_600_000) };
const ME = { id: 'u1', email: 'aisha@hajjly.test', firstName: 'Aisha', lastName: 'Bello', role: 'TRAVELLER', phone: null, emailVerified: true, onboardedAt: day(-9), avatarUrl: null, profession: 'Product designer', city: 'Lagos', operatorId: null, consents: [{ type: 'PRIVACY_NOTICE', version: '1', granted: true }, { type: 'MARKETING', version: '1', granted: false }], interests: ['Design'], communityTags: ['TECH'], whatsapp: null, nextOfKin: null, preferences: { language: 'en', textSize: 'NORMAL', lessData: false, listen: false } };

type Over = Record<string, unknown>;
/** Days are counted in Lagos, as the dashboard counts them. */
const date = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date(day(n)));
const pay = (n: number, naira: number, at: number) => ({ id: `p${n}`, reference: `HJ-REF-${n}`, receiptNumber: `HJ-R-000${n}`, receiptReady: true, amount: ngn(naira), charge: ngn(2_000), paidAt: day(at) });
/** `count` equal payments of the full price, the first `done` of them made. */
const plan = (count: number, done: number, over: Over = {}) => {
  const each = 3_600_000 / count;
  return {
    instalments: Array.from({ length: count }, (_, i) => ({ id: `i${i + 1}`, number: i + 1, dueDate: date((i - done) * 30 + 8), amount: ngn(each), charge: ngn(2_000), paidAt: i < done ? day((i - done) * 30) : null, paymentId: i < done ? `p${i + 1}` : null })),
    paid: ngn(each * done), left: ngn(each * (count - done)), chargeForAll: ngn(done === count ? 0 : 2_000), carried: ngn(0), timeRequest: null, ...over,
  };
};
const booking = (over: Over = {}) => ({
  id: 'b1', reference: 'HJ-7K2M', status: 'PAID', visaCost: ngn(0), canMove: true, keepTogether: true, waiting: null, fromWaitingList: false, lastPayment: null, traveller: { name: 'Aisha Bello', mine: true, relation: null },
  cohort: { id: 'c1', slug: 'tech', title: 'Tech Umrah', departureDate: date(128), returnDate: date(139), operatorName: 'SAMPLE Travels', access: 'APPLICATION', communityTag: 'TECH', batchName: 'Batch 1', finalPaymentDate: date(68) },
  plan: plan(1, 1), payments: [pay(1, 3_600_000, -3)], fullyPaidAt: day(-3), move: null, movedToId: null,
  price: PRICE, refundSchedule: [{ daysBeforeDepartureMin: 60, percentOfPackage: 90, serviceFeeRefundable: true }, { daysBeforeDepartureMin: 0, percentOfPackage: 0, serviceFeeRefundable: false }],
  termsVersion: 2, termsMarkdown: '## Terms\n\nThe full terms of the package.', termsAcceptedAt: null, holdExpiresAt: null, paidAt: day(-3), cancelledAt: null, cancelReason: null,
  application: { id: 'a1', status: 'APPROVED', reviewNote: null }, createdAt: day(-5), receiptAvailable: true, stage: null, nextAction: 'Seat confirmed. Upload your documents.', ...over,
});
const cohort = (over: Over = {}) => ({ id: 'c1', slug: 'tech', title: 'Tech Umrah', communityTag: 'TECH', access: 'APPLICATION', status: 'OPEN', departureDate: date(128), returnDate: date(139), capacity: 20, seatsLeft: 3, operatorName: 'SAMPLE Travels', packageName: 'P', batch: { id: 'ba1', name: 'Batch 1' }, price: PRICE, inclusions: [{ label: 'Return flights', detail: 'Lagos to Madinah, and home from Jeddah.' }, { label: 'Hotels', detail: 'Walking distance from both mosques.' }], ...over });
const doc = (status: string, rejectionReason: string | null = null) => ({ id: 'd1', status, fileName: 'passport.jpg', sizeBytes: 1, uploadedAt: day(-1), rejectionReason, scanned: true, reviewedAt: null });
const DOCS = {
  bookingId: 'b1', canUpload: true, stage: null, history: [], nextOfKin: null, groupInviteUrl: null, needsDocumentConsent: false, retrying: false,
  checklist: [
    { type: 'PASSPORT', label: 'International passport', required: true, kind: 'UPLOAD', document: doc('APPROVED') },
    { type: 'NIN', label: 'NIN slip', required: true, kind: 'UPLOAD', document: doc('RECEIVED') },
    { type: 'PHOTO', label: 'Passport photograph', required: true, kind: 'UPLOAD', document: doc('NEEDS_FIXING', 'The background needs to be plain white.') },
    { type: 'YELLOW_FEVER', label: 'Yellow fever card', required: true, kind: 'UPLOAD', notes: 'A clear photo or a scan is fine.', document: null },
    { type: 'NEXT_OF_KIN', label: 'Next of kin', required: true, kind: 'FORM', document: null },
  ],
};
const THREAD = { id: 't1', subject: 'My passport photograph', status: 'PENDING_TRAVELLER', booking: { id: 'b1', reference: 'HJ-7K2M' }, traveller: { id: 'u1', name: 'Aisha Bello', email: null, phone: null }, assignee: { id: 's1', name: 'Maryam' }, lastMessageAt: day(-1), awaitingStaff: false, createdAt: day(-2), messages: [{ id: 'm1', body: 'Can I keep my hijab on for the photograph?', fromStaff: false, senderName: 'Aisha', createdAt: day(-2) }, { id: 'm2', body: 'Yes, of course. We just need your whole face clear.', fromStaff: true, senderName: 'Maryam', createdAt: day(-1) }] };
const NOTICES = { unread: 1, items: [{ id: 'n1', templateKey: 'X', subject: 'Please retake your photograph', body: 'The background needs to be plain white.', link: '/bookings/b1/documents', read: false, createdAt: day(0) }, { id: 'n2', templateKey: 'X', subject: 'Payment received', body: 'We’ve got ₦3,600,000.', link: null, read: true, createdAt: day(-3) }] };
const refund = (status: string) => [{ id: 'r1', amount: ngn(3_255_000), status, explanation: 'Cancelled 128 days before departure: 90% of the package price and the service fee.', createdAt: day(-1), completedAt: null }];

const OPTION = { cohortId: 'c9', slug: 'tech-2', title: 'Tech Umrah, Batch 2', communityTag: 'TECH', batchName: 'Batch 2', departureDate: date(184), returnDate: date(195), operatorName: 'SAMPLE Travels', capacity: 20, seatsLeft: 16, total: ngn(3_750_000), termsVersion: 4, firstPaymentDate: date(14), finalPaymentDate: date(124), current: true };
const OPTIONS = [OPTION, { ...OPTION, cohortId: 'c10', slug: 'open-2', title: 'Open Umrah', communityTag: 'OPEN', seatsLeft: 12, total: ngn(1_500_000), termsVersion: 1, current: false }];
const ACTIVITY = [
  { id: '9', kind: 'SIGN_IN', text: 'Signed in with an email code, Chrome on Windows', by: 'You', at: day(0) },
  { id: '8', kind: 'DOCUMENT', text: 'International passport approved', by: 'Hajjly', at: day(-1) },
  { id: '7', kind: 'PAYMENT', text: 'Payment received, ₦600,000', by: 'You', at: day(-3) },
];

const DAY_PLAN = [{ time: '08:00', title: 'Breakfast', text: 'Bring your ihram clothes down with you.' }, { time: 'After Isha', title: 'Umrah, together', text: '' }];
const INFO = {
  sample: true, departureCity: 'Lagos', meetAt: 'Terminal 2, by the main doors', bags: 'Two bags of 23 kg each', meetingPoint: 'the clock by gate 79', hajjlyPhone: '+234 000 000 0000', emergencyPhone: '911', insurer: 'SAMPLE Insurance', policyNumber: 'SAMPLE-0001', insurancePhone: '+966 000 000 010', missionPhone: '+966 000 000 011', guideCheckedBy: '',
  days: Array.from({ length: 12 }, (_, i) => ({ title: i === 5 ? 'Coach to Makkah, and Umrah together' : `A day in Madinah ${i + 1}`, text: 'With your guides.', plan: DAY_PLAN })),
  flights: [{ route: 'Lagos to Madinah', number: 'SAMPLE 101', departs: '10:00', arrives: '18:30' }],
  hotels: [{ city: 'Madinah', name: 'SAMPLE Hotel Madinah', nights: 4, fromDay: 1, address: 'Near the Prophet’s Mosque', nameArabic: 'فندق تجريبي المدينة', addressArabic: 'المدينة المنورة', phone: '+966 000 000 001' }, { city: 'Makkah', name: 'SAMPLE Hotel Makkah', nights: 7, fromDay: 5, address: 'Near the Haram', nameArabic: 'فندق تجريبي مكة', addressArabic: 'مكة المكرمة', phone: '' }],
  guides: [{ name: 'SAMPLE Guide One', role: 'Leads the group.', phone: '+966 000 000 003' }],
};
const TRIP = { bookingId: 'b1', info: INFO, packing: ['PASSPORT'], room: null, visaApproved: false, group: { choice: null, hellos: 2, ready: false } };
const GROUP = { hellos: [{ id: 'h1', name: 'Fatima', work: 'Civil engineer, Ibadan', body: 'My first Umrah too!', mine: false }], choice: null, hasWomensGroup: true, visaApproved: false, inviteUrl: null };
const LINK = { id: 'l1', url: 'http://localhost:3000/pay/abcdefghijklmnopqrstuvwx', forName: 'Uncle Sani', note: 'Would you help?', amount: ngn(600_000), dueDate: date(8), state: 'OPEN', paidBy: null };
const PAY_FOR = { state: 'OPEN', travellerFirstName: 'Aisha', forName: 'Uncle Sani', note: 'Would you help with one payment?', amount: ngn(600_000), charge: ngn(2_000), trip: { title: 'Tech Umrah', departureDate: date(128), returnDate: date(139), operatorName: 'SAMPLE Travels' }, dueDate: date(8) };
const NEEDS = { needs: { support: ['WHEELCHAIR'], about: 'My knee is weak.', shareWith: 'Maimuna Ojo', lowerFloor: true, ownRoom: false, savedAt: day(-3) }, reply: { text: 'A wheelchair will meet you.', room: 'Room 2, third floor', arranged: true, at: day(-1) } };

const AGREED = {
  trips: [{ bookingId: 'b1', reference: 'HJ-7K2M', title: 'Tech Umrah', termsVersion: 2, acceptedAt: day(-5), terms: '## Terms\n\nThe full terms of the package.', refundTerms: ['Cancel 60 days or more before departure: 90% of the package price is refunded.'], plan: [{ amount: ngn(600_000), dueDate: date(8) }, { amount: ngn(600_000), dueDate: date(38) }], planChosenAt: day(-5), sharesNeeds: true, sharesNumber: false, reviewShared: true }],
  privacy: { version: '1', acceptedAt: day(-9) }, newTripsByEmail: false, closingAskedAt: null, hasSeat: true,
};
const COMPLAINT = { id: 'k1', number: 'HC-0147', about: 'HAJJLY', body: 'Two reminders on the same day.', wanted: null, state: 'ANSWERED', answerBy: date(4), answer: { text: 'You’re right, and we’ve fixed it.', by: 'Maryam', at: day(-1) }, review: null, createdAt: day(-3) };
const PAUSE = { notices: [{ id: 'n1', kind: 'NOTICE', text: 'Our office is closed on Friday.', startedAt: day(-1), endedAt: null }], pause: { id: 'n2', kind: 'PAYMENT_PAUSE', text: 'Payments are paused while our payment partner fixes a problem.', startedAt: day(-1), endedAt: null, willTellMe: false } };

interface World { status?: typeof PAUSE; agreed?: object; complaints?: object[]; help?: object; upload?: 'refuse' | 'drop'; trip?: object; group?: object; links?: object[]; payFor?: object; needs?: object; passport?: object; twoStep?: boolean; feedback?: object; options?: object[]; bookings?: ReturnType<typeof booking>[]; docs?: object; threads?: object[]; refunds?: object[]; me?: object }

async function open(page: Page, path: string, w: World = {}) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const bookings = w.bookings ?? [booking()];
  await page.route('**/api/v1/**', (r) => {
    const p = new URL(r.request().url()).pathname.replace('/api/v1', '');
    const method = r.request().method();
    if (method !== 'GET') calls.push({ method, path: p, body: r.request().postDataJSON() });
    const json = (body: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p === '/me') return json(w.me ?? ME);
    if (p === '/auth/csrf') return json({ csrfToken: 't' });
    if (p === '/notifications/preferences') return json({ channels: ['EMAIL'], available: ['EMAIL'] });
    if (p.startsWith('/notifications')) return json(method === 'POST' ? { ...NOTICES, unread: 0, items: NOTICES.items.map((n) => ({ ...n, read: true })) } : NOTICES);
    if (p === '/me/preferences') return json({ ...(w.me ?? ME), preferences: r.request().postDataJSON() });
    if (p === '/me/details') return json({ ...(w.me ?? ME), ...r.request().postDataJSON() });
    if (p === '/me/passport') return json({ passport: w.passport ?? null });
    if (p.endsWith('/trip')) return json({ ...TRIP, ...w.trip });
    if (p.endsWith('/packing')) return json({ ...TRIP, packing: r.request().postDataJSON().items });
    if (p.endsWith('/hello')) return json({ ...GROUP, hellos: method === 'DELETE' ? GROUP.hellos : [{ id: 'h2', name: 'Aisha', work: 'Product designer, Lagos', body: r.request().postDataJSON().body, mine: true }, ...GROUP.hellos] });
    if (p.endsWith('/group')) return json(method === 'PUT' ? { ...GROUP, ...w.group, choice: r.request().postDataJSON().group } : { ...GROUP, ...w.group });
    if (p.endsWith('/needs')) return method === 'DELETE' ? r.fulfill({ status: 204 }) : json(method === 'PUT' ? { needs: { ...r.request().postDataJSON(), savedAt: day(0) }, reply: null } : (w.needs ?? { needs: null, reply: null }));
    if (p.endsWith('/payment-links')) return json(method === 'POST' ? LINK : (w.links ?? []));
    if (p.startsWith('/payment-links/')) return r.fulfill({ status: 204 });
    if (p.startsWith('/pay/')) return p.endsWith('/payments') ? json({ error: { code: 'CONFLICT', message: 'Checkout is closed for this test.', details: {} } }, 400) : json({ ...PAY_FOR, ...w.payFor, ...(p.endsWith('/verify') ? { state: 'PAID' } : {}) });
    if (p.endsWith('/visa-retry')) return json({ ...DOCS, retrying: true });
    if (p.endsWith('/family') || p.endsWith('/keep-together')) return json(bookings[0]);
    if (p.startsWith('/site-status')) return json(method === 'POST' ? { ...w.status, pause: { ...w.status!.pause, willTellMe: true } } : (w.status ?? { notices: [], pause: null }));
    if (p === '/me/agreements' || p === '/me/close-account') return json({ ...AGREED, ...w.agreed, ...(p === '/me/close-account' && method === 'POST' ? { closingAskedAt: day(0) } : {}) });
    if (p === '/me/consents') return json(ME);
    if (p === '/me/email/start') return json({ resendInSeconds: 60 });
    if (p === '/me/email/confirm') return json({ ...ME, email: r.request().postDataJSON().email });
    if (p === '/complaints') return json(method === 'POST' ? { ...COMPLAINT, id: 'k2', number: 'HC-0148', state: 'OPEN', answer: null } : (w.complaints ?? []));
    if (p.endsWith('/review')) return json({ ...COMPLAINT, state: 'REVIEW', review: { reason: null, askedAt: day(0), answer: null } });
    if (p.endsWith('/urgent-help')) return json(method === 'POST' ? { ...r.request().postDataJSON(), id: 'u9', takenBy: null, closedAt: null } : { help: w.help ?? null });
    if (p.endsWith('/waiting-list')) return json(method === 'POST' ? inLine : { waiting: 7 });
    if (p.endsWith('/upload-url')) return w.upload === 'drop' ? r.abort('connectionfailed') : json({ error: { code: 'FILE_REJECTED', message: 'We couldn’t read that file.', details: {} } }, 400);
    if (p === '/me/two-step') return json({ enabled: !!w.twoStep, recoveryCodesLeft: w.twoStep ? 8 : 0 });
    if (p === '/me/two-step/start') return json({ secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/Hajjly:aisha?secret=JBSWY3DPEHPK3PXP' });
    if (p === '/me/two-step/confirm') return json({ codes: ['K7QM-24XD', 'R9TB-61HW', 'M3VC-85JN', 'X2PF-47GK', 'D8LS-39RQ', 'H5WZ-72TB', 'N4JY-18CV', 'B6GK-53MP'] });
    if (p.endsWith('/revoke')) return r.fulfill({ status: 204 });
    if (p === '/me/activity') { const q = new URL(r.request().url()).searchParams.get('kind'); return json({ entries: ACTIVITY.filter((a) => !q || a.kind === q), next: null }); }
    if (p.endsWith('/feedback')) return json(method === 'POST' ? { open: true, given: true } : (w.feedback ?? { open: true, given: false }));
    if (p.endsWith('/move-options')) return json(w.options ?? OPTIONS);
    if (p.endsWith('/move')) return json(booking({ id: 'b2', plan: plan(4, 0), move: { state: 'DONE', missedDate: date(-1), fromTitle: 'Tech Umrah', previousTotal: PRICE.total, reason: 'MISSED', chooseBy: null } }));
    if (p.endsWith('/cancel-seat')) return json({ ...bookings[0], status: 'CANCELLED', cancelledAt: day(0), cancelReason: 'TRAVELLER' });
    if (p.endsWith('/time-requests')) return json({ ...bookings[0], plan: plan(6, 3, { timeRequest: { askedAt: day(0), reason: 'x', payBy: date(20), dueDate: date(8), status: 'PENDING', note: null } }) });
    if (p === '/me/sessions') return json([{ familyId: 'f1', current: true, ip: null, userAgent: 'Mozilla/5.0 (iPhone) Safari/604', lastActiveAt: day(0), expiresAt: day(9) }, { familyId: 'f2', current: false, ip: null, userAgent: 'Mozilla/5.0 (Windows NT 10) Chrome/140 Safari/537', lastActiveAt: day(-2), expiresAt: day(9) }]);
    if (p === '/batches') return json([{ id: 'ba1', name: 'Batch 1', month: '2027-08', finalPaymentDate: '2027-06-14' }, { id: 'ba2', name: 'Batch 2', month: '2027-10', finalPaymentDate: '2027-08-14' }]);
    if (p === '/cohorts') return json({ items: [cohort(), cohort({ id: 'c2', slug: 'open', title: 'Open Umrah', communityTag: 'OPEN', access: 'OPEN', seatsLeft: 9 }), cohort({ id: 'c3', slug: 'feb', title: 'February Umrah', communityTag: 'DOCTORS', batch: null, seatsLeft: 0 })], nextCursor: null });
    if (p.startsWith('/cohorts/')) return json(cohort());
    if (p === '/bookings') return json(bookings);
    if (p.endsWith('/payments/verify')) return json(bookings[0]);
    if (p.endsWith('/refund-quote')) return json({ bookingId: 'b1', paid: PRICE.total, needsSecondApproval: false, charges: ngn(12_000), calculation: { keptMinor: '34500000', amountMinor: '325500000', packageRefundMinor: '310500000', serviceFeeRefundMinor: '15000000', explanation: 'Cancelled 128 days before departure: 90% of the package price and the service fee.' } });
    if (p.endsWith('/refunds')) return json(w.refunds ?? []);
    if (p.endsWith('/documents')) return json({ ...DOCS, ...w.docs });
    if (p === '/support/threads') return json(method === 'POST' ? THREAD : (w.threads ?? []));
    if (p.startsWith('/support/threads/')) return json(THREAD);
    const one = bookings.find((b) => p.startsWith(`/bookings/${b.id}`));
    if (one) return json(p.endsWith('/cancel') ? { ...one, status: 'CANCELLED' } : one);
    return json({ error: { code: 'NOT_FOUND', message: `No mock for ${p}`, details: {} } }, 404);
  });
  await page.goto(path, { waitUntil: 'networkidle' });
  return calls;
}

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const held = booking({ status: 'HELD', plan: plan(1, 0), payments: [], fullyPaidAt: null, paidAt: null, holdExpiresAt: day(2), receiptAvailable: false });
const three = [pay(3, 600_000, -3), pay(2, 600_000, -33), pay(1, 600_000, -63)];
const paying = booking({ plan: plan(6, 3), payments: three, fullyPaidAt: null });
const missed = { missedDate: date(-1), fromTitle: 'Tech Umrah, Batch 1', previousTotal: PRICE.total, reason: 'MISSED', chooseBy: null };
const moved = booking({ cohort: { ...booking().cohort, id: 'c9', batchName: 'Batch 2' }, plan: { ...plan(3, 0), paid: ngn(1_800_000), carried: ngn(1_800_000), left: ngn(1_950_000) }, payments: three, fullyPaidAt: null, move: { state: 'CONFIRM', ...missed } });
const choosing = booking({ status: 'TRANSFERRED', plan: plan(6, 3), payments: three, fullyPaidAt: null, move: { state: 'CHOOSE', ...missed } });
const cancelled = booking({ status: 'CANCELLED', cancelledAt: day(-1), cancelReason: 'TRAVELLER' });
const processing = booking({ stage: 'VISA_PROCESSING', nextAction: 'Your visa application is in progress. Nothing to do for now.' });
const later = { canUpload: false, stage: 'VISA_PROCESSING', history: [{ stage: 'SUBMITTED', at: day(-2), note: null }], groupInviteUrl: 'https://chat.whatsapp.com/x' };
const past = booking({ stage: 'READY_TO_TRAVEL', cohort: { ...booking().cohort, departureDate: date(-20), returnDate: date(-9) } });

const inLine = booking({ status: 'PENDING_APPROVAL', application: null, paidAt: null, fullyPaidAt: null, payments: [], plan: plan(1, 0), waiting: { position: 2, of: 7, since: day(-3) } });
const offered = booking({ ...held, fromWaitingList: true, application: null });
const refusedCard = booking({ ...paying, lastPayment: { reference: 'HJ-BAD-1', failed: true, amount: ngn(600_000), startedAt: day(0) } });
const called = booking({ ...paying, status: 'TRANSFERRED', cancelReason: 'COHORT_CANCELLED', move: { ...missed, state: 'CHOOSE', reason: 'COHORT_CANCELLED', missedDate: null, chooseBy: date(6) } });
const refused = booking({ stage: 'VISA_REFUSED', visaCost: ngn(200_000), nextAction: 'Choose what to do next.' });
const refusedDocs = { stage: 'VISA_REFUSED', history: [{ stage: 'VISA_REFUSED', at: day(-1), note: 'The photograph didn’t match the passport.' }] };
const elsewhere = OPTIONS.map((o) => ({ ...o, current: false }));
const packing = booking({ stage: 'VISA_APPROVED', cohort: { ...booking().cohort, departureDate: date(10), returnDate: date(21) } });
const travelling = booking({ stage: 'READY_TO_TRAVEL', cohort: { ...booking().cohort, departureDate: date(-5), returnDate: date(6) } });
const time = (status: string, note: string | null = null) => booking({ ...paying, plan: plan(6, 3, { timeRequest: { askedAt: day(-2), reason: 'x', payBy: status === 'APPROVED' ? date(8) : date(15), dueDate: status === 'APPROVED' ? date(1) : date(8), status, note } }) });
const mum = (over: Over = {}) => booking({ id: 'b7', status: 'PENDING_APPROVAL', paidAt: null, plan: plan(1, 0), traveller: { name: 'Hajara Bello', mine: false, relation: 'Mother' }, ...over });
const account = (preferences: object) => ({ ...ME, preferences: { ...ME.preferences, ...preferences } });

const screens: [name: string, path: string, h1: string | RegExp, text: string | RegExp, world: World][] = [
  ['no-seat', '/bookings', 'Assalamu alaikum, Aisha', 'You don’t have a seat yet', { bookings: [] }],
  ['in-review', '/bookings', 'We’re reading your application', 'nothing is due unless you’re accepted', { bookings: [booking({ status: 'PENDING_APPROVAL', paidAt: null, application: { id: 'a', status: 'PENDING', reviewNote: null } })] }],
  ['waitlisted', '/bookings', 'You’re on the waiting list', 'if a seat opens', { bookings: [booking({ status: 'PENDING_APPROVAL', paidAt: null, application: { id: 'a', status: 'WAITLISTED', reviewNote: null } })] }],
  ['declined', '/bookings', 'This isn’t the right group this time', 'for people who work in technology', { bookings: [booking({ status: 'CANCELLED', paidAt: null, cancelReason: 'APPLICATION_DECLINED', application: { id: 'a', status: 'DECLINED', reviewNote: 'We keep Tech for people who work in technology.' } })] }],
  ['held', '/bookings', 'You’re in, Aisha', 'We’re holding your seat until', { bookings: [held] }],
  ['expired', '/bookings', 'Your seat has been released', 'If you did pay, don’t pay again', { bookings: [booking({ status: 'EXPIRED', paidAt: null, holdExpiresAt: day(-1) })] }],
  ['home', '/bookings', 'Assalamu alaikum, Aisha', '128 days until you fly', {}],
  ['home-visa', '/bookings', 'Assalamu alaikum, Aisha', 'Learn the steps of Umrah', { bookings: [processing], docs: later }],
  ['welcome-home', '/bookings', 'Welcome home, Aisha', 'May Allah accept your Umrah.', { bookings: [past] }],
  ['refund', '/bookings', 'Your refund', '₦3,255,000', { bookings: [cancelled], refunds: refund('PROCESSING') }],
  ['paid-too-late', '/bookings', 'Your refund', '₦3,255,000', { bookings: [booking({ status: 'CANCELLED', paidAt: null, cancelledAt: day(-1), cancelReason: 'PAID_AFTER_EXPIRY_NO_SEAT' })], refunds: refund('REQUESTED') }],
  ['home-paying', '/bookings', 'Assalamu alaikum, Aisha', 'Next payment', { bookings: [paying] }],
  ['payments-plan', '/bookings/b1/pay', 'Payments', 'Six payments for your seat in Batch 1', { bookings: [paying] }],
  ['payments', '/bookings/b1/pay', 'Payments', 'Nothing more to pay', {}],
  ['moved', '/bookings', 'Your seat moved to Batch 2', '₦150,000 more', { bookings: [moved] }],
  ['choose', '/bookings', 'Choose your next trip', 'Trips with a seat for you', { bookings: [choosing], options: OPTIONS.map((o) => ({ ...o, current: false })) }],
  ['choose-none', '/bookings', 'Choose your next trip', 'No trip has a seat right now', { bookings: [choosing], options: [] }],
  ['refund-parts', '/bookings', 'Your refund', 'Part 2 of 2', { bookings: [cancelled], refunds: [refund('REQUESTED')[0]!, { ...refund('COMPLETED')[0]!, id: 'r2' }] }],
  ['activity', '/account/activity', 'Your profile', 'International passport approved', {}],
  ['security-on', '/account/security', 'Your profile', '8 recovery codes left', { twoStep: true }],
  ['feedback-given', '/bookings', 'Welcome home, Aisha', 'Jazakallahu khairan', { bookings: [past], feedback: { open: true, given: true } }],
  ['documents', '/bookings/b1/documents', 'Documents', '3 things left to send', {}],
  ['trip', '/bookings/b1', 'My trip', 'Visa in progress', { bookings: [processing], docs: later }],
  ['messages', '/support', 'Messages', 'Yes, of course.', { threads: [THREAD, { ...THREAD, id: 't2', subject: 'Payment question', status: 'RESOLVED', lastMessageAt: day(-6) }] }],
  ['notifications', '/notifications', 'Notifications', '1 new', {}],
  ['profile', '/account', 'Your profile', 'Who you’d like to travel with', {}],
  ['trip-cancelled', '/bookings', 'Your trip isn’t going ahead', 'If we don’t hear from you, we’ll start your refund.', { bookings: [called], options: elsewhere }],
  ['trip-cancelled-no-trips', '/bookings', 'Your trip isn’t going ahead', 'Take my refund', { bookings: [called], options: [] }],
  ['visa-refused', '/bookings', 'Your visa was refused', 'The photograph didn’t match the passport.', { bookings: [refused], docs: refusedDocs, options: elsewhere }],
  ['time-yes', '/bookings/b1/time', 'Yes, you have more time', '7 more days', { bookings: [time('APPROVED')] }],
  ['time-no', '/bookings/b1/time', 'We can’t move this payment', 'The flights are paid for that week.', { bookings: [time('DECLINED', 'The flights are paid for that week.')] }],
  ['time-waiting', '/bookings/b1/time', 'We’re reading your request', 'That date stands', { bookings: [time('PENDING')] }],
  ['move-early', '/bookings/b1/move', 'Move to another trip', 'stays yours unless you choose', { bookings: [paying], options: elsewhere }],
  ['pay-link', '/bookings/b1/pay/family', 'Let family help you pay', 'Which payment?', { bookings: [paying] }],
  ['pay-link-made', '/bookings/b1/pay/family', 'Let family help you pay', 'Your link for Uncle Sani', { bookings: [paying], links: [LINK, { ...LINK, id: 'l2', forName: 'Mum', state: 'PAID', paidBy: 'Hajara Bello' }] }],
  ['home-packing', '/bookings', 'Assalamu alaikum, Aisha', '10 days', { bookings: [packing] }],
  ['today', '/bookings', /day \d+/, 'Coach to Makkah, and Umrah together', { bookings: [travelling], trip: { room: '204' } }],
  ['pack', '/bookings/b1/pack', 'Your travel pack', '1 of 12 ticked', { bookings: [packing] }],
  ['pack-empty', '/bookings/b1/pack', 'Your travel pack', 'once your operator has confirmed them', { bookings: [packing], trip: { info: null } }],
  ['guide', '/bookings/b1/guide', 'Umrah, step by step', 'The talbiyah', { bookings: [packing] }],
  ['group', '/bookings/b1/group', 'Meet your group', '1 person has said hello', { bookings: [processing] }],
  ['group-open', '/bookings/b1/group', 'Meet your group', 'Join on WhatsApp', { bookings: [packing], group: { choice: 'MAIN', visaApproved: true, inviteUrl: 'https://chat.whatsapp.com/x' } }],
  ['family', '/account/family', 'Your profile', 'Hajara Bello', { bookings: [paying, mum()] }],
  ['support', '/account/support', 'Your profile', 'What would help you?', {}],
  ['support-replied', '/account/support', 'Your profile', 'A wheelchair will meet you.', { needs: NEEDS }],
  ['display', '/account/display', 'Your profile', 'The visa is approved.', {}],
  ['display-hausa-largest', '/account/display', 'Bayananku', 'An amince da bizar.', { me: account({ language: 'ha', textSize: 'LARGEST', lessData: true, listen: true }) }],
  ['home-largest', '/bookings', 'Assalamu alaikum, Aisha', 'Next payment', { bookings: [paying], me: account({ language: 'yo', textSize: 'LARGEST', lessData: true }) }],
  ['profile-passport', '/account', 'Your profile', '•••••• 482', { passport: { fullName: 'Aisha Bello', dateOfBirth: '1998-05-12', nationality: 'Nigerian', expiresOn: '2030-03-01', numberEnding: '482' } }],
  ['security', '/account/security', 'Your profile', 'Chrome on Windows', {}],
  ['waiting', '/bookings', 'You’re on the waiting list', 'You’re second in line', { bookings: [inLine] }],
  ['seat-came-up', '/bookings', 'A seat has come up', 'It’s yours until', { bookings: [offered] }],
  ['waiting-closed', '/bookings/b1', 'No seat came up this time', 'You haven’t been charged', { bookings: [booking({ ...inLine, status: 'CANCELLED', cancelReason: 'WAITLIST_CLOSED', waiting: null })] }],
  ['paused', '/bookings/b1/pay', 'Payments', 'Nobody can lose a seat while payments are paused.', { bookings: [paying], status: PAUSE }],
  ['paused-held', '/bookings', 'You’re in, Aisha', 'You can’t pay right now', { bookings: [held], status: PAUSE }],
  ['pay-failed', '/bookings/b1/pay/failed', 'Your payment didn’t go through', 'We haven’t received anything from it.', { bookings: [refusedCard] }],
  ['cancel-early', '/bookings/b1/cancel', 'Give up your seat?', 'You’d get back', {}],
  ['cancel-mid', '/bookings/b1/cancel', 'Give up your seat?', 'already paid for most of your trip', { bookings: [booking({ cohort: { ...booking().cohort, departureDate: date(45) }, canMove: false })] }],
  ['cancel-late', '/bookings/b1/cancel', 'Give up your seat?', 'someone has died', { bookings: [booking({ cohort: { ...booking().cohort, departureDate: date(20) }, canMove: false })] }],
  ['complaint', '/support/complaint', 'Tell us what went wrong', 'You’re right, and we’ve fixed it.', { complaints: [COMPLAINT] }],
  ['agreed', '/account/agreed', 'Your profile', 'Payment plan of 2 payments', {}],
  ['agreed-nothing', '/account/agreed', 'Your profile', 'Close my account', { bookings: [], agreed: { trips: [], hasSeat: false } }],
  ['change-email', '/account/security/email', 'Change your email', 'Send a code to it', {}],
  ['help-now', '/bookings/b1/help', 'Get help now', 'Call emergency services, 911', { bookings: [travelling], trip: { room: '204' } }],
  ['help-sent', '/bookings/b1/help', 'Get help now', 'Musa is looking after this.', { bookings: [travelling], help: { id: 'u1', kind: 'ILL', where: '', wantsWoman: true, askedAt: day(0), takenBy: 'Musa', closedAt: null } }],
  ['help-too-early', '/bookings/b1/help', 'Get help now', 'It opens the day before you fly.', {}],
  ['no-payments', '/payments', 'Payments', 'No payments yet', { bookings: [] }],
  ['no-documents', '/documents', 'Documents', 'No documents to send', { bookings: [held] }],
  ['no-messages', '/support', 'Messages', 'Make a complaint', { bookings: [] }],
  ['no-family', '/account/family', 'Your profile', 'grown-up child', { bookings: [] }],
  ['no-hellos', '/bookings/b1/group', 'Meet your group', 'Nobody’s said hello yet.', { bookings: [processing], group: { hellos: [] } }],
];

for (const [name, path, h1, text, world] of screens) {
  test(`${name}: says the right thing, fits the screen and is accessible`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, path, world);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(h1);
    await expect(page.getByText(text).first()).toBeVisible();
    expect(errors).toEqual([]);
    expect(await page.locator('.tp').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(230, 237, 238)');
    for (const width of [page.viewportSize()!.width, 360]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `sideways overflow at ${width}`).toBeLessThanOrEqual(0);
    }
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    if (process.env.SHOTS) {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true });
      }
    }
  });
}

test('the menu only offers what a booking has', async ({ page }) => {
  const labels = () => page.getByRole('navigation', { name: 'Dashboard' }).getByRole('link').allInnerTexts();
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/bookings', { bookings: [held] });
  expect(await labels()).toEqual(['Home', 'Payments', 'Documents', 'Messages']);
  await page.unrouteAll();
  await open(page, '/bookings');
  expect(await labels()).toEqual(['Home', 'Payments', 'Documents', 'Trip', 'Messages']);
  await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('link', { name: 'Documents' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents');
  await expect(page.getByRole('navigation', { name: 'Dashboard' }).getByRole('link', { name: 'Documents' })).toHaveAttribute('aria-current', 'page');
});

test('a held seat: choose a plan, accept the terms, then pay the first part', async ({ page }) => {
  const calls = await open(page, '/bookings', { bookings: [held] });
  await page.route('**/api/v1/bookings/b1/payments', (r) => { calls.push({ method: 'PAY', path: r.request().headers()['idempotency-key'] ?? '', body: r.request().postDataJSON() }); return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'CONFLICT', message: 'Checkout is closed for this test.', details: {} } }) }); });
  const dates = page.getByRole('list', { name: 'Payment dates' }).getByRole('listitem');
  await expect(dates).toHaveCount(6);
  await page.getByRole('button', { name: 'Custom' }).click();
  await page.getByRole('button', { name: 'Weekly' }).click();
  await expect(dates).toHaveCount(5); // the rest are one tap away
  await page.getByRole('button', { name: /Show all \d+ payments/ }).click();
  expect(await dates.count()).toBeGreaterThan(7);
  await page.getByRole('button', { name: '3', exact: true }).click();
  await expect(dates).toHaveText([/Today₦1,200,000/, /₦1,200,000/, /₦1,200,000/]);
  await expect(page.getByText('₦1,202,000 today with the transaction charge')).toBeVisible();
  await page.getByRole('button', { name: 'Pay ₦1,200,000' }).click();
  await expect(page.getByText('Tick the box to accept')).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByLabel(/I accept the price/).check();
  await page.getByRole('button', { name: 'Pay ₦1,200,000' }).click();
  await expect(page.getByText('Checkout is closed for this test.')).toBeVisible();
  expect(calls[0]).toMatchObject({ path: '/bookings/b1/accept-terms', body: { termsVersion: 2, plan: { payments: 3 } } });
  expect(calls[1]).toMatchObject({ path: expect.stringMatching(/^[0-9a-f-]{36}$/), body: { pay: 'NEXT' } });
});

test('paying: the next payment or everything left, a receipt for each, and one request for more time', async ({ page }) => {
  const calls = await open(page, '/bookings/b1/pay', { bookings: [paying] });
  await expect(page.getByText('Plus a transaction charge of ₦2,000')).toBeVisible();
  await page.getByRole('button', { name: 'Everything left' }).click();
  await expect(page.getByRole('button', { name: 'Pay ₦1,800,000' })).toBeVisible();
  await page.getByRole('button', { name: /^Receipt for/ }).first().click();
  await expect(page.getByText('HJ-R-0001')).toBeVisible();
  await page.getByRole('button', { name: 'Write to us' }).click();
  await page.getByLabel('What happened?').fill('My salary is late this month.');
  await page.getByLabel('When can you pay?').fill(date(20));
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Request sent.')).toBeVisible();
  expect(calls).toEqual([{ method: 'POST', path: '/bookings/b1/time-requests', body: { reason: 'My salary is late this month.', payBy: date(20) } }]);
});

test('coming back from a later payment says so only when that payment arrived', async ({ page }) => {
  await open(page, '/bookings/b1/pay?reference=HJ-REF-3', { bookings: [paying] });
  await expect(page.getByText('Payment received', { exact: true })).toBeVisible();
  await page.unrouteAll();
  await open(page, '/bookings/b1/pay?reference=HJ-OTHER', { bookings: [paying] });
  await expect(page.getByText('If you’ve paid, don’t pay again')).toBeVisible();
});

test('after a missed payment: compare trips, then agree new dates', async ({ page }) => {
  const calls = await open(page, '/bookings', { bookings: [moved] });
  await expect(page.getByText('₦1,950,000').first()).toBeVisible();
  await page.getByRole('button', { name: /Open.*12 of 20 seats left/ }).click();
  await expect(page.getByText('Coming back to you')).toBeVisible();
  await expect(page.getByText('We’ll send ₦300,000 back')).toBeVisible();
  await page.getByRole('button', { name: /Your seat is held here/ }).click();
  await page.getByRole('button', { name: '4', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm my new dates' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You’re set');
  expect(calls).toEqual([{ method: 'POST', path: '/bookings/b1/move', body: { cohortId: 'c9', termsVersion: 4, plan: { payments: 4 } } }]);
});

test('letting a seat go asks first', async ({ page }) => {
  const calls = await open(page, '/bookings', { bookings: [held] });
  await page.getByRole('button', { name: 'Let my seat go' }).click();
  await page.getByRole('button', { name: 'Keep my seat' }).click();
  expect(calls).toEqual([]);
  await page.getByRole('button', { name: 'Let my seat go' }).click();
  await page.getByRole('button', { name: 'Yes, let it go' }).click();
  await expect.poll(() => calls.map((c) => c.path)).toEqual(['/bookings/b1/cancel']);
});

test('coming back from Paystack confirms the payment, then shows the trip', async ({ page }) => {
  const calls = await open(page, '/bookings/b1?reference=HJ-REF-1');
  await expect(page.getByRole('heading', { name: 'The seat is yours' })).toBeVisible();
  expect(calls[0]).toMatchObject({ path: '/bookings/b1/payments/verify', body: { reference: 'HJ-REF-1' } });
  await expect(page).toHaveURL(/\/bookings\/b1$/);
  await page.getByRole('button', { name: 'See my trip' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My trip');
});

test('giving up a seat: the refund first, a tick and a code if two-step is on, then the seat goes', async ({ page }) => {
  const calls = await open(page, '/bookings/b1', { twoStep: true });
  await page.getByRole('link', { name: 'See my refund' }).click();
  await expect(page.getByText('₦3,255,000')).toBeVisible();
  await expect(page.getByText('₦12,000, not refunded')).toBeVisible();
  await page.getByRole('button', { name: 'Give up my seat' }).click();
  await expect(page.getByText('Tick the box first.')).toBeVisible();
  await page.getByLabel(/I’ve seen what I’d get back/).check();
  await page.getByRole('button', { name: 'Give up my seat' }).click();
  await expect(page.getByText('Enter the code from your authenticator app.')).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByLabel('Code from your authenticator app').fill('123456');
  await page.getByRole('button', { name: 'Give up my seat' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your refund');
  expect(calls).toEqual([{ method: 'POST', path: '/bookings/b1/cancel-seat', body: { expectedRefundMinor: '325500000', code: '123456' } }]);
});

test('a full trip: join the waiting list, then leave it after a second question', async ({ page }) => {
  const calls = await open(page, '/bookings', { bookings: [] });
  await page.getByRole('button', { name: /Other dates/ }).click();
  await expect(page.getByText(/7 people are waiting/)).toBeVisible();
  expect(calls).toEqual([]);
  await page.unrouteAll();
  const waiting = await open(page, '/bookings', { bookings: [inLine] });
  await page.getByRole('button', { name: 'Leave the list' }).click();
  expect(waiting).toEqual([]);
  await page.getByRole('button', { name: 'Yes, leave it' }).click();
  await expect.poll(() => waiting.map((c) => c.path)).toEqual(['/bookings/b1/cancel']);
});

test('a refused card opens its own page, and another way to pay is passed on', async ({ page }) => {
  const calls = await open(page, '/bookings/b1/pay?reference=HJ-BAD-1', { bookings: [refusedCard] });
  await expect(page).toHaveURL(/\/pay\/failed$/);
  await page.route('**/api/v1/bookings/b1/payments', (r) => { calls.push({ method: 'PAY', path: '', body: r.request().postDataJSON() }); return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'CONFLICT', message: 'Checkout is closed for this test.', details: {} } }) }); });
  await page.getByRole('button', { name: 'Bank transfer' }).click();
  await expect(page.getByText('Never pay into a personal account.')).toBeVisible();
  await page.getByRole('button', { name: 'Pay ₦600,000' }).click();
  await expect(page.getByText('Checkout is closed for this test.')).toBeVisible();
  expect(calls.at(-1)).toMatchObject({ body: { pay: 'NEXT', channel: 'bank_transfer' } });
});

test('while payments are paused there is nothing to press but “email me”', async ({ page }) => {
  await open(page, '/bookings/b1/pay', { bookings: [paying], status: PAUSE });
  await expect(page.getByText('Payments are paused while our payment partner fixes a problem.')).toBeVisible();
  await expect(page.getByText('Our office is closed on Friday.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Pay / })).toHaveCount(0);
  await page.getByRole('button', { name: 'Email me when I can pay' }).click();
  await expect(page.getByText('We’ll email you as soon as you can pay.')).toBeVisible();
});

test('urgent help asked for without internet goes by itself, once', async ({ page, context }) => {
  const calls = await open(page, '/bookings/b1/help', { bookings: [travelling] });
  await context.setOffline(true);
  await expect(page.getByText('You’re offline.')).toBeVisible();
  await page.getByRole('button', { name: 'I’m ill or hurt' }).click();
  await page.getByLabel(/Where are you/).fill('Room 204');
  await page.getByLabel('I’d like to talk to a woman.').check();
  await page.getByRole('button', { name: 'Ask Hajjly for help' }).click();
  await expect(page.getByText('Hajjly doesn’t have it yet.')).toBeVisible();
  expect(calls).toEqual([]);
  await context.setOffline(false);
  await expect(page.getByRole('heading', { name: 'We’re on it' })).toBeVisible();
  expect(calls).toEqual([{ method: 'POST', path: '/bookings/b1/urgent-help', body: { requestId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/), kind: 'ILL', where: 'Room 204', wantsWoman: true, askedAt: expect.any(String) } }]);
  expect(await page.evaluate(() => localStorage.getItem('hajjly-urgent'))).toBeNull();
});

test('changing the email: both addresses match, then a code from the new one', async ({ page }) => {
  const calls = await open(page, '/account/security');
  await page.getByRole('link', { name: 'Change my email' }).click();
  await page.getByLabel('New email').fill('new@hajjly.test');
  await page.getByLabel('Type it again').fill('nwe@hajjly.test');
  await page.getByRole('button', { name: 'Send a code to it' }).click();
  await expect(page.getByText('The two addresses don’t match.')).toBeVisible();
  await page.getByLabel('Type it again').fill('new@hajjly.test');
  await page.getByRole('button', { name: 'Send a code to it' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('heading', { name: 'Your email has changed' })).toBeVisible();
  expect(calls.map((c) => c.body)).toEqual([{ email: 'new@hajjly.test' }, { email: 'new@hajjly.test', code: '123456' }]);
});

test('a complaint needs a subject and a story, and an answer can be looked at again', async ({ page }) => {
  const calls = await open(page, '/support/complaint', { complaints: [COMPLAINT] });
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Pick what it’s about.')).toBeVisible();
  await page.getByRole('button', { name: 'Someone asked me for money' }).click();
  await expect(page.getByText('Only an admin will read this.')).toBeVisible();
  await page.getByLabel('What happened?').fill('A man asked me to pay him.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('HC-0148')).toBeVisible();
  await page.getByRole('button', { name: 'Not happy with the answer?' }).click();
  await page.getByRole('button', { name: 'Ask an admin to look again' }).click();
  await expect(page.getByText('Being looked at again')).toBeVisible();
  expect(calls.map((c) => [c.path, c.body])).toEqual([['/complaints', { about: 'ASKED_FOR_MONEY', body: 'A man asked me to pay him.', bookingId: 'b1' }], ['/complaints/k1/review', {}]]);
});

test('agreed: one choice changes at a time, and an account can be closed only without a seat', async ({ page }) => {
  const calls = await open(page, '/account/agreed');
  await expect(page.getByText('You can’t close your account while you have a seat.')).toBeVisible();
  await page.getByRole('switch', { name: 'Use my review on the website' }).click();
  await expect.poll(() => calls).toEqual([{ method: 'PATCH', path: '/bookings/b1/feedback', body: { mayShare: false } }]);
  await page.unrouteAll();
  const closing = await open(page, '/account/agreed', { bookings: [], agreed: { trips: [], hasSeat: false } });
  await page.getByRole('button', { name: 'Close my account' }).click();
  await expect.poll(() => closing.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /me/close-account']);
});

test('an upload that fails says why and what to press', async ({ page }) => {
  await open(page, '/bookings/b1/documents', { upload: 'drop' });
  const row = page.getByRole('listitem').filter({ hasText: 'Yellow fever card' });
  const choose = (name: string, mimeType: string, size = 10) => row.locator('input[type=file]').setInputFiles({ name, mimeType, buffer: Buffer.alloc(size, 1) });
  await choose('card.txt', 'text/plain');
  await expect(row.getByText('We can’t open this kind of file.')).toBeVisible();
  await choose('card.jpg', 'image/jpeg', 11 * 1024 * 1024);
  await expect(row.getByRole('button', { name: /Make it smaller/ })).toBeVisible();
  await choose('card.jpg', 'image/jpeg');
  await expect(row.getByText('The connection dropped.')).toBeVisible();
  await expect(row.getByRole('button', { name: /Carry on/ })).toBeVisible();
});

test('two-step sign-in: scan, check a code, save the recovery codes; and sign one device out', async ({ page }) => {
  const calls = await open(page, '/account/security');
  await page.getByRole('button', { name: 'Set it up' }).click();
  await expect(page.getByAltText('QR code for your authenticator app')).toBeVisible();
  await expect(page.getByText('JBSW Y3DP EHPK 3PXP')).toBeVisible();
  await page.getByRole('button', { name: 'I’ve added it' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Check code' }).click();
  await expect(page.getByText('K7QM-24XD')).toBeVisible();
  await page.getByRole('button', { name: 'I’ve saved them' }).click();
  await expect(page.getByText('K7QM-24XD')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out of Chrome on Windows' }).click();
  await expect(page.getByText('Signed out of Chrome on Windows.')).toBeVisible();
  expect(calls.map((c) => c.path)).toEqual(['/me/two-step/start', '/me/two-step/confirm', '/me/sessions/f2/revoke']);
});

test('rating a trip needs every score', async ({ page }) => {
  const calls = await open(page, '/bookings', { bookings: [past] });
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Give each part a score from 1 to 5 first.')).toBeVisible();
  for (const [part, score] of [['Your guide', '5, Excellent'], ['The hotels', '4, Good'], ['Flights and coaches', '3, Fine'], ['Help from Hajjly', '5, Excellent']]) await page.getByRole('group', { name: part }).getByRole('radio', { name: score }).check();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Jazakallahu khairan' })).toBeVisible();
  expect(calls.at(-1)).toMatchObject({ path: '/bookings/b1/feedback', body: { guide: 5, hotels: 4, transport: 3, hajjly: 5, mayShare: false } });
});

test('activity can be narrowed to one kind', async ({ page }) => {
  await open(page, '/account/activity');
  await page.getByRole('button', { name: 'Payments', exact: true }).click();
  await expect(page.getByText('Payment received, ₦600,000')).toBeVisible();
  await expect(page.getByText('International passport approved')).toHaveCount(0);
});

test('staff only see their notifications here', async ({ page }) => {
  await open(page, '/notifications', { me: { ...ME, role: 'AGENT' }, bookings: [] });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Notifications');
  await expect(page.getByRole('link', { name: 'Home', exact: true }).first()).toHaveAttribute('href', '/staff/overview');
  await expect(page.getByRole('link', { name: 'Messages' })).toHaveCount(0);
});

test('cancelled trip: pick one first, then agree a new trip or take everything back', async ({ page }) => {
  const calls = await open(page, '/bookings', { bookings: [called], options: elsewhere });
  await page.getByRole('button', { name: 'Choose this' }).click();
  await expect(page.getByText('Pick one first.')).toBeVisible();
  await page.getByRole('button', { name: /^Take my refund/ }).click();
  await page.getByRole('button', { name: 'Choose this' }).click();
  await expect(page.getByRole('button', { name: 'Start my refund' })).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByRole('button', { name: 'Back to my choices' }).click();
  await page.getByRole('button', { name: /^Move to Tech/ }).click();
  await page.getByRole('button', { name: 'Choose this' }).click();
  await expect(page.getByText('₦1,950,000').first()).toBeVisible();
  await page.getByRole('button', { name: 'Take this seat' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You’re set');
  expect(calls).toEqual([{ method: 'POST', path: '/bookings/b1/move', body: { cohortId: 'c9', termsVersion: 4, plan: { payments: 4 } } }]);
});

test('refused visa: moving takes the visa cost off, and trying again opens the papers', async ({ page }) => {
  const calls = await open(page, '/bookings', { bookings: [refused], docs: refusedDocs, options: elsewhere });
  await page.getByRole('button', { name: /^Move to Tech/ }).click();
  await page.getByRole('button', { name: 'Choose this' }).click();
  await expect(page.getByText('Visa cost, already spent')).toBeVisible();
  await expect(page.getByText('₦350,000').first()).toBeVisible(); // 3,750,000 less (3,600,000 less 200,000)
  await page.getByRole('button', { name: 'Back to my choices' }).click();
  await page.getByRole('button', { name: /^Try again/ }).click();
  await page.getByRole('button', { name: 'Choose this' }).click();
  await expect.poll(() => calls.map((c) => c.path)).toEqual(['/bookings/b1/visa-retry']);
});

test('family payment link: made for one payment, and what they see asks for a name and email', async ({ page }) => {
  const calls = await open(page, '/bookings/b1/pay/family', { bookings: [paying] });
  await page.getByRole('button', { name: 'Make the link' }).click();
  await expect(page.getByText('Add who it’s for')).toBeVisible();
  await page.getByLabel('Who’s it for?').fill('Uncle Sani');
  await page.getByRole('button', { name: 'Make the link' }).click();
  await expect.poll(() => calls.map((c) => c.body)).toEqual([{ instalmentId: 'i4', forName: 'Uncle Sani', note: expect.stringContaining('Would you help with one payment?') }]);
});

for (const [name, payFor, h1] of [['open', {}, 'Help Aisha get to Umrah'], ['paid', { state: 'PAID' }, 'This payment is made'], ['closed', { state: 'CLOSED' }, 'This link has stopped working']] as const) {
  test(`public payment page, ${name}: fits, is accessible and needs no account`, async ({ page }) => {
    await open(page, '/pay/abcdefghijklmnopqrstuvwx', { payFor, me: undefined });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(h1);
    for (const width of [page.viewportSize()!.width, 360]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => v.id)).toEqual([]);
    if (process.env.SHOTS) for (const width of [1440, 390]) { await page.setViewportSize({ width, height: 900 }); await page.screenshot({ path: `${process.env.SHOTS}/pay-for-${name}-${width}.png`, fullPage: true }); }
    if (name !== 'open') return;
    await page.getByRole('button', { name: 'Pay ₦600,000' }).click();
    await expect(page.getByText('Add your name first.')).toBeVisible();
    await page.getByLabel('Your name').fill('Sani Musa');
    await page.getByLabel('Email, for your receipt').fill('sani@x.example');
    await page.getByRole('button', { name: 'Pay ₦600,000' }).click();
    await expect(page.getByText('Checkout is closed for this test.')).toBeVisible();
  });
}

test('coming back from a family payment says thank you', async ({ page }) => {
  await open(page, '/pay/abcdefghijklmnopqrstuvwx?reference=HJ-REF-9');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Jazakallahu khairan/);
});

test('packing ticks save, and the round counter survives a reload', async ({ page }) => {
  const calls = await open(page, '/bookings/b1/pack', { bookings: [packing] });
  await page.getByLabel('Printed visa').check();
  await expect(page.getByText('2 of 12 ticked')).toBeVisible();
  await expect.poll(() => calls).toEqual([{ method: 'PUT', path: '/bookings/b1/packing', body: { items: ['PASSPORT', 'VISA'] } }]);
  await page.getByRole('link', { name: 'Open the Umrah guide' }).click();
  await page.getByRole('button', { name: '2. Tawaf' }).click();
  await page.getByRole('button', { name: 'Finished round 1' }).click();
  await page.getByRole('button', { name: 'Finished round 2' }).click();
  await page.reload();
  await page.getByRole('button', { name: '2. Tawaf' }).click();
  await expect(page.getByText('2 of 7')).toBeVisible();
});

test('lost: the hotel for that day in Arabic, and someone to call', async ({ page }) => {
  await open(page, '/bookings', { bookings: [travelling] });
  await page.getByRole('button', { name: 'I’m lost' }).click();
  await expect(page.getByText('فندق تجريبي مكة، مكة المكرمة')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Call SAMPLE Guide One' })).toHaveAttribute('href', 'tel:+966000000003');
  await page.getByRole('button', { name: 'I’m okay now' }).click();
  await expect(page.getByRole('button', { name: 'I’m lost' })).toBeVisible();
});

test('group: a hello, and WhatsApp only after a yes', async ({ page }) => {
  const calls = await open(page, '/bookings/b1/group', { bookings: [processing] });
  await page.getByRole('button', { name: 'Join the women’s group' }).click();
  await expect(page.getByText('Tick the box first, or stay with email.')).toBeVisible();
  await page.getByLabel(/I’m happy for the group/).check();
  await page.getByRole('button', { name: 'Join the women’s group' }).click();
  await expect(page.getByText('You can join the women’s group once your visa is approved.')).toBeVisible();
  await page.getByLabel('Your message').fill('Salaam everyone');
  await page.getByRole('button', { name: 'Say hello' }).click();
  await expect(page.getByText('Your hello is up.')).toBeVisible();
  expect(calls.map((c) => c.body)).toEqual([{ group: 'WOMEN', agreed: true }, { body: 'Salaam everyone' }]);
});

test('family: their consent comes first, and the menu keeps to my own seat', async ({ page }) => {
  const calls = await open(page, '/account/family', { bookings: [mum({ status: 'HELD', holdExpiresAt: day(2) }), paying] });
  await expect(page.getByRole('link', { name: 'Payments', exact: true }).first()).toHaveAttribute('href', '/bookings/b1/pay');
  await page.getByLabel('First name').fill('Musa');
  await page.getByLabel('Last name').fill('Bello');
  await page.getByRole('button', { name: 'Father' }).click();
  await page.getByRole('button', { name: 'Ask for a seat' }).click();
  await expect(page.getByText('Check with them first, then tick the box.')).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByLabel(/They know I’m doing this/).check();
  await page.getByRole('button', { name: 'Ask for a seat' }).click();
  await expect(page.getByText('We’ve asked for a seat for Musa.')).toBeVisible();
  expect(calls).toEqual([{ method: 'POST', path: '/bookings/b1/family', body: { firstName: 'Musa', lastName: 'Bello', email: '', relation: 'Father', agreed: true } }]);
});

test('support needs a yes before it is shared', async ({ page }) => {
  const calls = await open(page, '/account/support');
  await page.getByRole('button', { name: 'Wheelchair' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Tick the box so we can share it')).toBeVisible();
  await page.getByLabel(/You can share this with/).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Saved' })).toBeVisible();
  expect(calls[0]).toMatchObject({ method: 'PUT', body: { support: ['WHEELCHAIR'], agreed: true } });
});

test('display choices apply at once, and less data downloads no photo', async ({ page }) => {
  const photos: string[] = [];
  page.on('request', (r) => { if (/madinah/.test(r.url())) photos.push(r.url()); });
  await open(page, '/account/display', { me: account({ lessData: true }) });
  await expect(page.getByText('Photo hidden.')).toBeVisible();
  expect(photos).toEqual([]);
  const size = () => page.getByRole('heading', { level: 1 }).evaluate((e) => e.getBoundingClientRect().height);
  const before = await size();
  await page.getByRole('button', { name: 'Largest' }).click();
  await expect.poll(size).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Hausa' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bayananku');
  await expect(page.getByRole('link', { name: 'Gida' }).first()).toBeVisible();
});
