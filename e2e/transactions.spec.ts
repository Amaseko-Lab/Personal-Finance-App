import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { gotoSeededTransactions, openTransactionsAction, waitForAppState, waitForReadyState } from './helpers';

/**
 * The Transactions workflow, end to end against the PRODUCTION build:
 *
 *   app boot → production Store (SQLite-WASM + OPFS) → Transactions →
 *   create → display → edit → reload → persisted data
 *
 * The seeded dataset (`?seed=1`, see `src/app/store/state-reporter.ts`) is two
 * accounts and five rows: an income, an expense, a transfer pair and a pending
 * expense. Every seeded memo starts with "Seed " so failures are easy to read.
 */

const SUMMARY = '.txn-pagination__summary';

test('row Delete appears on hover and keyboard focus while retaining its accessible name', async ({ page }) => {
  await gotoSeededTransactions(page);
  const edit = page.getByRole('button', { name: 'Edit Seed groceries' });
  const row = page.locator('tr[data-ledger-row]').filter({ has: edit });
  const del = row.getByRole('button', { name: /^Delete Seed groceries/ });
  await page.mouse.move(0, 0);
  await expect(del).toHaveCSS('opacity', '0');
  await expect(del).toHaveCSS('pointer-events', 'none');
  await page.screenshot({ path: test.info().outputPath('ledger-desktop.png') });
  await row.hover();
  await expect(del).toHaveCSS('opacity', '1');
  await expect(del).toHaveCSS('pointer-events', 'auto');
  await page.mouse.move(0, 0);
  await expect(del).toHaveCSS('opacity', '0');
  await expect(del).toHaveCSS('pointer-events', 'none');
  await edit.focus();
  await expect(del).toHaveCSS('opacity', '1');
  await expect(del).toHaveCSS('pointer-events', 'auto');
  // Two Tab stops per row: the checkbox, then the payee. Delete is mouse-only.
  await expect(del).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('Tab');
  await expect(del).not.toBeFocused();
});

test('desktop rows have two Tab stops each and the Account column stays on one line', async ({ page }) => {
  await gotoSeededTransactions(page);
  const rows = page.locator('tr[data-ledger-row]');
  await expect(rows).toHaveCount(5);
  const stops = await rows.first().evaluate((tr) =>
    [...tr.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter((el) => el.tabIndex >= 0).length);
  expect(stops).toBe(2);
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const wraps = await page.locator('.txn-cell--account').evaluateAll((cells) =>
      cells.some((cell) => cell.scrollHeight > cell.clientHeight + 1));
    expect(wraps, `account wraps at ${width}`).toBe(false);
  }
});

test('phone: a tap anywhere on a row opens its details, then Edit (or toggles it in Select mode); desktop is unchanged', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoSeededTransactions(page);
  const row = page.locator('tr[data-ledger-row]', { has: page.getByRole('button', { name: 'Edit Seed groceries' }) });
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  // Tap the amount's pixel, not the payee: the stretched link sits on top, so a locator click would be "intercepted".
  const tapAmount = async () => {
    // The amount sits on its own line under the details, so bring the whole row clear of the tab bar first.
    await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const box = (await row.locator('.txn-cell--amount').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  const editForm = page.getByRole('form', { name: 'Edit transaction' });
  const details = page.getByRole('dialog', { name: 'Transaction details' });
  await tapAmount();
  await expect(details).toBeVisible();
  await expect(editForm).toHaveCount(0);
  // Edit opens the board's edit screen in place, in the same sheet; Back returns to the details.
  await details.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(details).toHaveCount(0);
  await expect(editForm).toBeVisible();
  await editForm.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(editForm).toHaveCount(0);
  await details.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(details).toHaveCount(0);

  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await tapAmount();
  await expect(row.getByRole('checkbox')).toBeChecked();
  await expect(editForm).toHaveCount(0);
  await tapAmount();
  await expect(row.getByRole('checkbox')).not.toBeChecked();
  // The payee button keeps its name and its action: from the keyboard it still opens the row in Select mode.
  await row.getByRole('button', { name: 'Edit Seed groceries' }).focus();
  await page.keyboard.press('Enter');
  await expect(details).toBeVisible();
  await details.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(editForm).toBeVisible();
  await expect(row.getByRole('checkbox')).not.toBeChecked();
});

test('desktop: clicking a row outside the payee does not open it; the checkbox still works', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoSeededTransactions(page);
  const row = page.locator('tr[data-ledger-row]', { has: page.getByRole('button', { name: 'Edit Seed groceries' }) });
  await row.locator('.txn-cell--amount').click();
  await expect(page.getByRole('form', { name: 'Edit transaction' })).toHaveCount(0);
  await row.getByRole('checkbox').check();
  await expect(row.getByRole('checkbox')).toBeChecked();
});

