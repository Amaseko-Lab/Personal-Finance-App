import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { gotoSeededTransactions, pickMonth, waitForReadyState } from './helpers';

/**
 * Repository Stage 16 — keyboard-only journeys, focus management, the
 * navigation `aria-current` contract and the destructive-confirmation
 * contract, against the production build.
 *
 * No pointer is used for the journeys under test: controls are reached with
 * Tab (or focused directly) and activated with Enter/Escape. Financial
 * outcomes are read back from the reloaded OPFS Store, not from React state.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const SUMMARY = '.txn-pagination__summary';

/** Keyboard-activate a control: focus it, prove it has focus, press Enter. */
async function activateWithKeyboard(control: Locator): Promise<void> {
  await control.focus();
  await expect(control).toBeFocused();
  await control.page().keyboard.press('Enter');
}

/** Displayed navigation links that carry aria-current, as "nav label:link=value". */
async function currentNavigation(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('nav a')]
      .filter((a) => a.getClientRects().length > 0 && a.getAttribute('aria-current') !== null)
      .map((a) => `${a.closest('nav')?.getAttribute('aria-label') ?? ''}:${a.textContent ?? ''}=${a.getAttribute('aria-current')}`),
  );
}

/**
 * Tab through a page and fail when a focused control is (partly) painted over
 * by fixed chrome (WCAG 2.4.11). Stacking-aware: samples the control's centre
 * and inner corners with elementFromPoint after the engine's focus scroll and
 * the shell's correction frame.
 */
async function expectFocusNeverUnder(page: Page, chrome: string, paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 45_000 });
    const obscured: string[] = [];
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const hidden = await page.evaluate((selector) => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || active === document.body) return null;
        if (active.closest(selector) !== null) return null;
        const rect = active.getBoundingClientRect();
        // Keep the corner samples inside a rounded control: a point 2px in from
        // the corner of a 10-14px radius is outside the shape, so it would hit
        // whatever the control is overlaying.
        const radius = Number.parseFloat(getComputedStyle(active).borderTopLeftRadius) || 0;
        const inset = 2 + Math.round(radius * 0.3);
        const points: [number, number][] = [
          [rect.left + rect.width / 2, rect.top + rect.height / 2],
          [rect.left + inset, rect.top + inset],
          [rect.right - inset, rect.top + inset],
          [rect.left + inset, rect.bottom - inset],
          [rect.right - inset, rect.bottom - inset],
        ];
        const covered = points.some(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit !== null && hit.closest(selector) !== null;
        });
        if (!covered) return null;
        const label = active.getAttribute('aria-label') ?? active.id ?? '';
        return `${active.tagName.toLowerCase()} ${label || (active.textContent ?? '').trim().slice(0, 30)} @${Math.round(rect.top)}-${Math.round(rect.bottom)}`;
      }, chrome);
      if (hidden !== null) obscured.push(hidden);
    }
    expect(obscured, `focus obscured on ${path}`).toEqual([]);
  }
}

/**
 * Whether focus is inside the open modal dialog — or has left the document for
 * the browser's own UI, which native modal dialogs allow at the end of the tab
 * order. Never on a control behind the dialog.
 */
async function focusInsideOpenDialog(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const active = document.activeElement;
    return active === null || active === document.body || active.closest('dialog[open]') !== null;
  });
}

