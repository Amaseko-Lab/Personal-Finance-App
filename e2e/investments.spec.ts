import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

for (const width of [375, 768, 1024, 1440]) {
  test(`seeded investments disclosure and unclipped actions at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/investments?seed=portfolio');
    await waitForReadyState(page);
    await expect(page.getByTestId('investments-total')).toBeVisible({ timeout: 45_000 });
    const disclosure = page.locator('details').filter({ has: page.locator('summary', { hasText: 'How this is calculated' }) });
    await expect(disclosure).not.toHaveAttribute('open');
    await expect(disclosure.getByText(/The market-value view beside it/)).not.toBeVisible();
    // Phone: the net-worth caveat is one tap away.
    if (width < 768) await page.getByRole('button', { name: 'About net worth' }).click();
    await expect(page.getByTestId('investments-net-worth-note')).toBeVisible();
    for (const extraLarge of width === 375 ? [false, true] : [false]) {
      if (extraLarge) await page.evaluate(() => document.documentElement.setAttribute('data-text-size', 'xl'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      for (const account of await page.locator('.investments-account').all()) {
        const card = (await account.boundingBox())!;
        expect(await account.locator('.investments-table-wrap').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        for (const button of await account.locator('.investments-table__actions button').all()) {
          const box = (await button.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(card.x);
          expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          if (width === 375) expect(box.height).toBeGreaterThanOrEqual(48);
        }
      }
      const legend = page.locator('.investments-allocation .meridian-composition__legend').first();
      expect(await legend.locator('li').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
      if (width === 375 || width === 1440) {
        const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(audit.violations).toEqual([]);
      }
    }
    await disclosure.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(disclosure.getByText(/The market-value view beside it/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

/**
 * Stage 15 — investment holdings and manual valuation, production E2E
 * (real build, real OPFS Store).
 *
 * Every financial assertion is an exact string computed from the locked
 * equation (quantity × latest manual price, half-up to the cent). Holdings
 * value is a separate figure: net worth, reports and budget text must be
 * byte-identical before and after holdings exist. The journey navigates away
 * from the `?seed=` URL before any reload so reloads prove persisted state.
 */

const SEED_1_NET_WORTH = '$4,850.00'; // 5000 −150 −1000 checking +1000 savings (pending −70 excluded)

function sidebar(page: Page) {
  return page.getByRole('complementary', { name: 'Primary' });
}

/** Opens one Settings section through the in-app links (each section is its own page). */
async function openSettings(page: Page, section: 'Accounts' | 'Data'): Promise<void> {
  await sidebar(page).getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: new RegExp(`^${section}`) }).click();
  await expect(page.getByRole('heading', { name: section, level: 1 })).toBeVisible();
}

async function openInvestments(page: Page): Promise<void> {
  await sidebar(page).getByRole('link', { name: 'Investments' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Investments' })).toBeVisible();
  // Loaded: the summary, or (with no investment account) the empty state instead of a $0.00 total.
  await expect(page.getByTestId('investments-total').or(page.getByText('No investment accounts yet'))).toBeVisible({ timeout: 45_000 });
}

async function mainText(page: Page, path: string, ready: RegExp): Promise<string> {
  await page.goto(path);
  await expect(page.getByRole('main')).toContainText(ready, { timeout: 45_000 });
  return page.getByRole('main').innerText();
}

function holdingRow(page: Page, name: string) {
  return page.getByRole('row', { name: new RegExp(name) });
}

async function addHolding(page: Page, name: string, symbol: string, quantity: string): Promise<void> {
  const form = page.getByRole('form', { name: 'Add a holding to Brokerage' });
  if (!(await form.isVisible())) await page.getByRole('button', { name: 'Add holding', exact: true }).click();
  await form.getByLabel('Holding name').fill(name);
  await form.getByLabel('Symbol (optional)').fill(symbol);
  await form.getByLabel('Quantity').fill(quantity);
  await form.getByRole('button', { name: 'Add holding' }).click();
  await expect(holdingRow(page, name)).toBeVisible();
}

/** The page shows dates for people: `2026-09-02` → "Sep 2, 2026". */
function humanDate(iso: string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [year, month, day] = iso.split('-');
  return `${months[Number(month) - 1]} ${Number(day)}, ${year}`;
}

async function savePrice(page: Page, name: string, date: string, price: string): Promise<void> {
  const panel = page.getByRole('region', { name: `Prices for ${name}` });
  if (!(await panel.isVisible())) await page.getByRole('button', { name: `Prices for ${name}` }).click();
  const form = page.getByRole('form', { name: `Record a price for ${name}` });
  await form.getByLabel('Price date').fill(date);
  await form.getByLabel(/Price per unit/).fill(price);
  await form.getByRole('button', { name: 'Save price' }).click();
  await expect(page.getByText(`Price for ${name} on ${humanDate(date)} saved.`, { exact: true })).toBeVisible();
}

test('holdings, manual prices and exact valuation persist, revalue, back up and restore without touching net worth', async ({ page }) => {
  test.setTimeout(180_000);

  // 1. A known ledger plus an (empty) investment account created in Settings.
  await page.goto('/?seed=1');
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });
  await openSettings(page, 'Accounts'); // leaves the seed URL
  await page.getByLabel('Account name').fill('Brokerage');
  await page.getByLabel('Type').selectOption('investment');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Account created.', { exact: true })).toBeVisible();

  // 2. Snapshot the unrelated surfaces before any holding or price exists.
  const reportsBefore = await mainText(page, '/reports?month=2026-08', /Spending by category/);
  const budgetBefore = await mainText(page, '/budget', /No budget categories yet/);
  const transactionsBefore = await mainText(page, '/transactions', /Seed salary/);
  await page.goto('/');
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });

  // 3. Investments: the account is present with its separate ledger balance.
  await openInvestments(page);
  const brokerage = page.getByRole('region', { name: /^Brokerage/ });
  await expect(brokerage.getByText('No holdings in this account yet.')).toBeVisible();
  await expect(page.getByTestId('investments-net-worth-note')).toContainText('not included in net worth');

  // 4. A fractional holding with a fractional manual price:
  //    1.5 × 123.456789 = 185.1851835 → $185.19.
  await addHolding(page, 'Total market', 'VTI', '1.5');
  await expect(holdingRow(page, 'Total market')).toContainText('No price');
  await savePrice(page, 'Total market', '2026-09-02', '123.456789');
  await expect(holdingRow(page, 'Total market')).toContainText('$123.456789');
  await expect(holdingRow(page, 'Total market')).toContainText('as of Sep 2, 2026');
  await expect(holdingRow(page, 'Total market')).toContainText('$185.19');
  await expect(page.getByTestId('investments-total')).toHaveText('$185.19');

  // 5. Reload: holding, price and valuation persisted in OPFS.
  await expect(page).toHaveURL(/\/investments$/);
  await page.reload();
  await expect(page.getByTestId('investments-total')).toHaveText('$185.19', { timeout: 45_000 });
  await expect(holdingRow(page, 'Total market')).toContainText('1.5');
  await expect(holdingRow(page, 'Total market')).toContainText('as of Sep 2, 2026');

  // 6. Replace the same-date price (1.5 × 130 = $195.00); an older price does not become current.
  await savePrice(page, 'Total market', '2026-09-02', '130');
  await expect(holdingRow(page, 'Total market')).toContainText('$195.00');
  await savePrice(page, 'Total market', '2026-09-01', '1000');
  await expect(holdingRow(page, 'Total market')).toContainText('$195.00');
  await expect(page.getByRole('list', { name: 'Price history for Total market' }).getByRole('listitem')).toHaveCount(2);

  // 7. A second, 8-decimal holding: 0.12345678 × 98.7654 = 12.19325... → $12.19; total $207.19.
  await addHolding(page, 'Small fund', '', '0.12345678');
  await savePrice(page, 'Small fund', '2026-09-02', '98.7654');
  await expect(holdingRow(page, 'Small fund')).toContainText('$12.19');
  await expect(page.getByTestId('holdings-value-' + (await brokerageId(page)))).toHaveText('$207.19');
  await expect(page.getByTestId('investments-total')).toHaveText('$207.19');

  // 8. Net worth, reports, budget and the ledger are unchanged (holdings value is not in net worth).
  await sidebar(page).getByRole('link', { name: 'Overview' }).click();
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });
  await expect(page.getByRole('link', { name: /Investment holdings/ })).toHaveAttribute('href', '/investments');
  expect(await mainText(page, '/reports?month=2026-08', /Spending by category/)).toBe(reportsBefore);
  expect(await mainText(page, '/budget', /No budget categories yet/)).toBe(budgetBefore);
  expect(await mainText(page, '/transactions', /Seed salary/)).toBe(transactionsBefore);

  // 9. Back up (format 3), wipe the dataset, restore, and recover exact holdings and value.
  await page.goto('/settings/data');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const backupPath = await (await downloadPromise).path();
  expect(backupPath).not.toBeNull();

  await page.goto('/?seed=1'); // resets to the seed ledger: no investment account, no holdings
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });
  await openInvestments(page);
  await expect(page.getByText('No investment accounts yet')).toBeVisible();
  await expect(page.getByTestId('investments-total')).toHaveCount(0);

  await openSettings(page, 'Data');
  await page.getByLabel('Choose a backup file').setInputFiles(backupPath!);
  await expect(page.getByRole('heading', { name: 'What is in this backup' })).toBeVisible();
  const summary = page.locator('dl').filter({ hasText: 'Investment holdings' });
  await expect(summary.getByText('Investment holdings').locator('xpath=following-sibling::dd[1]')).toHaveText('2');
  await expect(summary.getByText('Holding prices').locator('xpath=following-sibling::dd[1]')).toHaveText('3');
  await expect(summary.getByText('Format version').locator('xpath=following-sibling::dd[1]')).toHaveText('7'); // current format (schema 11: notes and receipt photos)
  await page.getByLabel('Type REPLACE to confirm').fill('REPLACE');
  await page.getByRole('button', { name: 'Replace my data' }).click();
  await expect(page.getByText(/Backup restored/)).toBeVisible({ timeout: 45_000 });

  await openInvestments(page);
  await expect(page.getByTestId('investments-total')).toHaveText('$207.19');
  await expect(holdingRow(page, 'Total market')).toContainText('$195.00');
  await expect(holdingRow(page, 'Small fund')).toContainText('$12.19');
  await page.reload();
  await expect(page.getByTestId('investments-total')).toHaveText('$207.19', { timeout: 45_000 });
  await sidebar(page).getByRole('link', { name: 'Overview' }).click();
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });
});

test('the investments page stacks without horizontal overflow at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=1');
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });
  await page.goto('/settings/accounts');
  // Phone: the form opens from +.
  await page.getByRole('button', { name: 'Add account' }).click();
  await page.getByLabel('Account name').fill('Brokerage');
  await page.getByLabel('Type').selectOption('investment');
  await page.getByRole('main').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Account created.', { exact: true })).toBeVisible();

  // Phone destinations live on the More page, where Investments is called Portfolio (Meridian phone redesign).
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'More', exact: true }).click();
  await page.getByRole('navigation', { name: 'More destinations' }).getByRole('link', { name: 'Portfolio' }).click();
  await expect(page.getByTestId('investments-total')).toBeVisible({ timeout: 45_000 });
  await addHolding(page, 'A holding with a fairly long descriptive name', 'LONGSYM', '12345.12345678');
  await savePrice(page, 'A holding with a fairly long descriptive name', '2026-09-02', '1234.567891');
  // 12345.12345678 × 1234.567891 = 15,240,893.0252... → $15,240,893.03
  await expect(holdingRow(page, 'A holding with a fairly long')).toContainText('$15,240,893.03');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

/** The Brokerage account id (random, created through the UI), read from its ledger-balance test id. */
async function brokerageId(page: Page): Promise<string> {
  const testId = await page
    .getByRole('region', { name: /^Brokerage/ })
    .locator('[data-testid^="ledger-balance-"]')
    .getAttribute('data-testid');
  return testId!.slice('ledger-balance-'.length);
}
