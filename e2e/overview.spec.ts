import { test, expect, type Page } from '@playwright/test';
import { pickMonth, waitForAppState, waitForReadyState } from './helpers';

/**
 * Stage 10 Overview journey — production build + real OPFS (Chromium only),
 * driven by the deterministic `?seed=history` corpus (see state-reporter.ts).
 *
 * Asserted values below are hand-derived from the seeded rows (the arithmetic
 * is documented in state-reporter.ts): cleared net worth as of 2026-08-31 is
 * 33_175 + 2_800 − 70 + 500 = "$36,405.00"; the August flow is
 * income $3,000 / spending $650 / net $2,350; the budget pulse is
 * assigned $450 / spent $650 / remaining −$200 / 2 overspent; availability is
 * $35,675.
 */

async function gotoSeed(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await waitForReadyState(page);
}

test('spending composition and Budget share stable category colours with visible label fallbacks', async ({ page }) => {
  await gotoSeed(page, '/?seed=history&month=2026-08');
  const composition = page.getByTestId('dashboard-spending-composition');
  await expect(composition).toBeVisible();
  // History deliberately has no saved category records. Dining is first ($300),
  // with Overview's existing "Deleted category" label and Budget's readable ID.
  await expect(page.getByRole('list', { name: 'Top spending categories' }).getByRole('link').first()).toHaveAttribute('href', /category=dining/);
  const legend = composition.locator('li').first();
  await expect(legend.locator('.meridian-composition__label')).toHaveText('Deleted category');
  await expect(legend.locator('.meridian-composition__value')).toHaveText('$300.00');
  const color = await legend.locator('.meridian-composition__swatch').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(color).not.toBe('rgba(0, 0, 0, 0)');
  await expect(composition.locator('.meridian-composition__segment').first()).toHaveCSS('background-color', color);
  await page.goto('/budget');
  await waitForReadyState(page);
  await pickMonth(page, 'budget-month', '2026-08');
  const row = page.locator('tbody tr').filter({ hasText: 'Dining' });
  await expect(row.locator('.meridian-budget__category')).toHaveText('Dining');
  await expect(row.locator('[data-category-swatch="dining"]')).toHaveCSS('background-color', color);
});

test('a failed Store initialization is surfaced on Overview, never a blank or fabricated summary', async ({ page }) => {
  // The Store gate for `/` must fail loudly, exactly as `/transactions` does:
  // no net-worth headline, no empty-state fiction, and a way to retry.
  await page.goto('/?forceBootFailure=1');

  const state = await waitForAppState(page);
  expect(state.ok).toBe(false);

  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByText('Your local database could not be opened')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

  // Nothing financial may be rendered from a Store that never opened.
  await expect(page.getByTestId('net-worth')).toHaveCount(0);
  await expect(page.getByText('No accounts yet')).toHaveCount(0);
});

test('empty new-user overview explains the next action (add a first account)', async ({ page }) => {
  await gotoSeed(page, '/');
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await expect(page.getByText('No accounts yet')).toBeVisible();
  const cta = page.getByRole('link', { name: 'Add your first account' });
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute('href', '/transactions');
  // The telemetry rail is wired to the (empty) shared model, not a placeholder.
  await expect(page.getByTestId('telemetry-rail')).toBeVisible();
});

