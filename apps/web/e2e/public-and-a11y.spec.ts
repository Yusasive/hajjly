import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PUBLIC_ROUTES = [
  { path: '/', heading: /go with people\s*like you/i },
  { path: '/how-it-works', heading: /how your umrah comes together/i },
  { path: '/for-operators', heading: /more pilgrims, less paperwork/i },
  { path: '/help', heading: /how can we help/i },
  { path: '/cohorts', heading: /find your people/i },
  { path: '/auth', heading: /sign in|welcome|hajjly/i },
];

// Audit the settled page: contrast cannot be judged halfway through a fade. See motion.spec.ts.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

test.describe('Public routes, AC10 compliance & WCAG 2.1 AA', () => {
  for (const route of PUBLIC_ROUTES) {
    test(`renders ${route.path} with zero critical/serious WCAG 2.1 AA violations`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // Stub API calls so public pages never stall waiting on a local API server
      await page.route('**/api/v1/**', (r) => {
        const url = r.request().url();
        if (url.endsWith('/me')) return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Not signed in' } }) });
        if (url.includes('/cohorts')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
        if (url.endsWith('/auth/csrf')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ csrfToken: 'test-csrf' }) });
        return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
      });

      const response = await page.goto(route.path, { waitUntil: 'networkidle' });
      expect(response?.status()).toBeLessThan(400);

      await expect(page.locator('h1').first()).toBeVisible();
      await expect(page.locator('h1').first()).toContainText(route.heading);

      // Branded 404/error check & zero runtime exceptions
      expect(pageErrors).toEqual([]);

      // WCAG 2.1 A & AA automated accessibility gate (fail on critical or serious)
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
        `WCAG 2.1 AA violations on ${route.path}`,
      ).toEqual([]);
    });
  }

  for (const [from, to] of [['/faq', '/help'], ['/why-hajjly', '/how-it-works']] as const) {
    test(`redirects ${from} to ${to}`, async ({ page }) => {
      await page.goto(from);
      expect(new URL(page.url()).pathname).toBe(to);
    });
  }

  test('renders branded 404 page for unknown routes', async ({ page }) => {
    const res = await page.goto('/this-route-does-not-exist-hajjly', { waitUntil: 'networkidle' });
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toContainText(/couldn't find/i);
  });
});