/** Whether a pointer at the centre of `target` would hit the open modal dialog's layer instead. */
async function pointerBlockedByDialog(target: Locator): Promise<boolean> {
  const box = await target.boundingBox();
  if (box === null) throw new Error('background control has no box');
  return target.page().evaluate(
    ([x, y]) => {
      const hit = document.elementFromPoint(x!, y!);
      // A modal dialog's ::backdrop hit-tests as the dialog itself.
      return hit !== null && hit.closest('dialog[open]') !== null;
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
}

test('navigation: skip link, keyboard activation, focus on main and exactly one current destination', async ({ page }) => {
  await page.goto('/plan');
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible({ timeout: 45_000 });
  const main = page.locator('#main-content');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(main).toBeFocused();
  expect(await currentNavigation(page)).toEqual(['Primary navigation:Plan=page']);

  const sidebar = page.getByRole('complementary', { name: 'Primary' });
  await activateWithKeyboard(sidebar.getByRole('link', { name: 'Transactions' }));
  await expect(page).toHaveURL(/\/transactions$/);
  // A route change moves focus to the new main region.
  await expect(main).toBeFocused();
  expect(await currentNavigation(page)).toEqual(['Primary navigation:Transactions=page']);

  await activateWithKeyboard(sidebar.getByRole('link', { name: 'Investments' }));
  await expect(page).toHaveURL(/\/investments$/);
  await expect(main).toBeFocused();
  expect(await currentNavigation(page)).toEqual(['Secondary navigation:Investments=page']);

  // Query strings never change which destination is current. Each page waits for its store:
  // leaving a page while its store is still opening crashes Playwright's Firefox (issue 131).
  await page.goto('/transactions?kinds=expense&status=cleared&from=2026-08-01&to=2026-08-31');
  await waitForReadyState(page);
  await expect(page.getByRole('main')).toBeVisible();
  expect(await currentNavigation(page)).toEqual(['Primary navigation:Transactions=page']);
  await page.goto('/reports?month=2026-08');
  await waitForReadyState(page);
  await expect(page.getByRole('main')).toBeVisible();
  expect(await currentNavigation(page)).toEqual(['Secondary navigation:Reports=page']);
  // A route with no navigation entry claims nothing.
  await page.goto('/net-worth?month=2026-08');
  await expect(page.getByRole('main')).toBeVisible();
  expect(await currentNavigation(page)).toEqual([]);
});

test.describe('compact layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the tab bar carries the current destination, and keyboard activation moves focus to main', async ({ page }) => {
    // Under 768px the bar is MOBILE_NAV: Home, Activity, Add, Ask, More.
    await page.goto('/transactions');
    await expect(page.getByRole('main')).toBeVisible();
    expect(await currentNavigation(page)).toEqual(['Primary navigation:Activity=page']);
    const tabbar = page.locator('.meridian-tabbar');
    await expect(tabbar.getByRole('link', { name: 'Activity' })).toHaveAttribute('aria-current', 'page');
    await expect(tabbar.getByRole('link', { name: 'Ask' })).not.toHaveAttribute('aria-current', /.*/);
    await activateWithKeyboard(tabbar.getByRole('link', { name: 'Ask' }));
    await expect(page).toHaveURL(/\/assistant$/);
    await expect(page.locator('#main-content')).toBeFocused();
    expect(await currentNavigation(page)).toEqual(['Primary navigation:Ask=page']);
    // Budget is listed on the More page; the More tab marks where you are.
    await page.goto('/budget');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(tabbar.getByRole('link', { name: 'More' })).toHaveClass(/meridian-nav__link--active/);
    await activateWithKeyboard(tabbar.getByRole('link', { name: 'More' }));
    await expect(page).toHaveURL(/\/more$/);
    await expect(page.locator('#main-content')).toBeFocused();
    expect(await currentNavigation(page)).toEqual(['Primary navigation:More=page']);
    const destinations = page.getByRole('navigation', { name: 'More destinations' });
    await activateWithKeyboard(destinations.getByRole('link', { name: 'Goals' }));
    await expect(page).toHaveURL(/\/goals$/);
    await expect(destinations).toBeHidden();
    await expect(page.locator('#main-content')).toBeFocused();
  });

  test('a focused control is never hidden under the fixed tab bar', async ({ page }) => {
    test.setTimeout(120_000);
    await expectFocusNeverUnder(page, '.meridian-tabbar', ['/transactions?seed=1', '/?seed=history&month=2026-08', '/design-system']);
  });
});

test('a focused control is never hidden under the floating Assistant button', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1024, height: 700 });
  await expectFocusNeverUnder(page, '.meridian-assistant-fab', ['/transactions?seed=1', '/?seed=history&month=2026-08', '/settings/data']);
});

