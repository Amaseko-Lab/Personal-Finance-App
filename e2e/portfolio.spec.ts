import { test, expect } from '@playwright/test';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 16 — portfolio tracking in the production build against the
 * real OPFS Store, using the deterministic `?seed=portfolio` corpus (figures
 * documented in `src/app/store/seed-portfolio.ts`).
 */

test('portfolio figures, market-value net worth and cost-basis gains persist across a reload', async ({ page }) => {
  await page.goto('/investments?seed=portfolio');
  const state = await waitForReadyState(page);
  expect(state.seeded).toBe(true);
  await expect(page.getByTestId('investments-total')).toHaveText('$40,350.00', { timeout: 45_000 });
  // The same value is not repeated as a second "Market value".
  await expect(page.getByTestId('portfolio-market-value')).toHaveCount(0);
  await expect(page.getByTestId('portfolio-net-contributions')).toHaveText('$32,000.00');
  await expect(page.getByTestId('portfolio-gain')).toHaveText('+$8,350.00');
  await expect(page.getByTestId('portfolio-gain-pct')).toContainText('+26.09%');
  await expect(page.getByTestId('portfolio-unrealized')).toHaveText('+$6,650.00');
  await expect(page.getByTestId('market-adjustment')).toHaveText('+$8,350.00');
  await expect(page.getByTestId('market-net-worth')).toHaveText('$79,050.00');
  await expect(page.getByTestId('holding-gain-p-bnd')).toContainText('−$100.00');

  // Leave the seed URL, then reload: the figures come from the persisted Store.
  await page.goto('/investments');
  await waitForReadyState(page);
  await expect(page.getByTestId('market-net-worth')).toHaveText('$79,050.00', { timeout: 45_000 });
  await page.getByText('Contributions, withdrawals and gain').click();
  await expect(page.getByTestId('net-contributions-p-brokerage')).toHaveText('$32,000.00');
  await expect(page.getByTestId('account-gain-p-brokerage')).toHaveText('+$8,350.00');
});
