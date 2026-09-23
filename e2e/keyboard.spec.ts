import { test, expect, type Locator, type Page } from '@playwright/test';
import {
  activateWithKeyboard,
  gotoSeededTransactions,
  tabReachesLinks,
  waitForReadyState,
} from './helpers';

/**
 * Stage 16 — keyboard-only journeys, focus management, the navigation
 * `aria-current` contract and the destructive-confirmation contract, in real
 * engines against the production build.
 *
 * No pointer is used for the journeys under test: controls are reached with
 * Tab (or focused, where the engine's own keyboard preference skips links —
 * see `activateWithKeyboard`) and activated with Enter/Escape. Financial
 * outcomes are read back from the reloaded OPFS Store, not from React state.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const SUMMARY = '.txn-pagination__summary';

/** Displayed navigation links that carry aria-current, as "nav label:link=value". */
async function currentNavigation(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('nav a')]
      .filter((a) => a.getClientRects().length > 0 && a.getAttribute('aria-current') !== null)
      .map((a) => `${a.closest('nav')?.getAttribute('aria-label') ?? ''}:${a.textContent ?? ''}=${a.getAttribute('aria-current')}`),
  );
}

/** Whether the focused element is inside the open modal dialog (or focus left the page). */
async function focusInsideOpenDialog(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const active = document.activeElement;
    return active === null || active === document.body || active.closest('dialog[open]') !== null;
  });
}

/** Whether a pointer at the centre of `target` would hit the open modal dialog instead. */
async function pointerBlockedByDialog(target: Locator): Promise<boolean> {
  const box = await target.boundingBox();
  if (box === null) throw new Error('background control has no box');
  return target.page().evaluate(
    ([x, y]) => {
      const hit = document.elementFromPoint(x!, y!);
      return hit !== null && hit.closest('dialog[open]') !== null;
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
}

test('navigation: skip link, keyboard activation, focus on main and exactly one current destination', { tag: ['@a11y', '@all-engines'] }, async ({ page, browserName }) => {
  await page.goto('/plan');
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  const main = page.locator('#main-content');

  const skip = page.getByRole('link', { name: 'Skip to content' });
  if (tabReachesLinks(browserName)) {
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
  } else {
    await activateWithKeyboard(skip);
  }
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

  // Query strings never change which destination is current.
  await page.goto('/transactions?kinds=expense&status=cleared&from=2026-08-01&to=2026-08-31');
  await expect(page.getByRole('main')).toBeVisible();
  expect(await currentNavigation(page)).toEqual(['Primary navigation:Transactions=page']);
  await page.goto('/reports?month=2026-08');
  await expect(page.getByRole('main')).toBeVisible();
  expect(await currentNavigation(page)).toEqual(['Secondary navigation:Reports=page']);
  // A route with no navigation entry claims nothing.
  await page.goto('/net-worth?month=2026-08');
  await expect(page.getByRole('main')).toBeVisible();
  expect(await currentNavigation(page)).toEqual([]);
});

/**
 * Compact (390 px) journeys. The viewport is set on the browser context, not
 * with page.setViewportSize(): in Playwright's Firefox build a runtime resize
 * followed by a navigation intermittently crashes the content process — also
 * on the pre-Stage-16 build and never with a context-level viewport (see
 * docs/STAGE16_REPORT.md, "Firefox automation limitation").
 */
test.describe('compact layout', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the tab bar carries the current destination, and keyboard activation moves focus to main', { tag: ['@a11y', '@all-engines'] }, async ({ page }) => {
    await page.goto('/budget');
    await expect(page.getByRole('main')).toBeVisible();
    expect(await currentNavigation(page)).toEqual(['Primary navigation:Budget=page']);
    const tabbar = page.locator('.meridian-tabbar');
    await expect(tabbar.getByRole('link', { name: 'Budget' })).toHaveAttribute('aria-current', 'page');
    await expect(tabbar.getByRole('link', { name: 'Goals' })).not.toHaveAttribute('aria-current', /.*/);
    await activateWithKeyboard(tabbar.getByRole('link', { name: 'Goals' }));
    await expect(page).toHaveURL(/\/goals$/);
    await expect(page.locator('#main-content')).toBeFocused();
    expect(await currentNavigation(page)).toEqual(['Primary navigation:Goals=page']);
  });

  test('a focused control is never hidden under the sticky header or the fixed tab bar', { tag: ['@a11y', '@all-engines'] }, async ({ page, browserName }) => {
    const paths = browserName === 'webkit'
      ? ['/design-system']
      : ['/transactions?seed=1', '/?seed=history&month=2026-08', '/design-system'];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 45_000 });
      const obscured: string[] = [];
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab');
        // Measure after the engine's focus scroll and the shell's correction frame.
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        // Stacking-aware: sample the focused control's centre and inner corners;
        // any point painted by the sticky header or the fixed tab bar means the
        // focus indicator is (partly) hidden under that chrome.
        const hidden = await page.evaluate(() => {
          const active = document.activeElement;
          if (!(active instanceof HTMLElement) || active === document.body) return null;
          if (active.closest('.meridian-tabbar, .meridian-mobile-header') !== null) return null;
          const rect = active.getBoundingClientRect();
          const inset = 2;
          const points: [number, number][] = [
            [rect.left + rect.width / 2, rect.top + rect.height / 2],
            [rect.left + inset, rect.top + inset],
            [rect.right - inset, rect.top + inset],
            [rect.left + inset, rect.bottom - inset],
            [rect.right - inset, rect.bottom - inset],
          ];
          const covered = points.some(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return hit !== null && hit.closest('.meridian-tabbar, .meridian-mobile-header') !== null;
          });
          if (!covered) return null;
          const label = active.getAttribute('aria-label') ?? active.id ?? '';
          return `${active.tagName.toLowerCase()} ${label || (active.textContent ?? '').trim().slice(0, 30)} @${Math.round(rect.top)}-${Math.round(rect.bottom)}`;
        });
        if (hidden !== null) obscured.push(hidden);
      }
      expect(obscured, `focus obscured on ${path}`).toEqual([]);
    }
  });
});

