import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { expectAccessibleInThemes } from './a11y';
import { gotoSeededTransactions, waitForReadyState } from './helpers';

/**
 * Stage 16 — automated WCAG 2.2 A/AA checks (axe-core) of representative,
 * populated production states in the real engines.
 *
 * Every scan runs only after the Store is ready and an exact value for that
 * state is on screen, and each state is scanned in the light and dark themes
 * (plus 390 px where the layout differs). Chromium runs every state; Firefox
 * runs the `@cross-browser` subset; WebKit's reachable states are scanned in
 * e2e/browser-matrix.spec.ts. Any violation fails: no rule is disabled and no
 * selector is excluded.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const SUMMARY = '.txn-pagination__summary';

/** Click Previous/Next until the budget shows the seed month (2026-08). */
async function goToSeedMonth(page: Page): Promise<void> {
  const now = new Date();
  const delta = (now.getFullYear() - 2026) * 12 + (now.getMonth() + 1 - 8);
  const button = delta > 0 ? 'Previous month' : 'Next month';
  for (let i = 0; i < Math.abs(delta); i++) await page.getByRole('button', { name: button }).click();
  await expect(page.getByText('August 2026')).toBeVisible();
}

test('Overview (populated) has no WCAG A/AA violations', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
  await page.goto('/?seed=history&month=2026-08');
  await waitForReadyState(page);
  await expect(page.getByTestId('net-worth')).toHaveText('$36,405.00');
  await expect(page.locator('#net-worth-history-table')).toBeAttached();
  await expectAccessibleInThemes(page, 'Overview', { compact: true });
});

test('Net worth with a selected point has no WCAG A/AA violations', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/net-worth?seed=history&month=2026-08');
  await waitForReadyState(page);
  await expect(page.getByTestId('net-worth')).toHaveText('$36,405.00');
  const listbox = page.getByRole('listbox');
  await listbox.focus();
  await page.keyboard.press('End');
  await expect(page.getByTestId('deltas-panel')).toBeVisible();
  await expectAccessibleInThemes(page, 'Net worth · point selected');
});

test('Transactions, its failed form and its delete confirmation have no WCAG A/AA violations', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');
  await expectAccessibleInThemes(page, 'Transactions', { compact: true });

  await page.getByRole('button', { name: 'Add transaction' }).click();
  const form = page.getByRole('form', { name: 'Add transaction' });
  await form.getByRole('button', { name: 'Add transaction' }).click();
  await expect(form.getByLabel('Amount')).toHaveAttribute('aria-invalid', 'true');
  await expectAccessibleInThemes(page, 'Transactions · add form with validation errors');
  await form.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('row', { name: /Seed groceries/ }).getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete this transaction?' });
  await expect(dialog).toContainText('“Seed groceries”');
  await expectAccessibleInThemes(page, 'Transactions · delete confirmation', { compact: true });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator(SUMMARY)).toContainText('5 records');
});

test('Budget (seed month) and its drill-through have no WCAG A/AA violations', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/budget?seed=1');
  await waitForReadyState(page);
  await goToSeedMonth(page);
  const groceries = page.locator('tr').filter({ hasText: 'groceries' }).first();
  await expect(groceries).toContainText('$150.00');
  await expectAccessibleInThemes(page, 'Budget', { compact: true });
  await groceries.getByRole('button', { name: /View .* spent on groceries/ }).click();
  await expect(page.getByRole('region', { name: /Transactions behind groceries/ })).toContainText('Seed groceries');
  await expectAccessibleInThemes(page, 'Budget · drill-through');
});

test('Goals and its failed goal form have no WCAG A/AA violations', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/goals?seed=history');
  await waitForReadyState(page);
  await page.locator('#goals-month').fill('2026-08');
  await expect(page.getByRole('article', { name: 'Car fund' })).toBeVisible();
  await expectAccessibleInThemes(page, 'Goals', { compact: true });

  await page.getByRole('button', { name: 'New goal' }).click();
  const form = page.getByRole('form', { name: 'Goal form' });
  await form.getByLabel('Goal name').fill('Holiday');
  await form.getByLabel('Target amount').fill('abc');
  await form.getByRole('button', { name: 'Save goal' }).click();
  await expect(form.getByLabel('Target amount')).toHaveAttribute('aria-invalid', 'true');
  await expectAccessibleInThemes(page, 'Goals · goal form with a validation error');
});

test('Reports with an open drill-through has no WCAG A/AA violations', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
  await page.goto('/reports?month=2026-08&seed=reports');
  await waitForReadyState(page);
  await expect(page.getByTestId('report-total')).toHaveText('$731.11');
  await page.getByRole('button', { name: 'View transactions for Groceries' }).click();
  await expect(page.getByTestId('drill-total')).toHaveText('$274.00');
  await expectAccessibleInThemes(page, 'Reports · drill open', { compact: true });
});

test('Investments with holdings, a price panel and a delete confirmation has no WCAG A/AA violations', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
  await page.goto('/settings?seed=1');
  await waitForReadyState(page);
  await page.getByLabel('Account name').fill('Brokerage');
  await page.getByLabel('Type').selectOption('investment');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Account created.', { exact: true })).toBeVisible();

  await page.goto('/investments');
  await waitForReadyState(page);
  const add = page.getByRole('form', { name: 'Add a holding to Brokerage' });
  await add.getByLabel('Holding name').fill('Total market');
  await add.getByLabel('Quantity').fill('1.5');
  await add.getByRole('button', { name: 'Add holding' }).click();
  await page.getByRole('button', { name: 'Prices for Total market' }).click();
  const priceForm = page.getByRole('form', { name: 'Record a price for Total market' });
  await priceForm.getByLabel('Price date').fill('2026-09-02');
  await priceForm.getByLabel(/Price per unit/).fill('123.456789');
  await priceForm.getByRole('button', { name: 'Save price' }).click();
  // 1.5 × 123.456789 = 185.1851835 → $185.19
  await expect(page.getByTestId('investments-total')).toHaveText('$185.19');
  await expectAccessibleInThemes(page, 'Investments · holding with price panel', { compact: true });

  await page.getByRole('button', { name: 'Delete price for Total market on 2026-09-02' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete price?' })).toContainText('$123.456789');
  await expectAccessibleInThemes(page, 'Investments · delete price confirmation');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('investments-total')).toHaveText('$185.19');
});

test('Settings with an integrity result has no WCAG A/AA violations', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/settings?seed=1');
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
  await page.getByRole('button', { name: 'Run integrity check' }).click();
  await expect(page.getByText('No storage problems found.')).toBeVisible();
  await expectAccessibleInThemes(page, 'Settings', { compact: true });
});

test('the Import CSV dialog (column mapping) has no WCAG A/AA violations', { tag: '@a11y' }, async ({ page }) => {
  await gotoSeededTransactions(page);
  await page.getByRole('button', { name: 'Import CSV' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import transactions' });
  await dialog.getByLabel('CSV file').setInputFiles(path.resolve('src/test/fixtures/import/supported.csv'));
  await expect(dialog.getByRole('heading', { name: '2. Map columns and amount direction' })).toBeVisible();
  await expectAccessibleInThemes(page, 'Import CSV · map step', { compact: true });
});
