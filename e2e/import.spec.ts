import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { waitForReadyState } from './helpers';

const supported = path.resolve('src/test/fixtures/import/supported.csv');
const mixed = path.resolve('e2e/fixtures/import-mixed.csv');

async function mapAndReview(page: Page, file: string): Promise<void> {
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await page.getByLabel('CSV file').setInputFiles(file);
  await page.getByLabel('Date column').selectOption('Date');
  await page.getByLabel('Memo or payee column').selectOption('Memo');
  await page.getByLabel('Amount column').selectOption('Amount');
  await page.getByLabel('Status column').selectOption('Status');
  await page.getByLabel('External ID column').selectOption('External ID');
  await page.getByLabel('Positive values are money out; negative values are money in').check();
  await page.getByRole('button', { name: 'Validate rows' }).click();
}

async function chooseSelectWithKeyboard(page: Page, label: string, option: string): Promise<void> {
  const select = page.getByLabel(label);
  await select.focus();
  await expect(select).toBeFocused();
  const enabledOptionIndex = await select.locator('option').evaluateAll((options, wanted) => {
    const enabled = options.filter((candidate) => !(candidate as HTMLOptionElement).disabled);
    return enabled.findIndex((candidate) => (candidate as HTMLOptionElement).value === wanted);
  }, option);
  expect(enabledOptionIndex, `${label} should offer ${option}`).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Home');
  for (let index = 0; index < enabledOptionIndex; index += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(select).toHaveValue(option);
}

async function activateWithKeyboard(page: Page, control: ReturnType<Page['getByRole']>): Promise<void> {
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press('Enter');
}

test('Stage 6 import is compact and completes by keyboard in the production OPFS app', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/transactions');
  const fresh = await waitForReadyState(page);
  expect(fresh.backend).not.toBe('unavailable');

  await page.getByRole('link', { name: 'Set up an account' }).click();
  const setup = page.getByRole('form', { name: 'Add your first account' });
  await setup.getByLabel('Account name').fill('Keyboard Checking');
  await setup.getByRole('button', { name: 'Create account' }).click();

  await activateWithKeyboard(page, page.getByRole('button', { name: 'Import', exact: true }));
  await activateWithKeyboard(page, page.getByRole('button', { name: 'CSV', exact: true }));
  // Repository Stage 16: the wizard is a modal dialog; keyboard focus starts inside it.
  const panel = page.getByRole('dialog', { name: 'Import transactions from CSV' });
  await expect(panel).toHaveCount(1);
  await expect(panel.getByLabel('CSV file')).toBeFocused();
  await page.getByLabel('CSV file').setInputFiles(supported);

  await chooseSelectWithKeyboard(page, 'Date column', 'Date');
  await chooseSelectWithKeyboard(page, 'Memo or payee column', 'Memo');
  await chooseSelectWithKeyboard(page, 'Amount column', 'Amount');
  await chooseSelectWithKeyboard(page, 'Status column', 'Status');
  await chooseSelectWithKeyboard(page, 'External ID column', 'External ID');
  const orientation = page.getByLabel('Positive values are money out; negative values are money in');
  await orientation.focus();
  await expect(orientation).toBeFocused();
  await page.keyboard.press('Space');
  await expect(orientation).toBeChecked();

  await expect(page.getByRole('button', { name: 'Validate rows' })).toHaveCount(1);
  await activateWithKeyboard(page, page.getByRole('button', { name: 'Validate rows' }));
  await expect(page.getByText('Accepted 3')).toBeVisible();
  await expect(panel.getByRole('table')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Preview import' })).toHaveCount(1);
  await activateWithKeyboard(page, page.getByRole('button', { name: 'Preview import' }));
  await expect(page.getByText('3 transactions', { exact: true })).toBeVisible();
  await expect(panel.getByRole('table')).toHaveCount(1);

  const overflow = await panel.evaluate((element) => ({
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    panel: element.scrollWidth - element.clientWidth,
  }));
  expect(overflow.page).toBeLessThanOrEqual(1);
  expect(overflow.panel).toBeLessThanOrEqual(1);

  await expect(page.getByRole('button', { name: 'Import 3 transactions' })).toHaveCount(1);
  await activateWithKeyboard(page, page.getByRole('button', { name: 'Import 3 transactions' }));
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible();
  await expect(page.getByText('3 transactions imported')).toBeVisible();
  await page.reload();
  const persisted = await waitForReadyState(page);
  expect(persisted.transactionCount).toBe(3);
});

test('Stage 6 CSV import persists, dedupes, recovers result, and undoes only its batch in OPFS', async ({ page }) => {
  const errors: string[] = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/transactions');
  const fresh = await waitForReadyState(page); expect(fresh.backend).not.toBe('unavailable'); expect(fresh.transactionCount).toBe(0);
  await page.getByRole('link', { name: 'Set up an account' }).click();
  const setup = page.getByRole('form', { name: 'Add your first account' });
  await setup.getByLabel('Account name').fill('Everyday Checking');
  await setup.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Add transaction' }).click();
  const add = page.getByRole('form', { name: 'Add transaction' });
  await add.getByLabel('Date').fill('2026-01-01'); await add.getByLabel('Amount').fill('1.00');
  await add.getByLabel('Type', { exact: true }).selectOption('income'); await add.getByLabel('Memo').fill('Unrelated record');
  await add.getByRole('button', { name: 'Add transaction' }).click();

  await mapAndReview(page, supported);
  await expect(page.getByText('Accepted 3')).toBeVisible(); await expect(page.getByText('Invalid 0')).toBeVisible();
  await page.getByRole('button', { name: 'Preview import' }).click();
  await expect(page.getByText('3 transactions', { exact: true })).toBeVisible(); await expect(page.getByTestId('import-total')).toContainText('+$982.66');
  await page.getByRole('button', { name: 'Import 3 transactions' }).click();
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible();
  await expect(page.getByTestId('result-total')).toContainText('+$982.66');

  await page.reload(); const persisted = await waitForReadyState(page); expect(persisted.transactionCount).toBe(4);
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible();
  for (const memo of ['Coffee, beans', 'Salary "January"', '雪', 'Unrelated record']) await expect(page.getByText(memo)).toBeVisible();

  await mapAndReview(page, supported); await expect(page.getByText('Accepted 0')).toBeVisible(); await expect(page.getByText('Duplicate 3')).toBeVisible();
  await page.getByRole('button', { name: 'Preview import' }).click();
  await expect(page.getByRole('button', { name: 'Import 0 transactions' })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel import' }).click();
  await page.reload(); await waitForReadyState(page); await page.getByRole('button', { name: 'Undo import' }).click();
  await expect(page.getByText('Import undone')).toBeVisible(); await expect(page.getByText('Unrelated record')).toBeVisible();
  for (const memo of ['Coffee, beans', 'Salary "January"', '雪']) await expect(page.getByText(memo)).toHaveCount(0);
  await page.reload(); const undone = await waitForReadyState(page); expect(undone.transactionCount).toBe(1);

  await mapAndReview(page, mixed); await expect(page.getByText('Accepted 1')).toBeVisible(); await expect(page.getByText('Invalid 1')).toBeVisible();
  await expect(page.getByText(/Invalid mixed/)).toBeVisible(); await expect(page.getByText(/Invalid — excluded/)).toBeVisible();
  await page.getByRole('button', { name: 'Preview import' }).click(); await page.getByRole('button', { name: 'Import 1 transactions' }).click();
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible();
  await page.reload(); const mixedState = await waitForReadyState(page); expect(mixedState.transactionCount).toBe(2);
  await expect(page.getByText('Valid mixed')).toBeVisible(); await expect(page.getByText('Invalid mixed')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the import review step is two lines per transaction at 375px, with the commit button in reach', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/transactions');
  await waitForReadyState(page);
  await page.getByRole('link', { name: 'Set up an account' }).click();
  const setup = page.getByRole('form', { name: 'Add your first account' });
  await setup.getByLabel('Account name').fill('Phone');
  await setup.getByRole('button', { name: 'Create account' }).click();
  await mapAndReview(page, supported);
  await page.getByRole('button', { name: 'Preview import' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import transactions' });
  // Cancel and the steps sit under the heading; Cancel is an outlined button.
  const heading = await dialog.getByRole('heading', { name: 'Import transactions' }).boundingBox();
  const cancel = dialog.getByRole('button', { name: 'Cancel import' });
  expect((await cancel.boundingBox())!.y).toBeGreaterThan(heading!.y);
  expect(await cancel.evaluate((el) => getComputedStyle(el).borderTopWidth)).not.toBe('0px');
  // Line 1: memo and amount side by side. Line 2: date, status, record below.
  const row = dialog.locator('tr.csv-import__preview-row').first();
  const [memo, amount, date, source] = await Promise.all(['memo', 'amount', 'date', 'source'].map((k) => row.locator(`.csv-import__cell-${k}`).boundingBox()));
  expect(Math.abs(memo!.y - amount!.y)).toBeLessThan(4);
  expect(date!.y).toBeGreaterThan(memo!.y + memo!.height - 2);
  expect(Math.abs(date!.y - source!.y)).toBeLessThan(4);
  expect((await row.boundingBox())!.height).toBeLessThan(110);
  // The commit button is in view without scrolling to the end of the list.
  const commit = dialog.getByRole('button', { name: 'Import 3 transactions' });
  await expect(commit).toBeInViewport();
  expect((await commit.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  const overflow = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
