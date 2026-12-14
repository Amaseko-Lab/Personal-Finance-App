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
  // with Overview naming it by the same readable ID that Budget shows.
  await expect(page.getByRole('list', { name: 'Top spending categories' }).getByRole('link').first()).toHaveAttribute('href', /category=dining/);
  const legend = composition.locator('li').first();
  await expect(legend.locator('.meridian-composition__label')).toHaveText('dining');
  await expect(legend.locator('.meridian-composition__value')).toHaveText('$300.00');
  const color = await legend.locator('.meridian-composition__swatch').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(color).not.toBe('rgba(0, 0, 0, 0)');
  await expect(composition.locator('.meridian-composition__segment').first()).toHaveCSS('background-color', color);
  await page.goto('/budget');
  await waitForReadyState(page);
  await pickMonth(page, 'budget-month', '2026-08');
  const row = page.locator('tbody tr').filter({ hasText: 'Dining' });
  await expect(row.locator('.meridian-budget__category')).toHaveText('Dining');
  await expect(row.locator('.meridian-category-chip__dot')).toHaveCSS('background-color', color);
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
  await expect(page.getByText('Welcome to Meridian')).toHaveCount(0);
});

test('empty new-user overview explains the next action (add a first account)', async ({ page }) => {
  await gotoSeed(page, '/');
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Welcome to Meridian')).toBeVisible();
  const cta = page.getByRole('link', { name: 'Set up an account' });
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute('href', '/transactions?setup=account');
});

test('seeded overview shows exact net worth, balances, flow and pulses with the selected month', async ({ page }) => {
  await gotoSeed(page, '/?seed=history&month=2026-08');

  await expect(page.getByText('August 2026', { exact: true })).toBeVisible();
  // Net-worthy headline + explicit as-of date.
  await expect(page.getByTestId('net-worth')).toHaveText('$36,405.00');
  await expect(page.getByText('As of Aug 31, 2026 · USD')).toBeVisible();

  // Account balances: the current balance, and the cleared one only where it differs (never conflated).
  await expect(page.getByTestId('balance-current-acc-checking')).toHaveText('$33,050.00');
  await expect(page.getByTestId('balance-cleared-acc-checking')).toHaveText('$33,175.00');
  await expect(page.getByTestId('balance-cleared-acc-checking')).toBeVisible();
  await expect(page.getByTestId('balance-current-acc-savings')).toHaveText('$2,800.00');
  await expect(page.getByTestId('balance-cleared-acc-savings')).toHaveCount(0);
  await expect(page.getByTestId('balance-current-acc-cc')).toHaveText('−$70.00');
  await expect(page.getByTestId('balance-cleared-acc-cc')).toHaveCount(0);
  // The archived account is marked and keeps its retained balance.
  await expect(page.getByText('Archived', { exact: true })).toBeVisible();
  await expect(page.getByTestId('balance-current-acc-old')).toHaveText('$500.00');
  await expect(page.getByTestId('balance-cleared-acc-old')).toHaveCount(0);

  // Current-month flow.
  await expect(page.getByTestId('flow-income')).toHaveText('$3,000.00');
  await expect(page.getByTestId('flow-spending')).toHaveText('$650.00');
  await expect(page.getByTestId('flow-ordinary-net')).toHaveText('$2,350.00');

  // Budget pulse.
  await expect(page.getByTestId('budget-assigned')).toHaveText('$450.00');
  await expect(page.getByTestId('budget-spent')).toHaveText('$650.00');
  await expect(page.getByTestId('budget-remaining')).toHaveText('−$200.00');
  await expect(page.getByTestId('budget-overspent-count')).toHaveText('2 overspent');

  // Goal & availability pulse (signed value never hidden).
  await expect(page.getByTestId('available-to-budget')).toHaveText('$35,675.00');
  await expect(page.getByTestId('available-capacity')).toHaveText('$35,675.00');

  // Budget / goal pulse links retain the selected month.
  await expect(page.getByRole('link', { name: 'Open budget', exact: true })).toHaveAttribute('href', '/budget?month=2026-08');
  await expect(page.getByRole('link', { name: 'Open goals', exact: true })).toHaveAttribute('href', '/goals?month=2026-08');
});