test('phone rows are two lines, with checkboxes and the bulk bar only in Select mode', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoSeededTransactions(page);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Delete Seed/ })).toHaveCount(0);
  const heights = await page.locator('tr[data-ledger-row]').evaluateAll((trs) => trs.map((tr) => tr.getBoundingClientRect().height));
  for (const h of heights) expect(h).toBeLessThan(100);

  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('checkbox', { name: /^Select Seed groceries/ }).check();
  await expect(page.getByRole('region', { name: 'Bulk actions' })).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Bulk actions' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Select all on this page' }).check();
  await expect(page.getByRole('region', { name: 'Bulk actions' })).toContainText('selected');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Bulk actions' })).toHaveCount(0);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});

{
  test('Filter and sort, More actions and Import support keyboard, focus, contrast and 375px layout', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoSeededTransactions(page);
    // The header is one line: the title, then Search, Export, and Filter and sort as icons (board: Activity).
    const header = page.locator('.meridian-page-header');
    const filterSort = page.getByRole('main').getByRole('button', { name: 'Filter and sort', exact: true });
    await expect(page.getByRole('main').getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: 'Add transaction', exact: true })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: 'More', exact: true })).toHaveCount(0);
    expect((await header.boundingBox())!.height).toBeLessThan(90);
    expect((await filterSort.innerText()).trim()).toBe('');
    // Search waits behind its icon; the field says "Search all months".
    await expect(page.getByLabel('Search', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Search transactions' }).click();
    await expect(page.getByLabel('Search', { exact: true })).toHaveAttribute('placeholder', 'Search all months');
    await page.getByRole('button', { name: 'Search transactions' }).click();
    // Phone tap targets: the header icons.
    for (const button of [filterSort, page.getByRole('button', { name: 'Search transactions' }), page.getByRole('button', { name: 'Export transactions' })]) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    // The sheet traps focus, passes axe and fits the screen; Escape returns focus to Filter and sort.
    await filterSort.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Filter and sort', exact: true });
    await expect(sheet).toBeVisible();
    for (let index = 0; index < 5; index += 1) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.closest('dialog[open]') !== null)).toBe(true);
    }
    let results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    expect(await sheet.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: test.info().outputPath('filter-and-sort.png') });
    await page.keyboard.press('Escape');
    await expect(filterSort).toBeFocused();
    // Import and Scan receipt open from More actions; focus returns to Filter and sort each time.
    for (const [item, dialogName] of [['Import', 'Import transactions'], ['Scan receipt', 'Scan a receipt']] as const) {
      await openTransactionsAction(page, item, true);
      const dialog = page.getByRole('dialog', { name: dialogName, exact: true });
      await expect(dialog).toBeVisible();
      results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
      expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: test.info().outputPath(`${item}.png`) });
      await page.keyboard.press('Escape');
      await expect(filterSort).toBeFocused();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await openTransactionsAction(page, 'Import');
    const chooser = page.getByRole('dialog', { name: 'Import transactions', exact: true });
    await expect(chooser).not.toContainText('A spreadsheet export from your bank or another app.');
    await expect(chooser).toContainText('read on this device and is not uploaded');
    await page.getByRole('button', { name: 'CSV', exact: true }).click();
    await page.getByLabel('CSV file').setInputFiles('src/test/fixtures/import/supported.csv');
    await expect(page.getByLabel('Destination account')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("csv-mapping.png") });
    await page.keyboard.press('Escape');
  });
}

test('desktop header: Add transaction is the only primary button; Import, Scan receipt and More are bordered', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoSeededTransactions(page);
  const main = page.getByRole('main');
  const classOf = (name: string) => main.getByRole('button', { name, exact: true }).first().getAttribute('class');
  expect(await classOf('Add transaction')).toContain('meridian-btn--primary');
  for (const name of ['Import', 'Scan receipt', 'More']) {
    const button = main.getByRole('button', { name, exact: true });
    expect(await button.getAttribute('class')).not.toContain('meridian-btn--primary');
    expect(await button.evaluate((el) => getComputedStyle(el).borderTopWidth)).not.toBe('0px');
  }
});

