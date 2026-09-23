import { test, expect } from '@playwright/test';
import { waitForReadyState } from './helpers';

/**
 * Stage 10 Net Worth journey — production build + real OPFS (Chromium only).
 *
 * Uses the deterministic `?seed=history` corpus. The chart's 24-month series
 * runs 2024-09..2026-08; index 12 is Sep 2025, whose period account deltas are
 * (derived from the seeded rows, see state-reporter.ts):
 *   checking +$2,700.00, savings +$0.00, credit −$80.00, old $0.00.
 * 2025-09 is the month with a transfer pair + refund (Aug 2025) behind it and
 * a salary/groceries/split/credit-charge set inside it.
 */

test('historical point selection reveals period deltas and drills into the authoritative transactions', { tag: '@cross-browser' }, async ({ page }) => {
  await page.goto('/net-worth?seed=history&month=2026-08');
  await waitForReadyState(page);

  await expect(page.getByRole('heading', { level: 1, name: 'Net worth' })).toBeVisible();
  await expect(page.getByTestId('net-worth')).toHaveText('$36,405.00');
  // Sparse history is honestly explained (earliest fact is May 2025).
  await expect(page.getByText(/History is meaningful only from/)).toBeVisible();
  await expect(page.getByText('May 1, 2025')).toBeVisible();

  // Keyboard-only selection: Home (2024-09) then ArrowRight ×12 → Sep 2025.
  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible();
  await listbox.focus();
  await page.keyboard.press('Home');
  await expect(listbox).toHaveAttribute('aria-activedescendant', 'option-nw-2024-09');
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('ArrowRight');
  }
  await expect(listbox).toHaveAttribute('aria-activedescendant', 'option-nw-2025-09');

  const panel = page.getByTestId('deltas-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Sep 2025')).toBeVisible();
  // Period account deltas, signed; archived account included and marked.
  await expect(panel.getByText('+$2,700.00')).toBeVisible();
  await expect(panel.getByText('+$0.00').first()).toBeVisible();
  await expect(panel.getByText('−$80.00').first()).toBeVisible();
  await expect(panel.getByText('Archived', { exact: true })).toBeVisible();

  // Drill: checking in Sep 2025 → the month's authoritative rows.
  await panel.getByRole('link', { name: 'View Checking' }).click();
  await expect(page).toHaveURL(/\/transactions\?accountId=acc-checking&status=cleared&from=2025-09-01&to=2025-09-30/);
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
  await expect(page.getByText('Seed history salary').first()).toBeVisible();
  // Dropdown shows the exact period.
  await expect(page.getByText('· filtered').first()).toBeVisible();
});

test('net worth month control is reflected in the URL', async ({ page }) => {
  await page.goto('/net-worth?seed=history&month=2026-08');
  await waitForReadyState(page);
  await expect(page).toHaveURL(/month=2026-08/);
  await expect(page.getByText('August 2026', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page).toHaveURL(/month=2026-09/);
  await expect(page.getByText('September 2026', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page).toHaveURL(/month=2026-08/);
  await expect(page.getByText('August 2026', { exact: true })).toBeVisible();
});