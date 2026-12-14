import { test, expect, type Page } from '@playwright/test';
import { pickMonth, waitForReadyState } from './helpers';
import AxeBuilder from '@axe-core/playwright';

/**
 * Stage 8 — Budget Application UI, production build (vite preview, Chromium).
 *
 * Uses the deterministic `?seed=1` dataset (seed month is 2026-08: groceries
 * −150.00 cleared, −70.00 pending; salary income; transfer pair) and exercises
 * the month-addressable page against the real OPFS-backed Store.
 */

async function goBudget(page: Page, seed = true): Promise<void> {
  await page.goto(seed ? '/budget?seed=1' : '/budget');
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Budget', level: 1 })).toBeVisible();
}

/** Click Previous/Next until the heading shows the seed month (2026-08). */
async function goToSeedMonth(page: Page): Promise<void> {
  const seedYear = 2026;
  const seedMonth = 8; // August
  const now = new Date();
  const delta = (now.getFullYear() - seedYear) * 12 + (now.getMonth() + 1 - seedMonth);
  const button = delta > 0 ? 'Previous month' : 'Next month';
  // One step at a time: each click moves from the month on screen.
  let month = new Date(now.getFullYear(), now.getMonth(), 1);
  for (let i = 0; i < Math.abs(delta); i++) {
    await page.getByRole('button', { name: button }).click();
    month = new Date(month.getFullYear(), month.getMonth() + (delta > 0 ? -1 : 1), 1);
    await expect(page.getByRole('button', { name: `Choose month, ${month.toLocaleString('en-US', { month: 'long', year: 'numeric' })}` })).toBeVisible();
  }
  await expect(page.getByText('August 2026')).toBeVisible();
}

const groceriesRow = (page: Page) => page.locator('tr').filter({ hasText: 'Groceries' }).first();
/** Under 768px a category is one button in a list, not a table row (issue 146). */
const phoneRow = (page: Page, name: string) =>
  page.getByRole('list', { name: 'Categories' }).getByRole('listitem').filter({ hasText: name });
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test('budget table column model is consistent: header and body cells match 1:1', async ({ page }) => {
  // The narrowest width that still has the reflowed table; phones get a list.
  await page.setViewportSize({ width: 800, height: 800 });
  await goBudget(page);
  await goToSeedMonth(page);
  await expect(page.locator('tbody tr')).toHaveCount(1); // seed month ⇒ exactly one category row
  const headerCells = await page.locator('thead th').count();
  const bodyCells = await page.locator('tbody tr').first().locator('td').count();
  // Rollover now has a dedicated row-end cell; all seven columns must match.
  expect(headerCells).toBe(7);
  expect(bodyCells).toBe(7);
  expect(headerCells).toBe(bodyCells);

  const semanticAreas = await page.locator('tbody tr').first().locator('td').evaluateAll((cells) =>
    cells.map((cell) => ({
      semantic: cell.getAttribute('data-budget-cell'),
      gridArea: getComputedStyle(cell).gridArea,
    })),
  );
  expect(semanticAreas).toEqual([
    { semantic: 'category', gridArea: 'category' },
    { semantic: 'assignment', gridArea: 'editor' },
    { semantic: 'carry', gridArea: 'carry' },
    { semantic: 'spent', gridArea: 'spent' },
    { semantic: 'remaining', gridArea: 'remaining' },
    { semantic: 'used', gridArea: 'used' },
    { semantic: 'rollover', gridArea: 'rollover' },
  ]);
});

test('budget shows the seed month: authoritative spent from cleared expenses only', async ({ page }) => {
  await goBudget(page);
  // Default view is the browser's current month, where the seed writes no rows →
  // the honest empty state renders.
  await expect(page.getByText('No budget categories yet')).toBeVisible();

  await goToSeedMonth(page);

  const row = groceriesRow(page);
  // Cleared −150.00 shows as spent; the pending −70.00 never enters the equation;
  // income and transfers are not category spending.
  await expect(row).toContainText('$150.00');
  // Overspent: the Left figure carries a minus sign, not colour alone.
  await expect(row.locator('[data-budget-cell="remaining"]')).toHaveText(/^−\$/);
});

test('assignment edit persists and reloads from the Store, incl. over a page reload', async ({ page }) => {
  await goBudget(page);
  await goToSeedMonth(page);

  const row = groceriesRow(page);
  const amount = row.getByLabel('Assigned for Groceries');
  await amount.fill('200.00');
  await amount.press('Enter');
  // available = 200, spent = 150 → remaining +$50.00
  await expect(row).toContainText('+$50.00');
  await expect(row.locator('.meridian-badge')).toHaveCount(0);

  // Durability: reload WITHOUT the seed param (otherwise it would reset the DB)
  // and re-navigate to the seed month — the assignment must survive.
  await page.goto('/budget');
  await waitForReadyState(page);
  await goToSeedMonth(page);
  await expect(groceriesRow(page)).toContainText('+$50.00');
});

