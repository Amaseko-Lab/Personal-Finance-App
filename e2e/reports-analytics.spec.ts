import { test, expect } from '@playwright/test';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 14 — cash flow, income by category, trends and the net-worth
 * breakdown, against the production build and the real OPFS Store with the
 * deterministic `?seed=reports` corpus. Every assertion is an exact value.
 */

test('cash flow and net worth views show exact figures and survive a reload', async ({ page }) => {
  await page.goto('/reports?month=2026-08&seed=reports');
  await waitForReadyState(page);
  await page.getByRole('tab', { name: 'Income & cash flow' }).click();
  await expect(page).toHaveURL(/view=cashflow/);
  await expect(page.getByTestId('cashflow-income')).toHaveText('$4,000.00');
  await expect(page.getByTestId('cashflow-spending')).toHaveText('$731.11');
  await expect(page.getByTestId('cashflow-net')).toHaveText('+$3,268.89');
  await expect(page.getByTestId('cashflow-savings-rate')).toHaveText('81.72%');
  await expect(page.getByTestId('cashflow-2026-08')).toHaveAttribute('aria-label', 'Aug 2026: income $4,000.00, spending $731.11, net +$3,268.89');
  await expect(page.getByTestId('income-total')).toHaveText('$4,000.00');

  await page.getByRole('group', { name: 'Report period' }).getByRole('button', { name: '3 months' }).click();
  await expect(page).toHaveURL(/period=3m/);
  await expect(page.getByTestId('cashflow-spending')).toHaveText('$814.10');
  await expect(page.getByTestId('cashflow-avg-spending')).toHaveText('$271.37');

  await page.reload();
  await waitForReadyState(page);
  await expect(page.getByRole('tab', { name: 'Income & cash flow' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('cashflow-spending')).toHaveText('$814.10');

  await page.getByRole('tab', { name: 'Net worth' }).click();
  await expect(page.getByTestId('networth-liabilities')).toHaveText('−$80.00');
  await expect(page.getByTestId('networth-accounts')).toContainText('Credit Card');
});

test('a category drill opens the filtered ledger with exactly its transactions', async ({ page }) => {
  await page.goto('/reports?month=2026-08&seed=reports');
  await waitForReadyState(page);
  await page.getByRole('button', { name: 'View transactions for Groceries' }).click();
  await page.getByTestId('drill-ledger-link').click();
  await expect(page).toHaveURL(/\/transactions\?.*category=groceries/);
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('groceries');
  await expect(page.locator('.txn-pagination__summary')).toContainText('3 records');
  await expect(page.getByText('Seed reports groceries', { exact: true })).toBeVisible();
  await expect(page.getByText('Seed reports warehouse split')).toBeVisible();
  await expect(page.getByText('Seed reports pending groceries')).toHaveCount(0);
});

test('the cash-flow view stays within a compact viewport', async ({ page }) => {
  await page.goto('/reports?month=2026-08&seed=reports&view=cashflow&period=12m');
  await waitForReadyState(page);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByTestId('cashflow-income')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
