import { test, expect } from '@playwright/test';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 15 — the Plan workspace in the production build against the
 * real OPFS Store, using the deterministic `?seed=portfolio` corpus. The
 * starting point is the market-value net worth ($79,050.00) and the trailing
 * surplus is +$3,000.00 a month whatever today's month is.
 */

test('a plan saves, re-projects on edit, persists across a reload, and compares with a copy', async ({ page }) => {
  await page.goto('/plan?seed=portfolio');
  const state = await waitForReadyState(page);
  expect(state.seeded).toBe(true);
  await expect(page.getByTestId('plan-start')).toContainText('$79,050.00', { timeout: 45_000 });
  await expect(page.getByTestId('plan-surplus')).toContainText('+$3,000.00');
  await expect(page.getByText(/Default assumptions \(not saved\)/)).toBeVisible();

  await page.getByRole('button', { name: 'Save as my plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plan saved.' })).toBeVisible();

  const finalNetWorth = page.getByTestId('plan-final-net-worth');
  const before = await finalNetWorth.textContent();
  const input = page.getByLabel('Investment return (%/yr)');
  await input.fill('8');
  await expect(finalNetWorth).not.toHaveText(before ?? '');
  const edited = await finalNetWorth.textContent();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Scenario saved.' })).toBeVisible();

  // Leave the seed URL, then reload: the plan comes from the persisted Store.
  await page.goto('/plan');
  await waitForReadyState(page);
  await expect(page.getByLabel('Investment return (%/yr)')).toHaveValue('8', { timeout: 45_000 });
  await expect(page.getByTestId('plan-final-net-worth')).toHaveText(edited ?? '');

  await page.getByRole('button', { name: 'Duplicate' }).click();
  const compare = page.getByTestId('plan-compare');
  await expect(compare).toBeVisible();
  await expect(compare).toContainText('Base plan (copy)');
});

test('the plan page fits a phone-width viewport without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/plan?seed=portfolio');
  await waitForReadyState(page);
  await expect(page.getByTestId('plan-start')).toContainText('$79,050.00', { timeout: 45_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
