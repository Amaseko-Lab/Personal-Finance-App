import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { gotoSeededTransactions, waitForReadyState } from './helpers';

/**
 * The ledger's keyboard, bulk and URL features against the production build:
 * j/k/x selection, bulk categorize, bulk delete → Undo (checked against the
 * reloaded OPFS database, not React state), Back restoring filters from the
 * URL, and axe on the shortcut sheet and the bulk bar.
 *
 * Seeded rows (`?seed=1`), newest first: Seed pending, Seed transfer (in),
 * Seed transfer (out), Seed groceries, Seed salary.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const SUMMARY = '.txn-pagination__summary';

async function seriousViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(' ')}`));
}

/** The Category column text of the row whose payee is `memo`. */
function categoryOf(page: Page, memo: string) {
  return page.getByRole('row', { name: new RegExp(memo) }).first().locator('.txn-cell--category');
}

test('j/k/x select rows by keyboard and bulk categorize writes every eligible row', async ({ page }) => {
  await page.goto('/settings?seed=1');
  await waitForReadyState(page);
  await page.goto('/settings/categories');
  await waitForReadyState(page);
  await page.getByLabel('Category name').fill('Food');
  await page.getByRole('button', { name: 'Create category' }).click();
  await expect(page.getByText('Category created.')).toBeVisible();

  await page.goto('/transactions');
  await waitForReadyState(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // From outside the table, j lands on the first row.
  await page.locator('#main-content').focus();
  await page.keyboard.press('j');
  await expect(page.getByRole('button', { name: 'Edit Seed pending' })).toBeFocused();
  await page.keyboard.press('x');
  await page.keyboard.press('j');
  await page.keyboard.press('x'); // the incoming transfer leg selects the whole transfer
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toBeFocused();
  await page.keyboard.press('x');
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  // Clamped at the first row.
  await expect(page.getByRole('button', { name: 'Edit Seed pending' })).toBeFocused();

  const bar = page.getByRole('region', { name: 'Bulk actions' });
  await expect(bar).toContainText('3 selected');
  // Both transfer legs read as selected.
  await expect(page.getByRole('checkbox', { name: /^Select Seed transfer/ })).toHaveCount(2);
  for (const box of await page.getByRole('checkbox', { name: /^Select Seed transfer/ }).all()) {
    await expect(box).toBeChecked();
  }

  await bar.getByLabel('Set category').selectOption({ label: 'Food' });
  await bar.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('toast-message')).toHaveText('Categorized 2; skipped 1 transfer.');
  await expect(categoryOf(page, 'Seed pending')).toHaveText('Food');
  await expect(categoryOf(page, 'Seed groceries')).toHaveText('Food');
  await expect(categoryOf(page, 'Seed transfer')).toHaveText('Transfer');

  // Persisted: a fresh document re-reads OPFS.
  await page.goto('/transactions');
  await waitForReadyState(page);
  await expect(categoryOf(page, 'Seed pending')).toHaveText('Food');
  await expect(categoryOf(page, 'Seed groceries')).toHaveText('Food');
  await expect(categoryOf(page, 'Seed salary')).toHaveText('salary');
});

test('bulk delete → Undo puts every row back, and the reloaded database agrees', async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');
  const before = await page.locator('.txn-ledger tbody tr').allInnerTexts();

  await page.getByRole('checkbox', { name: 'Select all on this page' }).check();
  const bar = page.getByRole('region', { name: 'Bulk actions' });
  // Three transactions and one transfer; mixed signs net to the exact sum.
  await expect(bar).toContainText('4 selected');
  await expect(bar).toContainText('net +$4,780.00');
  await bar.getByRole('button', { name: 'Delete 4' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete 5 records?' });
  await expect(dialog).toContainText('3 transactions and 1 transfer (both sides of each)');
  await dialog.getByRole('button', { name: 'Delete 5 records' }).click();

  await expect(page.getByText('No transactions yet')).toBeVisible();
  await expect(page.getByTestId('toast-message')).toHaveText('Deleted 5 records.');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator(SUMMARY)).toContainText('5 records');
  await expect(page.getByTestId('toast-message')).toHaveText('Restored 5 records.');
  await expect(page.getByRole('button', { name: 'Edit Seed pending' })).toBeFocused();

  await page.goto('/transactions');
  expect((await waitForReadyState(page)).transactionCount).toBe(5);
  await expect(page.locator(SUMMARY)).toContainText('5 records');
  expect(await page.locator('.txn-ledger tbody tr').allInnerTexts()).toEqual(before);
});

test('filters, page and search live in the URL: Back restores the previous view', async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByLabel('Status', { exact: true }).selectOption('pending');
  await expect(page).toHaveURL(/[?&]status=pending/);
  await expect(page.locator(SUMMARY)).toContainText('1 record');
  await page.getByLabel('Account', { exact: true }).selectOption('acc-savings');
  await expect(page).toHaveURL(/accountId=acc-savings/);
  await expect(page.getByText('No transactions match these filters')).toBeVisible();
  // Unrelated params are left alone.
  await expect(page).toHaveURL(/seed=1/);

  await page.goBack();
  await expect(page).not.toHaveURL(/accountId=/);
  await expect(page.locator(SUMMARY)).toContainText('1 record');
  await expect(page.getByRole('button', { name: 'Remove filter Status: Pending' })).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/status=/);
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // Typing replaces one history entry rather than adding one per keystroke.
  await page.getByLabel('Search').pressSequentially('Seed sal');
  await expect(page).toHaveURL(/search=Seed\+sal/);
  await expect(page.locator(SUMMARY)).toContainText('1 record');
  await page.getByLabel('Rows per page').selectOption('50');
  await expect(page).toHaveURL(/size=50/);
  // One step back is the whole typed search, not its last keystroke but one.
  await page.goBack();
  await expect(page).not.toHaveURL(/size=/);
  await expect(page).toHaveURL(/search=Seed\+sal(&|$)/);
  await expect(page.getByLabel('Search')).toHaveValue('Seed sal');
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page).not.toHaveURL(/search=/);
  await expect(page.getByLabel('Search')).toHaveValue('');
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // A shared URL opens the same view in a fresh document.
  await page.goto('/transactions?status=pending&size=100');
  await waitForReadyState(page);
  await expect(page.locator(SUMMARY)).toContainText('1 record');
  await expect(page.getByLabel('Rows per page')).toHaveValue('100');
});

test('the shortcut sheet and the bulk bar have no serious accessibility violations', async ({ page }) => {
  await gotoSeededTransactions(page);
  await page.getByRole('button', { name: 'Edit Seed groceries' }).focus();
  await page.keyboard.press('?');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  expect(await seriousViolations(page), 'shortcut sheet').toEqual([]);

  // The off switch: single keys stop, and the choice survives a reload.
  await sheet.getByRole('checkbox', { name: 'Single-key shortcuts' }).uncheck();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toBeFocused();
  await page.keyboard.press('x');
  await expect(page.getByRole('region', { name: 'Bulk actions' })).toHaveCount(0);
  await page.goto('/transactions');
  await waitForReadyState(page);
  await page.keyboard.press('n');
  await expect(page.getByRole('form', { name: 'Add transaction' })).toHaveCount(0);

  await page.getByRole('checkbox', { name: /^Select Seed groceries/ }).check();
  await page.getByRole('checkbox', { name: /^Select Seed salary/ }).check();
  await expect(page.getByRole('region', { name: 'Bulk actions' })).toBeVisible();
  expect(await seriousViolations(page), 'bulk bar').toEqual([]);
});