test('account-balance drill lands on the filtered authoritative transactions', async ({ page }) => {
  await gotoSeed(page, '/?seed=history&month=2026-08');

  // The whole account row is the drill link; its name says what it opens.
  await page.getByRole('link', { name: /^Checking .*, view cleared transactions$/ }).click();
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
  // Chart view: the exact data table is in the accessibility tree (visually hidden), once.
  await expect(page.locator('#net-worth-history-table')).toHaveCount(1);
  await expect(page.locator('#net-worth-history-table').locator('xpath=ancestor::*[contains(@class, "meridian-chart__sr-only")]')).toHaveCount(1);

  // Initially nothing selected.
  await expect(listbox).not.toHaveAttribute('aria-activedescendant', /^option-/);
  await page.keyboard.press('End');
  await expect(listbox).toHaveAttribute('aria-activedescendant', 'option-nw-2026-08');
  await page.keyboard.press('ArrowLeft');
  await expect(listbox).toHaveAttribute('aria-activedescendant', 'option-nw-2026-07');

  // Table view by keyboard: the table shows and the chart goes, never both on screen.
  const tableButton = page.getByRole('group', { name: 'Show the net-worth history as' }).getByRole('button', { name: 'Table' });
  await tableButton.focus();
  await page.keyboard.press('Enter');
  await expect(tableButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#net-worth-history-table')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Net worth over time, exact values' })).toBeVisible();
  await expect(listbox).toBeHidden();
  await expect(page.getByRole('img', { name: 'Net worth over time' })).toBeHidden();
});

test('chart table headers align with their columns at desktop and 375px', async ({ page }) => {
  await gotoSeed(page, '/?seed=history&month=2026-08');
  // At phone widths Overview uses MobileHome; the shared chart remains on Net Worth.
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    if (width === 375) {
      await page.goto('/net-worth?month=2026-08');
      await waitForReadyState(page);
    }
    if (width === 1280) await page.getByRole('button', { name: 'Table', exact: true }).click();
    const table = width === 1280 ? page.locator('#net-worth-history-table') : page.locator('table.meridian-chart__table').first();
    await expect(table).toBeVisible();
    const headers = table.locator('thead th');
    expect(await headers.count()).toBeGreaterThan(1);
    for (const header of await headers.all()) {
      await expect(header).toHaveAttribute('scope', 'col');
      const numeric = await header.evaluate((el) => el.classList.contains('meridian-chart__cell--numeric'));
      await expect(header).toHaveCSS('text-align', numeric ? 'right' : 'left');
    }
    for (const cell of await table.locator('tbody .meridian-chart__cell--numeric').all()) {
      await expect(cell).toHaveCSS('text-align', 'right');
    }
    await expect(table.locator('tbody th').first()).toHaveAttribute('scope', 'row');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});

for (const width of [1280, 375]) {
  test(`Budget and Goals share the selected month at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await gotoSeed(page, '/budget?seed=history&month=2026-08');
    const assertMonth = async (label: string) => {
      await expect(page.getByRole('button', { name: `Choose month, ${label}` })).toBeVisible();
      // The shell has no figure rail (design round 4); the month button carries the shared month.
      await expect(page.getByRole('group', { name: 'Key figures' })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    };
    const navigate = async (name: string) => {
      if (width === 375) {
        await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'More', exact: true }).click();
        await page.getByRole('navigation', { name: 'More destinations' }).getByRole('link', { name, exact: true }).click();
      } else {
        await page.locator('.meridian-sidebar').getByRole('link', { name, exact: true }).click();
      }
    };
    await assertMonth('August 2026');
    await page.getByRole('button', { name: 'Next month', exact: true }).click();
    await assertMonth('September 2026');
    await pickMonth(page, 'budget-month', '2026-07');
    await assertMonth('July 2026');
    await navigate('Goals');
    if (width === 375) {
      // Goals on a phone has no month row (approved board); Budget keeps the month on the way back.
      await expect(page.getByRole('group', { name: /month controls/ })).toHaveCount(0);
      await navigate('Budget');
      await assertMonth('July 2026');
      return;
    }
    await assertMonth('July 2026');
    await page.getByRole('button', { name: 'Previous month', exact: true }).click();
    await assertMonth('June 2026');
    await navigate('Budget');
    await assertMonth('June 2026');
  });
}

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
  await expect(page.locator('#net-worth-history-table')).toHaveCount(1);
  await expect(page.getByRole('listbox')).toBeVisible();
});