test('drill-through shows the exact transactions behind spent, and only that month', async ({ page }) => {
  await goBudget(page);
  await goToSeedMonth(page);
  await groceriesRow(page).getByRole('button', { name: /View .* spent on Groceries/ }).click();
  const panel = page.getByLabel(/Transactions behind Groceries/);
  await expect(panel.getByText('Seed groceries')).toBeVisible();
  // The two-leg transfer and income are never enumerated as groceries spending.
  await expect(panel.getByText('Seed transfer')).toHaveCount(0);
  await expect(panel.getByText('Seed salary')).toHaveCount(0);
});

test('budget list stays within the viewport at a compact width (no horizontal overflow)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await goBudget(page);
  await goToSeedMonth(page);
  await expect(phoneRow(page, 'Groceries').getByRole('button')).toHaveAccessibleName('Groceries $150.00 over');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
});

test('keyboard reaches an assigned field and commits with Enter', async ({ page }) => {
  await goBudget(page);
  await goToSeedMonth(page);
  const amount = groceriesRow(page).getByLabel('Assigned for Groceries');
  await amount.focus();
  await expect(amount).toBeFocused();
  await page.keyboard.type('100.00');
  await page.keyboard.press('Enter');
  // available = 100, spent = 150 → overspent −$50.00
  await expect(groceriesRow(page).locator('[data-budget-cell="remaining"]')).toHaveText('−$50.00');
});

test('shared summary, month jump and the edit sheet work at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await goBudget(page);
  const controls = page.getByRole('group', { name: 'Budget month controls' });
  await pickMonth(page, 'budget-month', '2026-08');
  await expect(controls.getByText('August 2026')).toBeVisible();
  // Approved board (Budget.dc.html): the hero says what is left, or how far over.
  const summary = page.getByTestId('budget-summary');
  const left = page.getByTestId('budget-left');
  await expect(summary).toContainText('Over budget in August');
  await expect(left).toHaveText('150');
  // Owner's choice: Ready to assign stays on the phone page.
  await expect(page.getByTestId('budget-ready')).toContainText('Ready to assign');
  // No boxes in the list: the row is one button that opens the sheet.
  const row = phoneRow(page, 'Groceries');
  await expect(row.getByRole('textbox')).toHaveCount(0);
  const open = row.getByRole('button');
  await expect(open).toHaveAccessibleName('Groceries $150.00 over');
  await open.click();
  const sheet = page.getByRole('dialog', { name: 'Groceries' });
  const amount = sheet.getByLabel('Budget for August');
  await expect(amount).toBeFocused();
  await amount.fill('200.00');
  await sheet.getByRole('radio', { name: /Keep what’s left or over/ }).check();
  await sheet.getByText('Spent in August:').click();
  await expect(sheet).toContainText('Seed groceries');
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  const audit = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(audit.violations).toEqual([]);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect(open).toBeFocused();
  await expect(summary).toContainText('Left to spend in August');
  await expect(summary).toContainText('spent of 200');
  await expect(left).toHaveText('50');
  await expect(open).toHaveAccessibleName('Groceries $50.00 left of $200.00');
  // The amount and the month-end choice were saved together and survive a reload.
  await page.goto('/budget');
  await waitForReadyState(page);
  await pickMonth(page, 'budget-month', '2026-08');
  await expect(open).toHaveAccessibleName('Groceries $50.00 left of $200.00');
  await open.click();
  await expect(amount).toHaveValue('200.00');
  await expect(sheet.getByRole('radio', { name: /Keep what’s left or over/ })).toBeChecked();
  await sheet.getByRole('button', { name: 'Clear budget' }).click();
  await expect(sheet).toBeHidden();
  await expect(left).toHaveText('150');
  await expect(open).toHaveAccessibleName('Groceries $150.00 over');
  await page.evaluate(() => document.documentElement.setAttribute('data-text-size', 'xl'));
  await open.click();
  await expect(amount).toHaveValue('');
  await expect(sheet.getByRole('radio', { name: /Start fresh/ })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  // On a phone "This month" lives in the month picker sheet.
  await page.locator('#budget-month').click();
  await page.getByRole('dialog', { name: 'Choose a month' }).getByRole('button', { name: 'This month' }).click();
  const now = new Date();
  await expect(controls.getByText(now.toLocaleString('en-US', { month: 'long', year: 'numeric' }), { exact: true })).toBeVisible();
});

