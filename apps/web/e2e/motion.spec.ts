import { expect, test, type Page } from '@playwright/test';

const TRAVELLER = { id: 'u1', email: 'aisha@hajjly.test', firstName: 'Aisha', lastName: 'Bello', role: 'TRAVELLER', emailVerified: true, onboardedAt: new Date().toISOString(), operatorId: null, consents: [], interests: [], communityTags: [] };

async function mockApi(page: Page, me: object | null) {
  await page.route('**/api/v1/**', (r) => {
    const url = r.request().url();
    const json = (status: number, body: unknown) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.endsWith('/me')) return me ? json(200, me) : json(401, { error: { code: 'UNAUTHENTICATED', message: 'Not signed in', details: {} } });
    if (url.endsWith('/auth/csrf')) return json(200, { csrfToken: 't' });
    if (url.includes('/notifications')) return json(200, { unread: 0, items: [] });
    if (url.includes('/auth/refresh')) return json(401, { error: { code: 'UNAUTHENTICATED', message: 'x', details: {} } });
    return json(200, []);
  });
}

/** Everything still moving, ignoring the loading spinner. */
const moving = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);

test('scrolling reveals blocks, and every block ends up fully visible', async ({ page }) => {
  await mockApi(page, null);
  await page.goto('/how-it-works', { waitUntil: 'networkidle' });
  await expect.poll(() => moving(page)).toBe(0);

  // Nothing waits hidden for a script to show it.
  const target = page.locator('#refunds .hb-two > *').first();
  expect(await target.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');

  const animated = await target.evaluate(async (el) => {
    el.scrollIntoView({ behavior: 'instant', block: 'center' });
    for (let i = 0; i < 30; i++) {
      await new Promise(requestAnimationFrame);
      if (el.getAnimations().length) return true;
    }
    return false;
  });
  expect(animated).toBe(true);

  await expect.poll(() => moving(page)).toBe(0);
  const faded = await page.evaluate(() => [...document.querySelectorAll('.hb *')].filter((el) => Number(getComputedStyle(el).opacity) < 1).map((el) => el.className));
  expect(faded).toEqual([]);
});

test('questions open and close', async ({ page }) => {
  await mockApi(page, null);
  await page.goto('/help', { waitUntil: 'networkidle' });
  const answer = page.getByText('By card, bank transfer or USSD');
  await expect(answer).toBeHidden();
  await page.getByText('How can I pay?').click();
  await expect(answer).toBeVisible();
  await page.getByText('How can I pay?').click();
  await expect(answer).toBeHidden();
});

test('the payment example adds up, and the batches switch', async ({ page }) => {
  await mockApi(page, null);
  await page.goto('/', { waitUntil: 'networkidle' });
  const rows = page.locator('.hb-plan li');
  // The server renders batches from the API. The amounts are unit tested in packages/shared.
  test.skip((await rows.count()) === 0, 'No API with batches behind this build');
  await expect(page.getByText('6 payments of ₦600,000')).toBeVisible();
  await expect(rows).toHaveCount(6);
  await expect(rows.last()).toContainText('14 June');

  // The last payment takes the remainder, so the rows always total the price.
  await page.getByRole('button', { name: '7', exact: true }).click();
  await page.getByLabel('Example price, in naira').fill('1000000');
  const amounts = await rows.evaluateAll((els) => els.map((el) => Number(el.lastElementChild!.textContent!.replace(/\D/g, ''))));
  expect(amounts).toHaveLength(7);
  expect(amounts.reduce((a, b) => a + b)).toBe(1_000_000);

  await page.getByRole('button', { name: 'Pay in full' }).click();
  await expect(page.getByText('₦1,000,000 once')).toBeVisible();

  await page.getByRole('button', { name: 'Batch 3, December' }).click();
  await page.getByRole('button', { name: 'Custom' }).click();
  await page.getByRole('button', { name: 'Weekly' }).click();
  await expect(rows).toHaveCount(6); // long plans are shortened
  await expect(rows.nth(4)).toContainText('more like this');
  await expect(rows.last()).toContainText('11 October');

  const batch = page.getByRole('group', { name: 'Batch', exact: true }).getByRole('button', { name: /Batch 2/ });
  await batch.click();
  await expect(batch).toHaveAttribute('aria-pressed', 'true');
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  for (const [path, me] of [['/', null], ['/auth', null], ['/bookings', TRAVELLER]] as const) {
    test(`${path} keeps still`, async ({ page }) => {
      await mockApi(page, me);
      await page.goto(path, { waitUntil: 'networkidle' });
      await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
      expect(await moving(page)).toBe(0);
    });
  }
});