test('touch-only devices hide Shortcuts and show no row Delete or checkbox outside Select mode', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await gotoSeededTransactions(page);
    expect(await page.evaluate(() => matchMedia('(hover: none) and (pointer: coarse) and (any-hover: none)').matches)).toBe(true);
    await page.getByRole('main').focus();
    await expect(page.getByRole('button', { name: /^Delete Seed groceries/ })).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    // Export sits in the header on a phone (the redesign board); the rest is under More actions in Filter and sort.
    await expect(page.getByRole('main').getByRole('button', { name: 'Export transactions', exact: true })).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Filter and sort', exact: true }).tap();
    await page.getByRole('dialog', { name: 'Filter and sort' }).getByRole('button', { name: 'More actions', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Shortcuts' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Close', exact: true }).tap();
    await page.getByRole('button', { name: 'Select', exact: true }).tap();
    await page.getByRole('checkbox', { name: /^Select Seed groceries/ }).tap();
    await expect(page.getByRole('region', { name: 'Bulk actions' })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('exports the current filtered ledger view as a CSV download', async ({ page }) => {
  await gotoSeededTransactions(page);

  await page.getByLabel('Search').fill('Seed groceries');
  await expect(page.locator(SUMMARY)).toContainText('1 record');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^meridian-ledger-\d{4}-\d{2}-\d{2}\.csv$/);

  const path = await download.path();
  expect(path).not.toBeNull();
  const csv = await readFile(path!, 'utf8');
  const rows = csv.trimEnd().split('\n');
  expect(rows).toHaveLength(2);
  expect(rows[0]).toBe('Date,Account ID,Account,Amount,Currency,Status,Kind,Transaction ID,Row Type,Split Index,Split Count,Category ID,Category,Transfer ID,Counterparty Account ID,Counterparty Account,Memo,Text Safety Escape Applied');
  expect(rows[1]).toContain('Seed groceries');
  expect(rows[1]).toContain('-150.00');
  await expect(page.getByRole('status')).toContainText('1 matching record exported');
});

/** Collect console errors so a worker/WASM/OPFS failure is visible in the report. */
function collectConsoleErrors(page: Page): () => string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return () => errors;
}

test('create → display → edit → reload keeps the record in OPFS', async ({ page }) => {
  const consoleErrors = collectConsoleErrors(page);

  await gotoSeededTransactions(page);
  const seeded = await waitForReadyState(page);
  expect(seeded.backend).not.toBe('unavailable');
  expect(seeded.accountCount).toBe(2);
  expect(seeded.transactionCount).toBe(5);

  // Create through the real form.
  await page.getByRole('button', { name: 'Add transaction' }).click();
  const form = page.getByRole('form', { name: 'Add transaction' });
  await form.getByLabel('Account').selectOption('acc-checking');
  await form.getByLabel('Date').fill('2026-08-06');
  await form.getByLabel('Amount').fill('42.50');
  await form.getByLabel('Type', { exact: true }).selectOption('expense');
  await form.getByLabel('Memo').fill('E2E coffee');
  await form.getByRole('button', { name: 'Add transaction' }).click();

  await expect(page.getByText('E2E coffee')).toBeVisible();
  await expect(page.locator(SUMMARY)).toContainText('6 records');

  // Reload: a fresh JS context and worker re-open the same OPFS file, so the
  // count below comes from the database, not from React state.
  await page.goto('/transactions');
  const afterCreate = await waitForReadyState(page);
  expect(afterCreate.transactionCount).toBe(6);
  await expect(page.getByText('E2E coffee')).toBeVisible();

  // Edit it.
  await page.getByRole('button', { name: 'Edit E2E coffee' }).click();
  const editForm = page.getByRole('form', { name: 'Edit transaction' });
  await editForm.getByLabel('Amount').fill('99.99');
  await editForm.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('99.99')).toBeVisible();
  await expect(page.locator(SUMMARY)).toContainText('6 records');

  // The edit — not just the original row — survives another reload.
  await page.goto('/transactions');
  const afterEdit = await waitForReadyState(page);
  expect(afterEdit.transactionCount).toBe(6);
  await expect(page.getByText('99.99')).toBeVisible();
  await expect(page.getByText('E2E coffee')).toBeVisible();

  expect(consoleErrors()).toEqual([]);
});