test('add and edit a transaction by keyboard: focus enters the form, lands on the invalid field, returns to the trigger', async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  const add = page.getByRole('button', { name: 'Add transaction' });
  await activateWithKeyboard(add);
  const form = page.getByRole('form', { name: 'Add transaction' });
  await expect(form.getByLabel('Account')).toBeFocused();

  // A failed submit moves focus to the first invalid field.
  await activateWithKeyboard(form.getByRole('button', { name: 'Add transaction' }));
  const amount = form.getByLabel('Amount');
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.type('42.50');
  await form.getByLabel('Memo').focus();
  await page.keyboard.type('Keyboard coffee');
  await activateWithKeyboard(form.getByRole('button', { name: 'Add transaction' }));

  await expect(form).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect(page.locator(SUMMARY)).toContainText('6 records');

  // Cancel an edit: focus returns to the row control that opened it.
  const editTrigger = page.getByRole('button', { name: 'Edit Keyboard coffee' });
  await activateWithKeyboard(editTrigger);
  const edit = page.getByRole('form', { name: 'Edit transaction' });
  await expect(edit.getByLabel('Account')).toBeFocused();
  await activateWithKeyboard(edit.getByRole('button', { name: 'Cancel' }));
  await expect(editTrigger).toBeFocused();

  // Persisted exactly (a fresh document re-reads OPFS).
  await page.goto('/transactions');
  expect((await waitForReadyState(page)).transactionCount).toBe(6);
  await expect(page.getByRole('row', { name: /Keyboard coffee/ })).toContainText('−$42.50');
});

test('single delete by keyboard: immediate, focus moves to the next row, Ctrl+Z restores it exactly', async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');
  const nativeDialogs: string[] = [];
  page.on('dialog', (dialog) => {
    nativeDialogs.push(dialog.message());
    void dialog.dismiss();
  });

  // UX_RULES §4: one row deletes at once — no confirmation, Undo instead.
  // The row's Delete button is mouse-only (tabindex -1); the Delete key on the row does it.
  await page.getByRole('button', { name: 'Edit Seed groceries' }).focus();
  await page.keyboard.press('Delete');
  await expect(page.locator(SUMMARY)).toContainText('4 records');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  // The row is gone, so focus moves to the next row's payee.
  await expect(page.getByRole('button', { name: 'Edit Seed salary' })).toBeFocused();
  // The toast announces it without taking focus, and offers Undo.
  await expect(page.getByTestId('toast-message')).toHaveText('Deleted “Seed groceries” (Aug 2, 2026).');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();

  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator(SUMMARY)).toContainText('5 records');
  await expect(page.getByTestId('toast-message')).toHaveText('Restored 1 record.');
  await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toBeFocused();
  expect(nativeDialogs).toEqual([]);

  // The restore is on disk, not just on screen.
  await page.goto('/transactions');
  expect((await waitForReadyState(page)).transactionCount).toBe(5);
  await expect(page.getByRole('row', { name: /Seed groceries/ })).toContainText('−$150.00');
});