test('covering an overspend from Ready to assign updates Budget and the Overview month panel', async ({ page }) => {
  // ?seed=history, August 2026: Other is $150.00 over (nothing assigned), Dining
  // $50.00 over; Ready to assign is Goals' $35,675.00 (see overview.spec.ts).
  await page.goto('/budget?seed=history');
  await waitForReadyState(page);
  await pickMonth(page, 'budget-month', '2026-08');
  const ready = page.getByTestId('ready-to-assign');
  await expect(ready).toHaveText('+$35,675.00');
  const other = page.getByTestId('cover-other');
  await expect(other).toContainText('$150.00 over');
  await other.getByRole('button', { name: 'Cover $150.00 from Ready to assign' }).click();

  await expect(other).toHaveCount(0);
  await expect(page.getByTestId('cover-dining')).toBeVisible();
  await expect(ready).toHaveText('+$35,525.00');
  await expect(page.getByTestId('budget-summary')).toContainText('−$50.00');
  await expect(page.getByTestId('toast-message')).toHaveText(/raised to \$150\.00\.$/);

  // Overview over the same persisted facts (no seed param, which would reset them).
  await page.goto('/?month=2026-08');
  await waitForReadyState(page);
  await expect(page.getByTestId('budget-remaining')).toHaveText('−$50.00');
  await expect(page.getByTestId('available-capacity')).toHaveText('$35,525.00');
});

async function portfolioBudget(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/budget?seed=portfolio');
  await waitForReadyState(page);
  await pickMonth(page, 'budget-month', '2026-09');
  // Rows carry no status badges (the meter and one status do), so wait on the overspend callout.
  await expect(page.getByText('Dining is $50.00 over')).toBeVisible();
}

test('each desktop category row has three keyboard stops, and menu Clear returns to Assigned', async ({ page, browserName }) => {
  await portfolioBudget(page, 1440);
  const rows = page.locator('.meridian-budget tbody tr');
  const count = await rows.count();
  expect(count).toBeGreaterThan(1);
  for (let i = 0; i < count; i++) {
    const row = rows.nth(i);
    const input = row.getByRole('textbox');
    await input.focus();
    await page.keyboard.press('Tab');
    await expect(row.getByRole('button', { name: /View / })).toBeFocused();
    await page.keyboard.press('Tab');
    const menu = row.getByRole('button', { name: /Unspent money/ });
    await expect(menu).toBeFocused();
    await page.keyboard.press('Tab');
    if (i + 1 < count) await expect(rows.nth(i + 1).getByRole('textbox')).toBeFocused();
    // The last row's menu is the page's last stop. Chromium then focuses the body; headless Firefox
    // leaves focus where it was. Either way no fourth stop in the row takes it.
    else if (browserName === 'firefox') await expect(menu).toBeFocused();
    else expect(await row.evaluate((element) => element.contains(document.activeElement))).toBe(false);
  }
  const groceries = groceriesRow(page);
  const input = groceries.getByRole('textbox');
  await input.fill('700.00');
  await input.press('Tab');
  await expect(groceries.locator('[data-budget-cell="remaining"]')).toHaveText('+$100.00');
  await groceries.getByRole('button', { name: /Unspent money/ }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Clear assignment' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await page.goto('/budget');
  await waitForReadyState(page);
  await pickMonth(page, 'budget-month', '2026-09');
  await expect(groceries.getByRole('textbox')).toHaveValue('');
});

for (const width of [375, 768, 1024, 1440]) {
  test(`populated Budget fits at ${width}px with compact rows and accessible controls`, async ({ page }) => {
    await portfolioBudget(page, width);
    const budget = page.getByRole('region', { name: 'Budget for September 2026' });
    const phone = width < 768;
    if (phone) await expect(phoneRow(page, 'Salary')).toContainText('No budget yet');
    else await expect(budget.locator('tbody tr').filter({ hasText: 'Salary' }).locator('[data-budget-cell="used"]')).toHaveText('—');
    await expect(budget).not.toContainText('+$0.00');
    // Nearly used: one attention-toned meter and "$50.00 left", no badge.
    const groceries = phone ? phoneRow(page, 'Groceries') : groceriesRow(page);
    await expect(groceries.locator('.meridian-badge')).toHaveCount(0);
    // Phone rows follow the board: a bar that turns amber only when over or ahead of the month's pace.
    if (phone) await expect(groceries.locator('.phone-budget__row-bar')).toHaveAttribute('data-state', 'ok');
    else await expect(groceries.locator('.meridian-meter')).toHaveClass(/meridian-meter--attention/);
    for (const size of ['default', 'xl']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-text-size', value), size);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      if (!phone && width < 1024) {
        expect(await budget.locator('.meridian-table-wrap').evaluate((element) => element.scrollWidth > element.clientWidth + 1)).toBe(false);
      }
      if (width === 375) {
        // Each row is one full-width tap target, short enough to scan.
        for (const button of await budget.getByRole('list', { name: 'Categories' }).getByRole('button').all()) {
          const box = (await button.boundingBox())!;
          expect(box.height).toBeGreaterThanOrEqual(48);
          expect(box.height).toBeLessThanOrEqual(140);
          expect(box.width).toBeGreaterThanOrEqual(300);
        }
        const cover = budget.getByRole('button', { name: /^Cover / }).first();
        expect((await cover.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      }
      if (width === 375 || width === 1440) {
        const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(audit.violations).toEqual([]);
      }
      await page.screenshot({ path: `test-results/budget-${width}-${size}.png`, fullPage: true });
    }
  });
}
