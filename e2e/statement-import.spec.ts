import { test, expect } from '@playwright/test';
import path from 'node:path';
import { waitForReadyState } from './helpers';

const ofx = path.resolve('src/test/fixtures/import/statement.ofx');

test('roadmap Stage 13: an OFX statement imports into a new account, reconciles, dedupes on re-import and undoes from history', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/transactions');
  const fresh = await waitForReadyState(page);
  expect(fresh.backend).not.toBe('unavailable');
  await page.getByRole('link', { name: 'Set up an account' }).click();
  const setup = page.getByRole('form', { name: 'Add your first account' });
  await setup.getByLabel('Account name').fill('Everyday');
  await setup.getByRole('button', { name: 'Create account' }).click();

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' }).click();
  await page.getByLabel('Statement file (OFX, QFX or QIF)').setInputFiles(ofx);
  await expect(page.getByTestId('statement-facts')).toContainText('••••4321');
  await page.getByLabel('Destination account').selectOption('__new__');
  await page.getByRole('button', { name: 'Validate statement' }).click();
  await expect(page.getByText('Accepted 4')).toBeVisible();
  await page.getByRole('button', { name: 'Preview statement import' }).click();
  await expect(page.getByTestId('statement-import-total')).toContainText('+$2,074.88');
  await page.getByRole('button', { name: 'Import 4 statement transactions' }).click();
  await expect(page.getByRole('heading', { name: 'Statement imported' })).toBeVisible();
  await expect(page.getByTestId('statement-reconciliation')).toContainText('Reconciled');

  await page.reload();
  const persisted = await waitForReadyState(page);
  expect(persisted.transactionCount).toBe(4);
  expect(persisted.accountCount).toBe(2);
  await expect(page.getByText('ACME PAYROLL — Salary August')).toBeVisible();

  // Re-importing the same file into the same account finds every row.
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' }).click();
  await page.getByLabel('Statement file (OFX, QFX or QIF)').setInputFiles(ofx);
  await page.getByLabel('Destination account').selectOption({ label: 'Example Bank checking ••••4321' });
  await page.getByRole('button', { name: 'Validate statement' }).click();
  await expect(page.getByText('Accepted 0')).toBeVisible();
  await expect(page.getByText('Duplicate 5')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel statement import' }).click();

  await page.goto('/settings/data');
  await waitForReadyState(page);
  const history = page.getByRole('region', { name: 'Import history' });
  await expect(history.getByText('statement.ofx')).toBeVisible();
  await history.getByRole('button', { name: 'Undo import of statement.ofx' }).click();
  await history.getByRole('button', { name: 'Remove 4 transactions' }).click();
  await expect(history.getByText(/Removed the 4 transactions/)).toBeVisible();
  await page.reload();
  const undone = await waitForReadyState(page);
  expect(undone.transactionCount).toBe(0);
  expect(errors).toEqual([]);
});

test('the statement import panel stays within a compact viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/transactions');
  await waitForReadyState(page);
  await page.getByRole('link', { name: 'Set up an account' }).click();
  const setup = page.getByRole('form', { name: 'Add your first account' });
  await setup.getByLabel('Account name').fill('Compact');
  await setup.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' }).click();
  await page.getByLabel('Statement file (OFX, QFX or QIF)').setInputFiles(ofx);
  await page.getByRole('button', { name: 'Validate statement' }).click();
  await expect(page.getByText('Accepted 4')).toBeVisible();
  const panel = page.getByRole('dialog', { name: 'Import a bank statement' });
  const overflow = await panel.evaluate((element) => ({
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    panel: element.scrollWidth - element.clientWidth,
  }));
  expect(overflow.page).toBeLessThanOrEqual(1);
  expect(overflow.panel).toBeLessThanOrEqual(1);
});
