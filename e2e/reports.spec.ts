import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

/**
 * Stage 14 — Reports beyond the Overview, against the PRODUCTION build and the
 * real OPFS Store, using the deterministic `?seed=reports` corpus (see
 * `src/app/store/state-reporter.ts#seedReports`). Every assertion is an exact
 * financial value read from the rendered report, never a screenshot.
 */

const AUGUST_ROWS = [
  ['Travel (archived)', '$275.00', 'Spending'],
  ['Groceries', '$274.00', 'Spending'],
  ['Dining', '$70.00', 'Spending'],
  ['Home', '$60.00', 'Spending'],
  ['Utilities', '$60.00', 'Spending'],
  ['Uncategorized', '$42.10', 'Spending'],
  ['Electronics', '−$49.99', 'Refund'],
  ['Net spending, all categories', '$731.11', 'Spending'],
];

// A phone shows the board's monthly list instead (see the phone tests below); these charts are its More charts.
for (const width of [768, 1024, 1440]) {
  test(`Reports controls sit below the intro and numeric columns align at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/reports?seed=portfolio');
    await waitForReadyState(page);
    await expect(page.getByTestId('category-trends')).toBeVisible({ timeout: 45_000 });
    // A phone has no intro paragraph; the title is the top of the header there.
    const intro = (await page.locator(width < 768 ? '.reports-header .meridian-page-header__title' : '.reports-header .meridian-page-header__description').boundingBox())!;
    const controls = (await page.getByRole('group', { name: 'Report period' }).boundingBox())!;
    expect(controls.y).toBeGreaterThanOrEqual(intro.y + intro.height);
    const month = (await page.getByRole('group', { name: 'Reports month controls' }).boundingBox())!;
    expect(month.y).toBeGreaterThanOrEqual(intro.y + intro.height);
    // A phone's header centres the title beside the back arrow (approved board), so the controls line up
    // with the header's left edge there; wider screens line them up with the intro.
    const left = width < 768 ? (await page.locator('.reports-header .meridian-page-header').boundingBox())!.x : intro.x;
    expect(month.x).toBe(left);
    const table = page.getByTestId('category-trends');
    const textSize = await table.locator('tbody td').first().evaluate((el) => getComputedStyle(el).fontSize);
    if (width >= 768) expect(await table.locator('caption').evaluate((el) => getComputedStyle(el).fontSize)).toBe(textSize);
    for (const cell of await table.locator('td, thead th:not(:first-child)').all()) {
      expect(await cell.evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');
    }
    expect(await table.locator('tbody th').first().evaluate((el) => getComputedStyle(el).textAlign)).toBe('left');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (width === 375 || width === 1440) {
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    }
    await page.screenshot({ path: test.info().outputPath(`reports-${width}.png`), fullPage: true });
  });
}

test('Reports on a phone follows the board: monthly list, one month report and export, with Extra large text', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-15T10:00:00'));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => localStorage.setItem('meridian.textsize.v1', 'xl'));
  await page.goto('/reports?seed=reports');
  await waitForReadyState(page);
  const august = page.getByRole('list', { name: 'Monthly reports' }).getByRole('button', { name: 'August 2026: kept 81.7%' });
  await expect(august).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('reports-average-kept')).toBeVisible();
  await expect(page.getByText("September's report is ready on 1 October.")).toBeVisible();
  const touchTargets = async (): Promise<void> => {
    for (const control of await page.locator('.phone-reports-screen button, .phone-reports-screen a').all()) {
      if (!(await control.isVisible())) continue;
      // Rounded to 0.01px: Firefox reports a box at a fractional y a hair under its size.
      const box = (await control.boundingBox())!;
      expect(Math.round(box.height * 100) / 100).toBeGreaterThanOrEqual(44);
      expect(Math.round(box.width * 100) / 100).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  };
  await touchTargets();

  await august.click();
  await expect(page.getByRole('heading', { level: 1, name: 'August 2026' })).toBeVisible();
  await expect(page.getByTestId('report-kept')).toHaveText('3,268.89');
  await expect(page.getByTestId('report-in')).toHaveText('4,000');
  await expect(page.getByTestId('report-out')).toHaveText('731.11');
  await expect(page.getByText('81.7% of what came in')).toBeVisible();
  await touchTargets();
  await page.screenshot({ path: test.info().outputPath('reports-phone-report.png'), fullPage: true });

  await page.getByRole('button', { name: 'Export this report' }).click();
  const sheet = page.getByRole('dialog', { name: 'Export report' });
  await expect(sheet.getByRole('button', { name: 'Create file' })).toBeVisible();
  const download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Create file' }).click();
  expect((await download).suggestedFilename()).toBe('Meridian-August-2026.csv');
  await sheet.getByRole('button', { name: 'Done' }).click();

  await page.getByRole('link', { name: 'More charts' }).click();
  await expect(page).toHaveURL(/\/reports\?month=2026-08&view=spending$/);
  await expect(page.getByTestId('report-total')).toHaveText('$731.11');
});

async function mixRows(page: Page): Promise<string[][]> {
  return page.getByTestId('category-mix').locator('tbody tr, tfoot tr').evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll('th, td')].slice(0, 3).map((cell) => cell.textContent ?? '')),
  );
}

test('seeded report shows the exact signed category mix, drills to source transactions, and reproduces after reload', async ({ page }) => {
  await page.goto('/reports?month=2026-08&seed=reports');
  const seeded = await waitForReadyState(page);
  expect(seeded.seeded).toBe(true);
  expect(seeded.transactionCount).toBe(18);

  await expect(page.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Spending by category · August 2026' })).toBeVisible();
  await expect(page.getByTestId('report-total')).toHaveText('$731.11');
  expect(await mixRows(page)).toEqual(AUGUST_ROWS);

  // Drill: Groceries → its three cleared contributions (split allocation included),
  // never the pending row or the adjacent-month rows.
  await page.getByRole('button', { name: 'View transactions for Groceries' }).click();
  const groceries = page.getByRole('region', { name: 'Transactions behind Groceries for August 2026' });
  await expect(groceries.getByTestId('drill-total')).toHaveText('$274.00');
  const groceryItems = groceries.getByTestId('drill-item');
  await expect(groceryItems).toHaveCount(3);
  await expect(groceryItems.nth(0)).toContainText('Seed reports month-end groceries');
  await expect(groceryItems.nth(0)).toContainText('+$0.55');
  await expect(groceryItems.nth(1)).toContainText('Seed reports warehouse split');
  await expect(groceryItems.nth(1)).toContainText('split allocation');
  await expect(groceryItems.nth(1)).toContainText('+$150.00');
  await expect(groceryItems.nth(2)).toContainText('Seed reports groceries');
  await expect(groceryItems.nth(2)).toContainText('+$123.45');
  await expect(groceries).toContainText('Together they add up exactly to the net spending above.');
  await expect(groceries).not.toContainText('Seed reports pending groceries');
  await expect(groceries).not.toContainText('Seed reports september groceries');

  // Drill: Uncategorized and the archived Travel category (charge + refund net to 275.00).
  await page.getByRole('button', { name: 'View transactions for Uncategorized' }).click();
  const uncategorized = page.getByRole('region', { name: 'Transactions behind Uncategorized for August 2026' });
  await expect(uncategorized.getByTestId('drill-item')).toHaveCount(1);
  await expect(uncategorized.getByTestId('drill-item')).toContainText('+$42.10');

  await page.getByRole('button', { name: 'View transactions for Travel' }).click();
  const travel = page.getByRole('region', { name: 'Transactions behind Travel for August 2026' });
  await expect(travel.getByTestId('drill-total')).toHaveText('$275.00');
  await expect(travel.getByTestId('drill-item')).toHaveCount(2);
  // Charge +300.00 and refund −25.00 add up to the $275.00 row.
  await expect(travel.getByTestId('drill-item').filter({ hasText: 'Seed reports flight refund' })).toContainText('−$25.00');
  await expect(travel).toContainText('+$300.00');

  // Spending over time: exact values, honest zeros, the selected month pressed.
  const trend = page.getByRole('list', { name: /Net spending by month/ });
  await expect(trend.getByRole('button')).toHaveCount(12);
  await expect(page.getByTestId('trend-2026-08')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('trend-2026-08')).toHaveAttribute('aria-label', 'Aug 2026, net spending $731.11');
  await expect(page.getByTestId('trend-2026-07')).toHaveAttribute('aria-label', 'Jul 2026, net spending $82.99');
  await expect(page.getByTestId('trend-2026-03')).toHaveAttribute('aria-label', 'Mar 2026, net spending $10.01');
  await expect(page.getByTestId('trend-2026-05')).toHaveAttribute('aria-label', 'May 2026, net spending $0.00');

  // Reload WITHOUT the seed param: the same report is re-derived from OPFS.
  await page.goto('/reports?month=2026-08');
  const reloaded = await waitForReadyState(page);
  expect(reloaded.seeded).toBe(false);
  expect(reloaded.transactionCount).toBe(18);
  await expect(page.getByTestId('report-total')).toHaveText('$731.11');
  expect(await mixRows(page)).toEqual(AUGUST_ROWS);

  // Selecting a period re-derives the category mix for that month.
  await page.getByTestId('trend-2026-07').click();
  await expect(page).toHaveURL(/\/reports\?month=2026-07$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Spending by category · July 2026' })).toBeVisible();
  expect(await mixRows(page)).toEqual([
    ['Electronics', '$49.99', 'Spending'],
    ['Dining', '$33.00', 'Spending'],
    ['Net spending, all categories', '$82.99', 'Spending'],
  ]);

  // Period drill: the locked /transactions contract lists exactly August's cleared expenses.
  // The 12-month window ends at the selected month, so August is reached via Next.
  await expect(page.getByTestId('trend-2026-08')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page).toHaveURL(/\/reports\?month=2026-08$/);
  await expect(page.getByTestId('report-total')).toHaveText('$731.11');
  await page.getByTestId('month-transactions-link').click();
  await expect(page).toHaveURL(/\/transactions\?kinds=expense&status=cleared&from=2026-08-01&to=2026-08-31$/);
  await waitForReadyState(page);
  await expect(page.locator('.txn-pagination__summary')).toContainText('9 records');
  await expect(page.getByText('Seed reports pending groceries')).toHaveCount(0);
  await expect(page.getByText('Seed reports transfer')).toHaveCount(0);
});

test('Reports is reachable from the Overview and the sidebar, and agrees with Overview spending', async ({ page }) => {
  await page.goto('/?month=2026-08&seed=reports');
  await waitForReadyState(page);
  await expect(page.getByTestId('flow-spending')).toHaveText('$731.11');

  await page.getByRole('link', { name: 'Open the spending report for August 2026' }).click();
  await expect(page).toHaveURL(/\/reports\?month=2026-08$/);
  await expect(page.getByTestId('report-total')).toHaveText('$731.11');

  // Primary navigation is unchanged at five items; Reports lives in the secondary list.
  const primary = page.getByRole('complementary', { name: 'Primary' }).getByRole('navigation', { name: 'Primary navigation' });
  await expect(primary.getByRole('link')).toHaveCount(5);
  await page.goto('/transactions');
  await waitForReadyState(page);
  await page.getByRole('navigation', { name: 'Secondary navigation' }).getByRole('link', { name: 'Reports' }).click();
  // The bare link gets the selected month written back, so a reload reproduces the view.
  await expect(page).toHaveURL(/\/reports\?month=\d{4}-\d{2}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible();
});

test('reports stay within a compact viewport with no horizontal overflow', async ({ page }) => {
  // At phone widths these charts open from a report's More charts link, which names the view.
  await page.goto('/reports?month=2026-08&seed=reports&view=spending');
  await waitForReadyState(page);
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByTestId('report-total')).toHaveText('$731.11');
    await page.getByRole('button', { name: 'View transactions for Groceries' }).click();
    await expect(page.getByTestId('reports-drill')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'View transactions for Groceries' }).click();
  }
});
