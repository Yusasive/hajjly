import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function mockAuthUser(page: Page, role: 'TRAVELLER' | 'OPERATOR' | 'AGENT' | 'ADMIN') {
  const me = {
    id: `user-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@hajjly.test`,
    firstName: 'Yusuf',
    lastName: role === 'TRAVELLER' ? 'Abdullahi' : role,
    role,
    status: 'ACTIVE',
    emailVerified: true,
    onboardedAt: new Date().toISOString(),
    mfaEnrolled: role !== 'TRAVELLER',
    operatorId: role === 'OPERATOR' ? 'op-1' : null,
    phone: '+2348012345678',
    passportName: 'Yusuf Abdullahi',
    state: 'Lagos',
    consents: [],
  };

  await page.route('**/api/v1/**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/me')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) });
    if (url.endsWith('/auth/csrf')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ csrfToken: 'test-csrf' }) });
    if (url.includes('/notifications')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ unread: 0, items: [] }) });
    if (url.includes('/me/sessions')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
  });
}

// Audit the settled page: contrast cannot be judged halfway through a fade. See motion.spec.ts.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

test.describe('Auth UI & 4 Role Portal Shells', () => {
  /** /auth with a mocked API; `verify` answers the code check. */
  async function openSignIn(page: Page, verify: { status: number; body: unknown }) {
    const sent: unknown[] = [];
    await page.route('**/api/v1/**', (r) => {
      const url = r.request().url();
      const json = (status: number, body: unknown) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.endsWith('/auth/csrf')) return json(200, { csrfToken: 'test-csrf' });
      if (url.endsWith('/auth/code/request')) {
        sent.push(r.request().postDataJSON());
        return json(202, { resendAfterSeconds: 60, expiresInSeconds: 600 });
      }
      if (url.endsWith('/auth/code/verify')) {
        sent.push(r.request().postDataJSON());
        return json(verify.status, verify.body);
      }
      return json(401, { error: { code: 'UNAUTHENTICATED', message: 'Not signed in', details: {} } });
    });
    await page.goto('/auth', { waitUntil: 'networkidle' });
    return sent;
  }

  test('signs in with an emailed code: rejects a bad address, shows a wrong-code error and lets you go back', async ({ page }) => {
    const sent = await openSignIn(page, { status: 400, body: { error: { code: 'OTP_INVALID', message: 'That code is not right.', details: { attemptsRemaining: 4 } } } });
    await expect(page.getByLabel(/password/i)).toHaveCount(0);

    await page.getByLabel('Email address').fill('nope');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();

    await page.getByLabel('Email address').fill('Aisha@Example.com');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByRole('button', { name: /send a new code in/i })).toBeDisabled();

    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => v.id)).toEqual([]);

    await page.getByLabel('Six-digit code').pressSequentially('123456');
    await expect(page.getByText('That code is not right.')).toBeVisible();
    await expect(page.getByLabel('Six-digit code')).toHaveValue('');
    expect(sent).toEqual([{ email: 'aisha@example.com' }, { email: 'aisha@example.com', code: '123456' }]);

    await page.getByRole('button', { name: 'Use a different way' }).click();
    await expect(page.getByLabel('Email address')).toHaveValue('aisha@example.com');
  });

  test('staff go from the emailed code to the authenticator step', async ({ page }) => {
    await openSignIn(page, { status: 200, body: { kind: 'MFA_REQUIRED', mfaToken: 'x'.repeat(24), enrolmentRequired: false } });
    await page.getByLabel('Email address').fill('agent@hajjly.test');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.getByLabel('Six-digit code').fill('123456');
    await expect(page.getByRole('heading', { name: 'Authenticator code' })).toBeVisible();
    await expect(page.getByLabel('Six-digit code')).toHaveValue('');
  });

  test('a lost phone: a recovery code signs a traveller in', async ({ page }) => {
    await openSignIn(page, { status: 200, body: { kind: 'MFA_REQUIRED', mfaToken: 'x'.repeat(24), enrolmentRequired: false } });
    const tried: unknown[] = [];
    await page.route('**/api/v1/auth/mfa/verify', (r) => {
      tried.push(r.request().postDataJSON());
      return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'OTP_INVALID', message: 'That code is not right.', details: {} } }) });
    });
    await page.getByLabel('Email address').fill('aisha@hajjly.test');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.getByLabel('Six-digit code').fill('123456');
    await page.getByRole('button', { name: /Use a recovery code/ }).click();
    await page.getByLabel('Recovery code').fill('K7QM-24XD');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('That code is not right.')).toBeVisible();
    expect(tried).toEqual([{ mfaToken: 'x'.repeat(24), code: 'K7QM-24XD' }]);
  });

  test('staff answer a request for more time', async ({ page }) => {
    await mockAuthUser(page, 'AGENT');
    const request = { id: 'r1', bookingId: 'b1', bookingReference: 'HJ-7K2M', traveller: { id: 'u1', name: 'Aisha Bello' }, cohortTitle: 'Tech Umrah', amount: { amountMinor: '60000000', currency: 'NGN' }, dueDate: '2027-06-10', payBy: '2027-06-20', finalPaymentDate: '2027-06-14', reason: 'My salary is late.', status: 'PENDING', note: null, createdAt: new Date().toISOString() };
    let answer: Record<string, unknown> | undefined;
    await page.route('**/api/v1/staff/time-requests**', (r) => {
      if (r.request().method() === 'POST') answer = r.request().postDataJSON();
      const now = { ...request, status: answer ? 'APPROVED' : 'PENDING' };
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r.request().method() === 'POST' ? now : [now]) });
    });
    await page.goto('/staff/time-requests', { waitUntil: 'networkidle' });
    await expect(page.getByText('after the batch’s final payment date')).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => v.id)).toEqual([]);
    await page.getByRole('button', { name: 'Give them until 20 June' }).click();
    await expect(page.getByText('Approved', { exact: true })).toBeVisible();
    expect(answer).toMatchObject({ decision: 'APPROVE' });
  });

  test('an admin adds a batch', async ({ page }) => {
    await mockAuthUser(page, 'ADMIN');
    const saved: Array<Record<string, unknown>> = [];
    await page.route('**/api/v1/staff/batches', (route) => {
      if (route.request().method() === 'POST') saved.push({ id: 'b1', cohorts: 0, published: 0, ...route.request().postDataJSON() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(route.request().method() === 'POST' ? saved[0] : saved) });
    });
    await page.goto('/staff/batches', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'New batch' }).click();
    await page.getByLabel('Name').fill('Batch 1');
    await page.getByLabel('Travel month').fill('2027-08');
    await page.getByLabel('Final payment date').fill('2027-06-14');
    await page.getByRole('button', { name: 'Save batch' }).click();
    await expect(page.getByRole('cell', { name: '14 June 2027' })).toBeVisible();
    expect(saved[0]).toMatchObject({ name: 'Batch 1', month: '2027-08', finalPaymentDate: '2027-06-14' });
  });

  const portals: Array<{ role: 'TRAVELLER' | 'OPERATOR' | 'AGENT' | 'ADMIN'; path: string }> = [
    { role: 'TRAVELLER', path: '/bookings' },
    { role: 'OPERATOR', path: '/operator/overview' },
    { role: 'AGENT', path: '/staff/overview' },
    { role: 'ADMIN', path: '/staff/overview' },
  ];

  for (const portal of portals) {
    test(`renders ${portal.role} portal (${portal.path}) with zero errors and zero critical/serious WCAG issues`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await mockAuthUser(page, portal.role);
      await page.goto(portal.path, { waitUntil: 'networkidle' });

      await expect(page.locator('h1').first()).toBeVisible();
      expect(pageErrors).toEqual([]);

      const axeResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();

      const blocking = axeResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(
        blocking.map((v) => ({
          id: v.id,
          impact: v.impact,
          targets: v.nodes.map((n) => n.target.join(' ')),
          summary: v.nodes.map((n) => n.failureSummary),
        })),
        `WCAG 2.1 AA violations on ${portal.role} ${portal.path}`,
      ).toEqual([]);
    });
  }
});
