import { test, expect } from '@playwright/test';
import { gotoSeededTransactions, waitForReadyState } from './helpers';

test('Stage 7 production journey manages accounts and applies an inspectable rule', async ({ page }) => {
  await gotoSeededTransactions(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  const sections = page.getByRole('navigation', { name: 'Settings sections' });
  await sections.getByRole('link', { name: /^Categories/ }).click();

  await page.getByLabel('Category name').fill('Groceries');
  await page.getByRole('button', { name: 'Create category' }).click();
  await expect(page.getByText('Category created.')).toBeVisible();

  await page.getByRole('link', { name: 'Back to Settings' }).click();
  await sections.getByRole('link', { name: /^Rules/ }).click();
  await page.getByLabel('Payee pattern').fill('Seed groceries');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Groceries' });
  await page.getByRole('button', { name: 'Create rule' }).click();
  await expect(page.getByRole('table', { name: 'Inspect affected transactions before applying' })).toContainText('Seed groceries');
  await expect(page.getByRole('table', { name: 'Inspect affected transactions before applying' })).toContainText('Groceries');
  await page.getByRole('button', { name: 'Apply inspected changes' }).click();
  await expect(page.getByText('Rules applied.')).toBeVisible();
  await expect(page.getByText('0 transactions would change if the current rules are applied.')).toBeVisible();

  await page.getByRole('link', { name: 'Back to Settings' }).click();
  await sections.getByRole('link', { name: /^Accounts/ }).click();
  const accountRow = page.getByRole('row').filter({ hasText: 'Checking' }).first();
  await accountRow.getByRole('button', { name: /^Edit .*Checking/ }).click();
  await page.getByLabel('Account name').fill('Seed Checking Renamed');
  await page.getByRole('button', { name: 'Save account' }).click();
  await expect(page.getByText('Seed Checking Renamed')).toBeVisible();
  const renamedRow = page.getByRole('row').filter({ hasText: 'Seed Checking Renamed' }).first();
  await renamedRow.getByRole('button', { name: 'Archive Seed Checking Renamed', exact: true }).click();
  await expect(renamedRow).toContainText('Archived');
  await renamedRow.getByRole('button', { name: 'Restore Seed Checking Renamed', exact: true }).click();
  await expect(page.getByText('Account restored.')).toBeVisible();

  await page.goto('/transactions?seed=1');
  await waitForReadyState(page);
  await expect(page.locator('.txn-cell--category').filter({ hasText: /^groceries$/ }).first()).toBeVisible();
});