test('add and edit a transaction by keyboard: focus enters the form, lands on the invalid field, returns to the trigger', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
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
  await expect(edit.getByLabel('Amount')).toHaveValue('42.50');
  await activateWithKeyboard(edit.getByRole('button', { name: 'Cancel' }));
  await expect(editTrigger).toBeFocused();

  // Persisted exactly (a fresh document re-reads OPFS).
  await page.goto('/transactions');
  expect((await waitForReadyState(page)).transactionCount).toBe(6);
  await expect(page.getByRole('row', { name: /Keyboard coffee/ })).toContainText('−$42.50');
});

test('delete confirmation by keyboard: Escape and Cancel keep the row, confirmation deletes exactly one', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
  await gotoSeededTransactions(page);
  await expect(page.locator(SUMMARY)).toContainText('5 records');

  const del = page.getByRole('row', { name: /Seed groceries/ }).getByRole('button', { name: 'Delete' });
  await activateWithKeyboard(del);
  const dialog = page.getByRole('alertdialog', { name: 'Delete this transaction?' });
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  const confirm = dialog.getByRole('button', { name: 'Delete transaction' });
  await expect(dialog).toBeVisible();
  // Initial focus is the safe choice, and the dialog describes the object.
  await expect(cancel).toBeFocused();
  const description = await dialog.getAttribute('aria-describedby');
  await expect(page.locator(`[id="${description}"]`)).toContainText('“Seed groceries”');
  await expect(page.locator(`[id="${description}"]`)).toContainText('This cannot be undone.');

  // Modal: Tab stays inside, and the background cannot be pointed at.
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInsideOpenDialog(page)).toBe(true);
  }
  expect(await pointerBlockedByDialog(page.getByRole('button', { name: 'Export CSV' }))).toBe(true);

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
  await expect(page.locator(SUMMARY)).toContainText('4 records');
  // The row is gone, so focus lands on the status that names what was deleted.
  await expect(page.getByRole('status').filter({ hasText: 'Deleted transaction “Seed groceries”' })).toBeFocused();

  // Exactly that row was deleted — every other fact survives a reload.
  await page.goto('/transactions');
  expect((await waitForReadyState(page)).transactionCount).toBe(4);
  await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toHaveCount(0);
  for (const memo of ['Seed salary', 'Seed pending']) {
    await expect(page.getByRole('button', { name: `Edit ${memo}` })).toHaveCount(1);
  }
  await expect(page.getByRole('button', { name: 'Edit Seed transfer' })).toHaveCount(2);
});

test('goals by keyboard: invalid target is marked and focused, and deletion confirms up-front', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
  await page.goto('/goals?seed=1');
  await waitForReadyState(page);
  await page.locator('#goals-month').fill('2026-08');
  await expect(page.getByText('August 2026')).toBeVisible();

  const newGoal = page.getByRole('button', { name: 'New goal' });
  await activateWithKeyboard(newGoal);
  const form = page.getByRole('form', { name: 'Goal form' });
  await expect(form.getByLabel('Goal name')).toBeFocused();
  await page.keyboard.type('Keyboard reserve');
  await form.getByLabel('Target amount').focus();
  await page.keyboard.type('abc');
  await activateWithKeyboard(form.getByRole('button', { name: 'Save goal' }));
  const target = form.getByLabel('Target amount');
  await expect(target).toBeFocused();
  await expect(target).toHaveAttribute('aria-invalid', 'true');

  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('500.00');
  await activateWithKeyboard(form.getByRole('button', { name: 'Save goal' }));
  await expect(form).toHaveCount(0);
  await expect(newGoal).toBeFocused();
  const card = page.getByRole('article', { name: 'Keyboard reserve' });
  await expect(card.getByText('Target')).toBeVisible();

  const del = card.getByRole('button', { name: 'Delete Keyboard reserve' });
  await activateWithKeyboard(del);
  const dialog = page.getByRole('alertdialog', { name: 'Delete goal?' });
  await expect(dialog).toContainText('“Keyboard reserve”');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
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
  await expect(page.getByText('No savings goals yet')).toBeVisible();
});

