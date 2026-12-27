import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const OPERATOR = { id: 'o1', email: 'ops@hajjly.test', firstName: 'Musa', lastName: 'Ali', role: 'OPERATOR', emailVerified: true, onboardedAt: new Date().toISOString(), operatorId: 'op1', consents: [], interests: [], communityTags: [] };
const row = (bookingId: string, name: string, over: object = {}) => ({
  bookingId, reference: bookingId, cohortId: 'c1', cohortTitle: 'Tech Umrah', status: 'PAID',
  traveller: { id: bookingId, name, email: null, phone: null, profession: 'Engineer', city: 'Kano' },
  paymentsPaid: 1, paymentsTotal: 3, fullyPaid: false, paidMinor: '0', packagePriceMinor: '0', currency: 'NGN', documentsApproved: 0, documentsRequired: 3,
  stage: null, operatorDecision: null, needsConfirming: false, cancelledAt: null, roomId: null, roomName: null, supportTags: [], ...over,
});

const FILE = {
  bookingId: 'b1', reference: 'HJ-1', status: 'PAID', traveller: { id: 'b1', name: 'Aisha Bello', email: null, phone: null }, stage: 'VISA_PROCESSING', nextStages: ['VISA_APPROVED', 'VISA_REFUSED'],
  cohort: { id: 'c1', title: 'Tech Umrah', departureDate: '2027-03-10', returnDate: '2027-03-20', operatorName: 'Noor Travels' }, checklist: [], history: [], nextOfKin: null, assignedAgent: null, operatorDecision: null, readyForOperator: true, visaCostMinor: '0',
};

/** The operator's travellers page. Answers to a decision come from `answers`, in order. */
async function open(page: Page, answers: { status: number; message?: string }[]) {
  const sent: unknown[] = [];
  await page.route('**/api/v1/**', (r) => {
    const path = new URL(r.request().url()).pathname.replace('/api/v1', '');
    const json = (status: number, body: unknown) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/me') return json(200, OPERATOR);
    if (path === '/auth/csrf') return json(200, { csrfToken: 't' });
    if (path === '/notifications') return json(200, { unread: 0, items: [] });
    if (path === '/site-status') return json(200, { notices: [], pause: null });
    if (path === '/operator/travellers') return json(200, [row('b1', 'Aisha Bello', { needsConfirming: true }), row('b2', 'Yusra Sani', { status: 'HELD' }), row('b3', 'Bala Musa', { status: 'CANCELLED' })]);
    if (path === '/operator/home') return json(200, { operator: { name: 'Noor Travels' }, waiting: [], departures: [] });
    if (path === '/operator/bookings/b1/file') return json(200, FILE);
    if (path === '/operator/bookings/b2/file') {
      sent.push('b2');
      return json(404, { error: { code: 'NOT_FOUND', message: 'Booking not found.', details: {} } });
    }
    if (path === '/operator/bookings/b1/stage') {
      sent.push(r.request().postDataJSON());
      return json(200, { ...FILE, stage: 'VISA_REFUSED', nextStages: [], visaCostMinor: '15000050' });
    }
    if (path.endsWith('/decision')) {
      sent.push(r.request().postDataJSON());
      const a = answers.shift()!;
      return a.status === 200 ? json(200, {}) : json(a.status, { error: { code: 'CONFLICT', message: a.message, details: {} } });
    }
    return json(200, []);
  });
  await page.goto('/operator/travellers');
  await expect(page.getByRole('heading', { name: 'New travellers to confirm' })).toBeVisible();
  return sent;
}
const alert = (page: Page) => page.locator('.ui-toasts [role=alert]');

test('a failed action shows a toast that stays, closes, and goes when they try again', async ({ page }) => {
  await open(page, [{ status: 409, message: 'First problem.' }, { status: 409, message: 'Second problem.' }, { status: 200 }]);
  const confirm = page.getByRole('button', { name: 'Confirm', exact: true });
  await confirm.click();
  await expect(alert(page)).toHaveText('First problem.');
  await expect(alert(page)).toBeInViewport();
  expect((await new AxeBuilder({ page }).include('.ui-toasts').analyze()).violations).toEqual([]);
  await page.waitForTimeout(6500); // longer than good news stays
  await expect(alert(page)).toHaveText('First problem.');
  await page.getByRole('button', { name: 'Close message' }).click();
  await expect(alert(page)).toBeEmpty();
  await confirm.click();
  await expect(alert(page)).toHaveText('Second problem.');
  await confirm.click();
  await expect(alert(page)).toBeEmpty();
});

