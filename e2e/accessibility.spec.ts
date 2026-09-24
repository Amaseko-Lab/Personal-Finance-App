import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 19 — an automated WCAG 2.2 A/AA audit (axe-core) of every
 * section on the deterministic `?seed=portfolio` corpus, in both themes and
 * at phone width. Serious and critical findings fail the build; the full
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
  { path: '/settings', ready: (p) => expect(p.getByRole('heading', { name: 'Appearance' })).toBeVisible({ timeout: 45_000 }) },
];

async function audit(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  await test.info().attach(`axe-${label}`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const summary = blocking.flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(' ')} :: ${(n.any[0]?.message ?? n.failureSummary ?? '').slice(0, 200)}`));
  expect(summary, `${label}: serious/critical axe violations`).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    for (const route of ROUTES) {
      test(`${route.path} has no serious accessibility violations`, async ({ page }) => {
        await page.goto(`${route.path}${route.path.includes('?') ? '&' : '?'}seed=portfolio`);
        await waitForReadyState(page);
        await route.ready(page);
        await audit(page, `${scheme}${route.path.replace(/\//g, '_') || '_root'}`);
      });
    }
  });
}

test('phone width: the dashboard and the More menu have no serious accessibility violations', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/?seed=portfolio');
  await waitForReadyState(page);
  await expect(page.getByTestId('net-worth-market')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('navigation', { name: 'More destinations' })).toBeVisible();
  await audit(page, 'phone');
});
