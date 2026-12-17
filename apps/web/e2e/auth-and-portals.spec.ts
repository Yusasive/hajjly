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

test.describe('Auth UI & 4 Role Portal Shells', () => {
  test('switches cleanly between Sign In, Create Account, and Forgot Password on /auth', async ({ page }) => {
    await page.route('**/api/v1/**', (r) => {
      if (r.request().url().endsWith('/me')) return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Not signed in' } }) });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ csrfToken: 'test-csrf' }) });
    });

    await page.goto('/auth', { waitUntil: 'networkidle' });
    await expect(page.getByRole('tab', { name: /sign in/i })).toBeVisible();

    await page.getByRole('tab', { name: /create account/i }).click();
    await expect(page.getByLabel(/first name/i)).toBeVisible();

    await page.getByRole('tab', { name: /sign in/i }).click();
    await page.getByRole('button', { name: /forgot password/i }).click();
    await expect(page.getByRole('button', { name: /send reset code/i })).toBeVisible();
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