test('bulk delete confirmation by keyboard: modal, Escape and Cancel keep the rows, confirmation deletes exactly the selection', async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // Select two rows with the keyboard: x on a row, j to the next, x again.
  const groceries = page.getByRole('button', { name: 'Edit Seed groceries' });
  await groceries.focus();
  await page.keyboard.press('x');
  await page.keyboard.press('j');
  await expect(page.getByRole('button', { name: 'Edit Seed salary' })).toBeFocused();
  await page.keyboard.press('x');
  const bar = page.getByRole('region', { name: 'Bulk actions' });
  await expect(bar).toContainText('2 selected');
  await expect(bar).toContainText('net +$4,850.00');

  const del = bar.getByRole('button', { name: 'Delete 2' });
  await activateWithKeyboard(del);
  const dialog = page.getByRole('alertdialog', { name: 'Delete 2 records?' });
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  const confirm = dialog.getByRole('button', { name: 'Delete 2 records' });
  await expect(dialog).toBeVisible();
  // Initial focus is the safe choice, and the dialog describes what goes.
  await expect(cancel).toBeFocused();
  const description = await dialog.getAttribute('aria-describedby');
  await expect(page.locator(`[id="${description}"]`)).toContainText('2 transactions');

  // Modal: Tab stays inside, the background can neither take focus nor be pointed at.
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInsideOpenDialog(page)).toBe(true);
  }
  const more = page.getByRole('button', { name: 'More', exact: true });
  await more.evaluate((element) => (element as HTMLElement).focus());
  await expect(more).not.toBeFocused();
  expect(await pointerBlockedByDialog(more)).toBe(true);
  // Shortcuts are off while a dialog is open.
  await page.keyboard.press('n');
  await expect(page.getByRole('form', { name: 'Add transaction' })).toHaveCount(0);

  // Escape cancels, writes nothing, and returns focus to the trigger.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(del).toBeFocused();
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // Enter straight after opening activates Cancel — never the deletion.
  await page.keyboard.press('Enter');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(del).toBeFocused();
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  // The explicit destructive action, by keyboard.
  await page.keyboard.press('Enter');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator(SUMMARY)).toContainText('3 records');
  await expect(page.getByTestId('toast-message')).toHaveText('Deleted 2 records.');
  // The selection was the bottom of the page: focus lands on the row above.
  await expect(page.locator('tr[data-ledger-row="t-seed-transfer-out"] [data-row-focus]')).toBeFocused();

  // Exactly those rows were deleted — every other fact survives a reload.
  await page.goto('/transactions');
  expect((await waitForReadyState(page)).transactionCount).toBe(3);
  for (const memo of ['Seed groceries', 'Seed salary']) {
    await expect(page.getByRole('button', { name: `Edit ${memo}` })).toHaveCount(0);
  }
  await expect(page.getByRole('button', { name: 'Edit Seed pending' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Edit Seed transfer' })).toHaveCount(2);
});

test('goals by keyboard: a failed save focuses the error, and deletion confirms up-front', async ({ page }) => {
  await page.goto('/goals?seed=1');
  await waitForReadyState(page);
  await pickMonth(page, 'goals-month', '2026-08');
  await expect(page.getByText('August 2026').first()).toBeVisible();

  const newGoal = page.getByRole('button', { name: 'New goal' });
  await activateWithKeyboard(newGoal);
  const form = page.getByRole('form', { name: 'Goal form' });
  await expect(form.getByLabel('Goal name')).toBeFocused();
  await page.keyboard.type('Keyboard reserve');
  await form.getByLabel('Target amount').focus();
  await page.keyboard.type('abc');
  await activateWithKeyboard(form.getByRole('button', { name: 'Save goal' }));
  await expect(form.getByRole('alert')).toBeFocused();

  await form.getByLabel('Target amount').focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('500.00');
  await activateWithKeyboard(form.getByRole('button', { name: 'Save goal' }));
  await expect(form).toHaveCount(0);
  await expect(newGoal).toBeFocused();
  const card = page.getByRole('article', { name: 'Keyboard reserve' });
  await expect(card).toBeVisible();

  const del = card.getByRole('button', { name: 'Delete Keyboard reserve' });
  await activateWithKeyboard(del);
  const dialog = page.getByRole('alertdialog', { name: "Delete 'Keyboard reserve' and its contribution history?" });
  await expect(dialog).toContainText('“Keyboard reserve”');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(del).toBeFocused();
  await expect(card).toBeVisible();

  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Delete goal' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Deleted goal “Keyboard reserve”.' })).toBeFocused();

  await page.goto('/goals');
  await waitForReadyState(page);
  await expect(page.getByRole('article', { name: 'Keyboard reserve' })).toHaveCount(0);
});

