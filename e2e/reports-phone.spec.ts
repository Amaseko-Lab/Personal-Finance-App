import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

/**
 * Design audit 2026-11-18 (A04, A05, A16): Reports at 375px on the
 * deterministic `?seed=reports` corpus. Cash flow month targets must pass axe
 * target-size, and the Spending caption must not be squeezed into a narrow
 * column.
 */

async function openPhone(page: Page, view: string): Promise<void> {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/reports?month=2026-08&seed=reports&view=${view}&period=12m`);
  await waitForReadyState(page);
}

test('Cash flow at 375px passes axe target-size and offers full-size month buttons', async ({ page }) => {
  await openPhone(page, 'cashflow');
  await expect(page.getByTestId('cashflow-income')).toBeVisible({ timeout: 45_000 });
  const results = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
  const nodes = results.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')));
  expect(nodes, 'target-size violations').toEqual([]);

  const group = page.getByRole('group', { name: 'Choose a month' });
  const months = group.getByRole('button');
  expect(await months.count()).toBeGreaterThan(1);
  for (const box of await months.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
  }
  await group.getByRole('button', { name: /Jul 2026/ }).click();
  await expect(page).toHaveURL(/month=2026-07/);
});

test('Spending at 375px keeps the table caption full width and shows one category list', async ({ page }) => {
  await openPhone(page, 'spending');
  const table = page.getByTestId('category-mix');
  await expect(table).toBeVisible({ timeout: 45_000 });
  const caption = await table.locator('caption').evaluate((el) => el.getBoundingClientRect().toJSON());
  const tableBox = await table.evaluate((el) => el.getBoundingClientRect().toJSON());
  expect(caption.width).toBeGreaterThan(tableBox.width * 0.9);
  expect(caption.height).toBeLessThan(80);
  // The share legend is behind a disclosure, so only one category list is open.
  await expect(page.locator('.meridian-composition__legend')).toBeHidden();
});