test('seeded overview shows exact net worth, balances, flow and pulses with the selected month', async ({ page }) => {
  await gotoSeed(page, '/?seed=history&month=2026-08');

  await expect(page.getByText('August 2026', { exact: true })).toBeVisible();
  // Net-worthy headline + explicit as-of date.
  await expect(page.getByTestId('net-worth')).toHaveText('$36,405.00');
  await expect(page.getByText('As of Aug 31, 2026 · USD')).toBeVisible();

  // Account balances: current and cleared as SEPARATE labelled columns.
  await expect(page.getByTestId('balance-current-acc-checking')).toHaveText('$33,050.00');
  await expect(page.getByTestId('balance-cleared-acc-checking')).toHaveText('$33,175.00');
  await expect(page.getByTestId('balance-current-acc-savings')).toHaveText('$2,800.00');
  await expect(page.getByTestId('balance-cleared-acc-savings')).toHaveText('$2,800.00');
  await expect(page.getByTestId('balance-current-acc-cc')).toHaveText('−$70.00');
  await expect(page.getByTestId('balance-cleared-acc-cc')).toHaveText('−$70.00');
  // The archived account is marked and keeps its retained balance.
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();
  await expect(page.getByTestId('balance-cleared-acc-old')).toHaveText('$500.00');

  // Current-month flow.
  await expect(page.getByTestId('flow-income')).toHaveText('$3,000.00');
  await expect(page.getByTestId('flow-spending')).toHaveText('$650.00');
  await expect(page.getByTestId('flow-ordinary-net')).toHaveText('$2,350.00');

  // Budget pulse.
  await expect(page.getByTestId('budget-assigned')).toHaveText('$450.00');
  await expect(page.getByTestId('budget-spent')).toHaveText('$650.00');
  await expect(page.getByTestId('budget-remaining')).toHaveText('−$200.00');
  const overspent = page.getByText('Overspent categories');
  await expect(overspent).toBeVisible();
  await expect(
    page.locator('.meridian-readout', { hasText: 'Overspent categories' }),
  ).toContainText('2');

  // Goal & availability pulse (signed value never hidden).
  await expect(page.getByTestId('available-to-budget')).toHaveText('$35,675.00');
  await expect(page.getByTestId('available-capacity')).toHaveText('$35,675.00');

  // Budget / goal pulse links retain the selected month.
  await expect(page.getByRole('link', { name: /Open the budget/ })).toHaveAttribute('href', '/budget?month=2026-08');
  await expect(page.getByRole('link', { name: /Open goals/ })).toHaveAttribute('href', '/goals?month=2026-08');
});

test('account-balance drill lands on the filtered authoritative transactions', async ({ page }) => {
  await gotoSeed(page, '/?seed=history&month=2026-08');

  await page.getByRole('link', { name: 'View Checking' }).click();
  await expect(page).toHaveURL(/\/transactions\?accountId=acc-checking&status=cleared/);
  // The seeded rows are authoritative ledger facts.
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
  await expect(page.getByText('Seed history salary').first()).toBeVisible();
  await expect(page.getByText('· filtered').first()).toBeVisible();
});

test('reload persistence: a seeded net worth survives navigating away from the seed URL', async ({ page }) => {
  await gotoSeed(page, '/?seed=history&month=2026-08');
  await expect(page.getByTestId('net-worth')).toHaveText('$36,405.00');

  // Navigate away FROM the seed URL, then reload — the stored value is authoritative.
  await page.goto('/?month=2026-08');
  await waitForReadyState(page);
  await expect(page.getByTestId('net-worth')).toHaveText('$36,405.00');
});

test('keyboard-only chart/table journey updates the active point', async ({ page }) => {
  await gotoSeed(page, '/?seed=history&month=2026-08');

  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible();
  await listbox.focus();
  await expect(listbox).toBeFocused();
  // The exact data-table equivalent is rendered alongside the chart.
  await expect(page.locator('#net-worth-history-table')).toBeVisible();

  // Initially nothing selected.
  await expect(listbox).not.toHaveAttribute('aria-activedescendant', /^option-/);
  await page.keyboard.press('End');
  await expect(listbox).toHaveAttribute('aria-activedescendant', 'option-nw-2026-08');
  await page.keyboard.press('ArrowLeft');
  await expect(listbox).toHaveAttribute('aria-activedescendant', 'option-nw-2026-07');
});

test('compact viewport has no horizontal overflow', async ({ page }) => {
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await gotoSeed(page, '/?seed=history&month=2026-08');
    await expect(page.getByTestId('net-worth')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test('large corpus is a measured smoke with loose sanity only', async ({ page }) => {
  test.setTimeout(120_000);
  const started = Date.now();
  await page.goto('/?seed=large&month=2025-12');
  const appState = await waitForReadyState(page);
  await expect(page.getByTestId('net-worth')).toBeVisible();
  const renderMs = Date.now() - started;

  // Log the measured timings (no invented threshold is asserted).
  console.log(`[large-seed smoke] boot+seed+render to headline = ${renderMs}ms; transactionCount=${appState.transactionCount}`);
  // Loose sanity: a ~10k-row ledger seeded and rendered a real headline.
  expect(appState.transactionCount).toBeGreaterThanOrEqual(9_000);
  await expect(page.locator('#net-worth-history-table')).toBeVisible();
  await expect(page.getByRole('listbox')).toBeVisible();
});