test('investments: a holding delete confirms, Keep keeps it, confirmation deletes it and its prices', async ({ page }) => {
  await page.goto('/settings/accounts?seed=1');
  await waitForReadyState(page);
  await page.getByLabel('Account name').fill('Brokerage');
  await page.getByLabel('Type').selectOption('investment');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Account created.', { exact: true })).toBeVisible();
  await page.goto('/investments');
  await waitForReadyState(page);
  const add = page.getByRole('form', { name: 'Add a holding to Brokerage' });
  await add.getByLabel('Holding name').fill('Total market');
  await add.getByLabel('Quantity').fill('2');
  await add.getByRole('button', { name: 'Add holding' }).click();
  await page.getByRole('button', { name: 'Prices for Total market' }).click();
  const priceForm = page.getByRole('form', { name: 'Record a price for Total market' });
  await priceForm.getByLabel('Price date').fill('2026-09-02');
  await priceForm.getByLabel(/Price per unit/).fill('10');
  await priceForm.getByRole('button', { name: 'Save price' }).click();
  await expect(page.getByTestId('investments-total')).toHaveText('$20.00');

  const del = page.getByRole('button', { name: 'Delete Total market' });
  await activateWithKeyboard(del);
  const dialog = page.getByRole('alertdialog', { name: 'Delete Total market?' });
  await expect(dialog).toContainText('1 recorded price');
  // Enter on the initially focused "Keep" deletes nothing.
  await expect(dialog.getByRole('button', { name: 'Keep' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(del).toBeFocused();
  await expect(page.getByTestId('investments-total')).toHaveText('$20.00');

  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Confirm delete Total market and its prices' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No holdings in this account yet.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: /^Brokerage/ })).toBeFocused();
  await page.reload();
  await expect(page.getByText('No holdings in this account yet.')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('investments-total')).toHaveText('$0.00');
});

test('the import dialogs: focus starts inside, Escape closes them, focus returns to the trigger', async ({ page }) => {
  await gotoSeededTransactions(page);
  const csvTrigger = page.getByRole('button', { name: 'Import', exact: true });
  await activateWithKeyboard(csvTrigger);
  await activateWithKeyboard(page.getByRole('button', { name: 'CSV', exact: true }));
  const csv = page.getByRole('dialog', { name: 'Import transactions from CSV' });
  await expect(csv.getByLabel('CSV file')).toBeFocused();
  expect(await pointerBlockedByDialog(page.getByRole('button', { name: 'Add transaction' }))).toBe(true);
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInsideOpenDialog(page)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(csv).toBeHidden();
  await expect(csvTrigger).toBeFocused();

  const statementTrigger = page.getByRole('button', { name: 'Import', exact: true });
  await activateWithKeyboard(statementTrigger);
  await activateWithKeyboard(page.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' }));
  const statement = page.getByRole('dialog', { name: 'Import a bank statement' });
  await expect(statement.getByLabel('Statement file (OFX, QFX or QIF)')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(statement).toBeHidden();
  await expect(statementTrigger).toBeFocused();

  const receiptTrigger = page.getByRole('button', { name: 'Scan receipt' });
  await activateWithKeyboard(receiptTrigger);
  const receipt = page.getByRole('dialog', { name: 'Scan a receipt' });
  await expect(receipt.getByLabel('Take a photo')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(receipt).toBeHidden();
  await expect(receiptTrigger).toBeFocused();
  await expect(page.locator(SUMMARY)).toContainText('5 records');
});

test('open dialogs have no serious accessibility violations', async ({ page }) => {
  const audit = async (label: string): Promise<void> => {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const blocking = results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(' ')}`));
    expect(blocking, `${label}: serious/critical axe violations`).toEqual([]);
  };
  await gotoSeededTransactions(page);
  await page.getByRole('checkbox', { name: /^Select Seed groceries/ }).check();
  await page.getByRole('checkbox', { name: /^Select Seed salary/ }).check();
  await page.getByRole('region', { name: 'Bulk actions' }).getByRole('button', { name: 'Delete 2' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete 2 records?' })).toBeVisible();
  await audit('confirm-dialog');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Import transactions from CSV' })).toBeVisible();
  await audit('import-dialog');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Scan receipt' }).click();
  const receipt = page.getByRole('dialog', { name: 'Scan a receipt' });
  await receipt.getByLabel('Or choose a photo or PDF').setInputFiles({ name: 'r.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await receipt.getByRole('button', { name: 'Enter details myself' }).click();
  await expect(receipt.getByRole('form', { name: 'Receipt details' })).toBeVisible();
  await audit('receipt-dialog');
});