test('an error does not follow them to another page', async ({ page }) => {
  await open(page, [{ status: 409, message: 'First problem.' }]);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(alert(page)).toHaveText('First problem.');
  await page.locator('a[href="/operator/departures"]:visible').first().click();
  await expect(page).toHaveURL(/\/operator\/departures$/);
  await expect(alert(page)).toBeEmpty();
});

test('only paid travellers are listed to confirm, and saying no asks first', async ({ page }) => {
  const sent = await open(page, [{ status: 200 }]);
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toHaveCount(1);
  await expect(page.getByRole('row', { name: /Yusra Sani/ })).toContainText('Waiting to pay');
  await page.getByRole('button', { name: 'Can’t take' }).click();
  await expect(page.getByText('Aisha Bello has already paid.')).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Yes, I can’t take them' }).click();
  await expect.poll(() => sent).toEqual([{ decision: 'REJECT', reason: expect.any(String) }]);
});

test('a refused visa asks first, and passes on what it cost', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // colours are measured, so nothing may be mid-fade
  const sent = await open(page, []);
  await expect(page.getByRole('link', { name: 'Bala Musa' })).toHaveCount(0); // operators cannot open a cancelled booking
  await page.getByRole('link', { name: 'Aisha Bello' }).click();
  await page.getByLabel(/What has the visa cost you/).fill('150,000.50');
  await page.getByRole('button', { name: 'Visa refused' }).click();
  expect(sent).toEqual([]);
  expect((await new AxeBuilder({ page }).include('.tp-area').analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Yes, it was refused' }).click();
  await expect.poll(() => sent).toEqual([{ stage: 'VISA_REFUSED', visaCostMinor: '15000050' }]);
  await expect(page.getByRole('button', { name: 'Visa refused' })).toHaveCount(0);
});

test('display choices apply at once for operators, and come back if they did not save', async ({ page }) => {
  await open(page, []);
  let me: object = OPERATOR;
  let broken = false;
  await page.route('**/api/v1/me', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) }));
  await page.route('**/api/v1/me/preferences', (r) => {
    if (broken) return r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'We couldn’t save that.', details: {} } }) });
    me = { ...OPERATOR, preferences: r.request().postDataJSON() };
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) });
  });
  await page.route('**/api/v1/operator/business', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'Noor Travels' }) }));
  await page.goto('/operator/business/display');
  await page.getByRole('button', { name: 'Hausa' }).click();
  await expect(page.getByRole('link', { name: 'Matafiya' }).locator('visible=true').first()).toBeVisible();
  await page.getByRole('button', { name: 'Largest' }).click();
  await expect(page.locator('.hb.tp')).toHaveAttribute('style', /1\.25/);
  const listen = page.getByRole('switch', { name: 'Show a Listen button on messages' });
  expect((await listen.boundingBox())!.height).toBeLessThan(50); // the knob style, not a button
  broken = true;
  await listen.click();
  await expect(alert(page)).toHaveText('We couldn’t save that.');
  await expect(listen).toHaveAttribute('aria-checked', 'false');
});

test('operators get recovery codes on their Security page, and cannot turn two-step sign-in off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, []);
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  let left = 0;
  await page.route('**/api/v1/operator/business', (r) => r.fulfill(json({ name: 'Noor Travels', team: [] })));
  await page.route('**/api/v1/me/two-step', (r) => r.fulfill(json({ enabled: true, recoveryCodesLeft: left })));
  await page.route('**/api/v1/me/two-step/recovery-codes', (r) => {
    left = 2;
    return r.fulfill(json({ codes: ['K7QM-24XD', 'R9TB-61HW'] }));
  });
  await page.goto('/operator/business/security');
  await expect(page.getByRole('heading', { name: 'Two-step sign-in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn off' })).toHaveCount(0);
  await expect(page.locator('a[href="/auth/mfa"]')).toHaveCount(0);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Get recovery codes' }).click();
  await page.getByLabel(/6-digit code/).fill('123456');
  await page.getByRole('button', { name: 'Show my codes' }).click();
  await expect(page.getByText('K7QM-24XD')).toBeVisible();
  await page.getByRole('button', { name: 'I’ve saved them' }).click();
  await expect(page.getByText('2 recovery codes left.')).toBeVisible();
});

test('someone who has not paid cannot be opened, and the page says why', async ({ page }) => {
  const sent = await open(page, []);
  await page.goto('/operator/bookings/b2');
  await expect(page.getByRole('heading', { name: 'You can’t open this traveller' })).toBeVisible();
  await page.waitForTimeout(1500); // a retry would have gone by now
  expect(sent).toEqual(['b2']);
  await page.getByRole('link', { name: 'See all travellers' }).click();
  await expect(page).toHaveURL(/\/operator\/travellers$/);
});
