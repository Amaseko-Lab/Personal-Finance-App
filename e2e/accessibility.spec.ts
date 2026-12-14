import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { settled, waitForReadyState } from './helpers';

/**
 * Roadmap Stage 19 — an automated WCAG 2.2 A/AA audit (axe-core) of every
 * section on the deterministic `?seed=portfolio` corpus, in the one (dark)
 * theme and at phone width. Serious and critical findings fail the build; the full
 * list is attached to the report for review.
 */

const ROUTES: readonly { readonly path: string; readonly ready: (page: Page) => Promise<void> }[] = [
  { path: '/', ready: (p) => expect(p.getByTestId('net-worth-market')).toBeVisible({ timeout: 45_000 }) },
  { path: '/transactions', ready: (p) => expect(p.getByRole('table').first()).toBeVisible({ timeout: 45_000 }) },
  { path: '/budget', ready: (p) => expect(p.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 45_000 }) },
  { path: '/goals', ready: (p) => expect(p.getByText('Emergency fund').first()).toBeVisible({ timeout: 45_000 }) },
  { path: '/plan', ready: (p) => expect(p.getByTestId('plan-start')).toBeVisible({ timeout: 45_000 }) },
  { path: '/reports', ready: (p) => expect(p.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 45_000 }) },
  { path: '/investments', ready: (p) => expect(p.getByTestId('market-net-worth')).toBeVisible({ timeout: 45_000 }) },
  { path: '/assistant', ready: (p) => expect(p.getByRole('group', { name: 'Suggested questions' })).toBeVisible({ timeout: 45_000 }) },
  // The Settings list, then each section on its own page (#104).
  ...['/settings', '/settings/accounts', '/settings/categories', '/settings/rules', '/settings/data', '/settings/sync', '/settings/ai-providers', '/settings/appearance'].map((path) => ({
    path,
    ready: (p: Page) => expect(p.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 45_000 }),
  })),
];

async function audit(page: Page, label: string): Promise<void> {
  await settled(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  await test.info().attach(`axe-${label}`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const summary = blocking.flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(' ')} :: ${(n.any[0]?.message ?? n.failureSummary ?? '').slice(0, 200)}`));
  expect(summary, `${label}: serious/critical axe violations`).toEqual([]);
}

// Meridian is dark only (design round 3), so there is one theme to audit.
for (const route of ROUTES) {
  test(`${route.path} has no serious accessibility violations`, async ({ page }) => {
    await page.goto(`${route.path}${route.path.includes('?') ? '&' : '?'}seed=portfolio`);
    await waitForReadyState(page);
    await route.ready(page);
    await audit(page, `dark${route.path.replace(/\//g, '_') || '_root'}`);
  });
}

test('phone width: the dashboard and the More menu have no serious accessibility violations', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/?seed=portfolio');
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 45_000 });
  // The heading is already visible over the skeleton. Require the seeded account
  // cards to mount and finish their entrance before measuring text contrast.
  const accounts = page.getByRole('region', { name: 'Your accounts' });
  await expect(accounts.getByTestId('mobile-accounts-bank')).toBeVisible();
  await expect(accounts).toHaveCSS('opacity', '1');
  await audit(page, 'phone-home');
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'More' }).click();
  await expect(page.getByRole('navigation', { name: 'More destinations' })).toBeVisible();
  await audit(page, 'phone');
});