test('investments: a holding delete confirms, Cancel keeps it, confirmation deletes it and its prices', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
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
  await add.getByLabel('Quantity').fill('2');
  await add.getByRole('button', { name: 'Add holding' }).click();
  const prices = page.getByRole('button', { name: 'Prices for Total market' });
  await activateWithKeyboard(prices);
  // The price panel announces itself by taking focus.
  await expect(page.getByRole('heading', { name: 'Prices for Total market' })).toBeFocused();
  const priceForm = page.getByRole('form', { name: 'Record a price for Total market' });
  await priceForm.getByLabel('Price date').fill('2026-09-02');
  await priceForm.getByLabel(/Price per unit/).fill('10');
  await priceForm.getByRole('button', { name: 'Save price' }).click();
  await expect(page.getByTestId('investments-total')).toHaveText('$20.00');
  await activateWithKeyboard(page.getByRole('button', { name: 'Close prices' }));
  await expect(prices).toBeFocused();

  const del = page.getByRole('button', { name: 'Delete Total market' });
  await activateWithKeyboard(del);
  const dialog = page.getByRole('alertdialog', { name: 'Delete holding?' });
  await expect(dialog).toContainText('1 recorded price is deleted with it');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(del).toBeFocused();
  await expect(page.getByTestId('investments-total')).toHaveText('$20.00');

  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('No holdings in this account yet.')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Total market deleted.' })).toBeFocused();
  await page.reload();
  await expect(page.getByText('No holdings in this account yet.')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('investments-total')).toHaveText('$0.00');
});

test('the Import CSV dialog: focus starts inside, Escape closes it, focus returns to the trigger', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
  await gotoSeededTransactions(page);
  const trigger = page.getByRole('button', { name: 'Import CSV' });
  await activateWithKeyboard(trigger);
  const dialog = page.getByRole('dialog', { name: 'Import transactions' });
  await expect(dialog.getByLabel('CSV file')).toBeFocused();
  expect(await pointerBlockedByDialog(page.getByRole('button', { name: 'Add transaction' }))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator(SUMMARY)).toContainText('5 records');
});

test('drill-through panels take focus when they open and return it on Close', { tag: ['@a11y', '@cross-browser'] }, async ({ page }) => {
  await page.goto('/reports?month=2026-08&seed=reports');
  await waitForReadyState(page);
  const view = page.getByRole('button', { name: 'View transactions for Groceries' });
  await activateWithKeyboard(view);
  const panel = page.getByRole('region', { name: 'Transactions behind Groceries for August 2026' });
  await expect(panel).toBeFocused();
  await expect(panel.getByTestId('drill-total')).toHaveText('$274.00');
  await activateWithKeyboard(panel.getByRole('button', { name: 'Close' }));
  await expect(view).toBeFocused();
});

test('the confirmation primitive is truly modal in every engine', { tag: ['@a11y', '@all-engines'] }, async ({ page }) => {
  await page.goto('/design-system');
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();
  const opener = page.getByRole('button', { name: 'Delete Sample coffee' });
  const other = page.getByRole('button', { name: 'Delete Sample rent' });
  await activateWithKeyboard(opener);

  const dialog = page.getByRole('alertdialog', { name: 'Delete sample record?' });
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  const confirm = dialog.getByRole('button', { name: 'Delete sample record' });
  await expect(dialog).toBeVisible();
  await expect(cancel).toBeFocused();

  // The background is inert: it can neither take focus nor be pointed at.
  await other.evaluate((element) => (element as HTMLElement).focus());
  await expect(other).not.toBeFocused();
  expect(await pointerBlockedByDialog(other)).toBe(true);

  // Tab / Shift+Tab move between the dialog's own controls.
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(cancel).toBeFocused();

  // Escape closes without deleting and returns focus to the opener.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  const rows = page.getByRole('list', { name: 'Sample records' }).getByRole('listitem');
  await expect(rows).toHaveCount(2);

  // Keyboard confirmation removes exactly the named row; focus lands on the status.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Sample rent');
  await expect(page.getByRole('status').filter({ hasText: 'Deleted “Sample coffee”.' })).toBeFocused();
});
