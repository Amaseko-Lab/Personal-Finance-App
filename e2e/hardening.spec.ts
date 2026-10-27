import { test, expect } from '@playwright/test';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 20 — release hardening in the production build, served with
 * the production security headers (vite preview shares `src/security/headers`).
 */

const ROUTES = ['/', '/net-worth', '/transactions', '/budget', '/goals', '/plan', '/reports', '/investments', '/assistant', '/settings', '/settings/accounts', '/settings/categories', '/settings/rules', '/settings/data', '/settings/sync', '/settings/ai-providers', '/settings/appearance'];

test('the app is served with the production security headers', async ({ page }) => {
  const response = await page.goto('/');
  const headers = response!.headers();
  expect(headers['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['x-frame-options']).toBe('DENY');
});

test('every page loads under the CSP with no console errors, page errors or CSP violations', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });

  await page.goto('/?seed=portfolio');
  const state = await waitForReadyState(page);
  expect(state.seeded).toBe(true);
  for (const route of ROUTES) {
    await page.goto(route);
    await waitForReadyState(page);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 45_000 });
  }
  expect(problems).toEqual([]);
});