test('deleting a transaction removes it from disk', async ({ page }) => {
  await gotoSeededTransactions(page);

  const row = page.getByRole('row', { name: /Seed groceries/ });
  // One row deletes at once (UX_RULES §4); the toast offers Undo instead of a confirmation.
  await row.hover();
  await row.getByRole('button', { name: 'Delete Seed groceries Aug 2, 2026' }).click();
  await expect(page.getByTestId('toast-message')).toHaveText('Deleted “Seed groceries” (Aug 2, 2026).');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  await expect(page.locator(SUMMARY)).toContainText('4 records');
  await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toHaveCount(0);

  await page.goto('/transactions');
  const after = await waitForReadyState(page);
  expect(after.transactionCount).toBe(4);
  await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toHaveCount(0);
});

test('transfers stay a linked pair through edit and delete', async ({ page }) => {
  await gotoSeededTransactions(page);

  // Both legs read the true route, source first: the outgoing leg and the incoming leg say the same thing.
  await expect(page.getByText('Checking → Savings')).toHaveCount(2);
  await expect(page.getByText('Savings → Checking')).toHaveCount(0);

  // Open the *incoming* leg (Savings ← Checking). From/To must still read in the
  // direction the money moves, and the row cannot become an ordinary one.
  const incomingRow = page.locator('tr[data-ledger-row]', { hasText: 'Checking → Savings' }).filter({ hasText: '+$' });
  await incomingRow.getByRole('button', { name: 'Edit Seed transfer' }).click();
  const form = page.getByRole('form', { name: 'Edit transfer' });
  await expect(form.getByLabel('From account')).toHaveValue('acc-checking');
  await expect(form.getByLabel('To account')).toHaveValue('acc-savings');
  await expect(form.getByRole('button', { name: 'Transfer' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(form.getByRole('button', { name: 'Single' })).toBeDisabled();

  // One amount, two legs: both must move together and stay exact opposites.
  await form.getByLabel('Amount').fill('1234.56');
  await form.getByRole('button', { name: 'Save changes' }).click();

  // Exactly two cells carry the new amount …
  const amountCells = page.locator('.txn-cell--amount').filter({ hasText: '$1,234.56' });
  await expect(amountCells).toHaveCount(2);
  // … and they carry opposite signs, so the pair still nets to zero.
  const texts = await amountCells.allInnerTexts();
  expect(texts.filter((t) => t.includes('−'))).toHaveLength(1);
  expect(texts.filter((t) => !t.includes('−'))).toHaveLength(1);

  // Still a pair after a reload.
  await page.goto('/transactions');
  await waitForReadyState(page);
  await expect(page.getByText('Checking → Savings')).toHaveCount(2);

  // Deleting either leg removes both.
  const transferRow = page.getByRole('row', { name: /Seed transfer/ }).first();
  await transferRow.hover();
  await transferRow.getByRole('button', { name: /^Delete Seed transfer/ }).click();
  await expect(page.getByTestId('toast-message')).toHaveText('Deleted transfer “Seed transfer” (Aug 3, 2026), both sides.');
  await expect(page.locator(SUMMARY)).toContainText('3 records');

  await page.goto('/transactions');
  const after = await waitForReadyState(page);
  expect(after.transactionCount).toBe(3);
  await expect(page.getByText('Checking → Savings')).toHaveCount(0);
});

test('search and filters refine the ledger', async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // Search matches the memo.
  await page.getByLabel('Search').fill('Seed groceries');
  await expect(page.locator(SUMMARY)).toContainText('1 record');
  await expect(page.getByText('Seed groceries')).toBeVisible();

  // Search also covers the category, so the pending row matches 'groceries' too.
  await page.getByLabel('Search').fill('groceries');
  await expect(page.locator(SUMMARY)).toContainText('2 records');

  // No match is a *filtered* empty state — never the "no data yet" state.
  await page.getByLabel('Search').fill('zzzz-no-match');
  await expect(page.getByText('No transactions match these filters')).toBeVisible();
  await expect(page.getByText('No transactions yet')).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // The other filters live behind the Filters disclosure.
  const filters = page.getByRole('button', { name: /^Filters/ });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await filters.click();
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  const kinds = page.getByRole('group', { name: 'Transaction kind' });

  // Movement: transfers are two of the five rows.
  await page.getByLabel('Movement', { exact: true }).selectOption('exclude');
  await expect(page.locator(SUMMARY)).toContainText('3 records');
  await page.getByLabel('Movement', { exact: true }).selectOption('only');
  await expect(page.locator(SUMMARY)).toContainText('2 records');
  await page.getByLabel('Movement', { exact: true }).selectOption('all');

  // Status.
  await page.getByLabel('Status', { exact: true }).selectOption('pending');
  await expect(page.locator(SUMMARY)).toContainText('1 record');
  await page.getByLabel('Status', { exact: true }).selectOption('');

  // Kind toggles.
  await kinds.getByRole('button', { name: 'Expense', pressed: false }).click();
  await expect(page.locator(SUMMARY)).toContainText('2 records');
  await kinds.getByRole('button', { name: 'Transfer', pressed: false }).click();
  await expect(page.locator(SUMMARY)).toContainText('4 records');
  // Each active filter is a removable chip, and the button counts them.
  await expect(page.getByRole('button', { name: 'Filters (2)' })).toBeVisible();
  const chips = page.getByRole('group', { name: 'Active filters' });
  await expect(chips.getByRole('button', { name: 'Remove filter Type: Expense' })).toBeVisible();

  // Date range.
  await kinds.getByRole('button', { name: 'Expense', pressed: true }).click();
  await kinds.getByRole('button', { name: 'Transfer', pressed: true }).click();
  await page.getByLabel('From', { exact: true }).fill('2026-08-04');
  await expect(page.locator(SUMMARY)).toContainText('1 record');
  await chips.getByRole('button', { name: 'Remove filter From: 2026-08-04' }).click();
  await expect(page.locator(SUMMARY)).toContainText('5 records');
  await expect(filters).toBeFocused();
});

test('first run asks for an account, and the account persists', async ({ page }) => {
  // No ?seed=1: a fresh browser context starts with an empty OPFS database.
  await page.goto('/transactions');
  const empty = await waitForReadyState(page);
  expect(empty.accountCount).toBe(0);
  expect(empty.transactionCount).toBe(0);

  await page.getByRole('link', { name: 'Set up an account' }).click();
  await expect(page.getByText('Add your first account')).toBeVisible();
  const form = page.getByRole('form', { name: 'Add your first account' });
  await form.getByLabel('Account name').fill('Everyday Checking');
  await form.getByLabel('Type').selectOption('checking');
  await form.getByRole('button', { name: 'Create account' }).click();

  // The real ledger mounts, in its empty state — the honest "no rows" state.
  await expect(page.getByText('No transactions yet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add your first transaction' })).toBeVisible();

  // Reload: the account persisted, and re-initialization did not add another.
  await page.goto('/transactions');
  const after = await waitForReadyState(page);
  expect(after.accountCount).toBe(1);
  await expect(page.getByText('Add your first account')).toHaveCount(0);
  await expect(page.getByText('No transactions yet')).toBeVisible();
});

test('repeated Store initialization does not duplicate records', async ({ page }) => {
  await gotoSeededTransactions(page);
  const first = await waitForReadyState(page);

  for (let i = 0; i < 3; i += 1) {
    await page.goto('/transactions');
    const state = await waitForReadyState(page);
    expect(state.transactionCount).toBe(first.transactionCount);
    expect(state.accountCount).toBe(first.accountCount);
  }

  await expect(page.locator(SUMMARY)).toContainText('5 records');
});

test('a failed Store initialization is surfaced, never blank', async ({ page }) => {
  const consoleErrors = collectConsoleErrors(page);
  await page.goto('/transactions?forceBootFailure=1');

  const state = await waitForAppState(page);
  expect(state.ok).toBe(false);

  // The shell still renders, and the failure is explained with a way out.
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByText('Your local database could not be opened')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByText('No transactions yet')).toHaveCount(0);

  expect(consoleErrors()).toEqual([]);
});

test('the ledger is one DOM at every viewport', async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // One node per row — a second, hidden copy (a table for wide screens and a
  // card list for narrow ones) would double every control in the a11y tree.
  await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toHaveCount(1);
  await expect(page.locator('.txn-ledger tbody tr')).toHaveCount(5);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toHaveCount(1);
  // Phone Activity groups the same rows under day headings; the heading rows are not ledger rows.
  await expect(page.locator('.txn-ledger tbody tr[data-ledger-row]')).toHaveCount(5);
  const days = page.locator('.txn-ledger tbody tr.txn-day');
  await expect(days.first()).toBeVisible();
  await expect(page.locator('.txn-ledger tbody tr')).toHaveCount(5 + (await days.count()));
  await expect(page.locator('.txn-ledger tbody tr.txn-day h2')).toHaveCount(await days.count());

  // Reflowed, not overflowing, and the table semantics survive.
  await expect(page.getByRole('table')).toBeAttached();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
});
