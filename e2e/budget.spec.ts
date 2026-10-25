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
  for (let i = 0; i < Math.abs(delta); i++) {
    await page.getByRole('button', { name: button }).click();
  }
  await expect(page.getByText('August 2026')).toBeVisible();
}

const groceriesRow = (page: Page) => page.locator('tr').filter({ hasText: 'Groceries' }).first();

test('budget table column model is consistent: header and body cells match 1:1', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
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
  await expect(row.getByText('overspent')).toBeVisible();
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
  await expect(row.getByText('available')).toBeVisible();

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

test('budget table stays within the viewport at a compact width (no horizontal overflow)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await goBudget(page);
  await goToSeedMonth(page);
  await expect(groceriesRow(page)).toContainText('$150.00');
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
  await expect(groceriesRow(page).getByText('overspent')).toBeVisible();
  await expect(groceriesRow(page)).toContainText('−$50.00');
});

test('shared summary, month jump and row editing work at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await goBudget(page);
  const controls = page.getByRole('group', { name: 'Budget month controls' });
  await pickMonth(page, 'budget-month', '2026-08');
  await expect(controls.getByText('August 2026')).toBeVisible();
  const summary = page.getByTestId('budget-summary');
  await expect(summary).toContainText('$150.00');
  await expect(summary).toContainText('−$150.00');
  const row = groceriesRow(page);
  await expect(row.locator('label')).toHaveCount(0);
  await expect(row.getByText('no assignment')).toHaveCount(0);
  const amount = row.getByLabel('Assigned for Groceries');
  await amount.fill('200.00');
  await amount.press('Tab');
  const save = row.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeFocused();
  await save.press('Enter');
  await expect(summary).toContainText('$200.00');
  await expect(summary).toContainText('+$50.00');
  await expect(row.locator('[data-budget-cell="used"]')).toContainText('$50.00 left');
  const rollover = row.getByRole('button', { name: /Unspent money for Groceries/ });
  await rollover.focus();
  await rollover.press('Enter');
  const menu = page.getByRole('menu', { name: /Unspent money for Groceries/ });
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(audit.violations).toEqual([]);
  await page.keyboard.press('End');
  await expect(menu.getByRole('menuitem', { name: 'Keep what’s left or over', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(rollover).toBeFocused();
  await expect(rollover).toHaveText('Keep what’s left or over');
  // Immediate policy save survives reload without another Save click.
  await page.goto('/budget');
  await waitForReadyState(page);
  await pickMonth(page, 'budget-month', '2026-08');
  await expect(rollover).toHaveText('Keep what’s left or over');
  await expect(row).toContainText('+$50.00');
  await row.getByRole('button', { name: 'Clear assignment for Groceries' }).click();
  await expect(amount).toHaveValue('');
  await expect(rollover).toHaveText('Release it');
  await expect(save).toBeFocused();
  await expect(summary).toContainText('−$150.00');
  await expect(row.locator('[data-budget-cell="used"]')).toContainText('$150.00 over');
  await page.evaluate(() => document.documentElement.setAttribute('data-text-size', 'xl'));
  await rollover.click();
  await expect(page.getByRole('menuitem', { name: 'Keep what’s left or over', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  await controls.getByRole('button', { name: 'This month' }).click();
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
