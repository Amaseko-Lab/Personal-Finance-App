import { test, expect } from '@playwright/test';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 17 — the Overview as the finance dashboard, in the production
 * build against the real OPFS Store, on the deterministic `?seed=portfolio`
 * corpus (figures documented in `src/app/store/seed-portfolio.ts`).
 */

test('the dashboard unifies net worth at market value, flow, spending, budgets, goals and investments', async ({ page }) => {
  await page.goto('/?seed=portfolio&month=2026-09');
  const state = await waitForReadyState(page);
  expect(state.seeded).toBe(true);
  await expect(page.getByTestId('net-worth')).toHaveText('$70,700.00', { timeout: 45_000 });
  await expect(page.getByTestId('net-worth-market')).toHaveText('$79,050.00');
  await expect(page.getByTestId('flow-savings-rate')).toHaveText('50.00%');
  await expect(page.getByTestId('dashboard-spend-rent')).toHaveText('$2,000.00');
  await expect(page.getByRole('progressbar', { name: 'Dining budget used' })).toHaveAttribute('aria-valuetext', '125.00% used');
  await expect(page.getByRole('progressbar', { name: 'Emergency fund funded' })).toHaveAttribute('aria-valuetext', '50.00% funded');
  await expect(page.getByTestId('dashboard-investments-gain')).toHaveText('+$8,350.00');

  // Drill from a category to the filtered ledger.
  await page.getByRole('list', { name: 'Top spending categories' }).getByRole('link', { name: 'Groceries' }).click();
  await expect(page).toHaveURL(/\/transactions\?kinds=expense&status=cleared&from=2026-09-01&to=2026-09-30&category=groceries/);
});

test('saving a plan shows its snapshot on the dashboard after navigating back', async ({ page }) => {
  await page.goto('/plan?seed=portfolio');
  await waitForReadyState(page);
  await page.getByRole('button', { name: 'Save as my plan' }).click({ timeout: 45_000 });
  await expect(page.getByRole('status').filter({ hasText: 'Plan saved.' })).toBeVisible();
  await page.getByRole('link', { name: 'Overview' }).first().click();
  await expect(page.getByTestId('dashboard-plan-final')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('link', { name: 'Open the plan →' })).toBeVisible();
});

test('the dashboard fits a phone-width viewport without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/?seed=portfolio&month=2026-09');
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('net-worth')).toHaveText('$70,700.00');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('an earlier month shows net worth at that month-end, with today\'s figure labelled separately', async ({ page }) => {
  await page.goto('/?seed=portfolio&month=2026-03');
  await waitForReadyState(page);
  await expect(page.getByTestId('net-worth')).toHaveText('$52,700.00', { timeout: 45_000 });
  await expect(page.getByTestId('net-worth-headline')).toContainText('As of Mar 31, 2026');
  await expect(page.getByTestId('net-worth-today')).toContainText('Today: $70,700.00');

  await page.goto('/net-worth?month=2026-03');
  await expect(page.getByTestId('net-worth')).toHaveText('$52,700.00', { timeout: 45_000 });
  await expect(page.getByTestId('net-worth-today')).toContainText('Today: $70,700.00');
});
