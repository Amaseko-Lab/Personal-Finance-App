import { test, expect } from '@playwright/test';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 18 — the assistant in the production build on the
 * deterministic `?seed=portfolio` corpus. The built-in assistant must answer
 * from local data without any network request to a model provider.
 */

test('the built-in assistant answers from local data and links to the source page', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (request) => {
    if (/anthropic\.com/.test(request.url())) external.push(request.url());
  });
  // The assistant answers for the current month; pin it inside the corpus
  // (2025-10 … 2026-09) so the budget figures do not depend on today's date.
  await page.clock.setFixedTime(new Date('2026-09-20T12:00:00'));
  await page.goto('/assistant?seed=portfolio');
  const state = await waitForReadyState(page);
  expect(state.seeded).toBe(true);

  await page.getByRole('group', { name: 'Suggested questions' }).getByRole('button', { name: 'Am I on budget?' }).click({ timeout: 45_000 });
  const answer = page.getByRole('article', { name: 'Answer from Built-in (on this device)' });
  await expect(answer).toContainText('Over budget: Dining by $50.00.');

  await page.getByLabel('Your question').fill('How are my investments doing?');
  await page.getByLabel('Your question').press('Enter');
  await expect(page.getByRole('article').last()).toContainText('the gain is +$8,350.00 (+26.09%)');

  await page.getByRole('article').first().getByTestId('fact-budget-remaining').getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/budget\?month=/);
  expect(external).toEqual([]);
});

test('the assistant is reachable from the navigation and fits a phone-width viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/assistant?seed=portfolio');
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Ask about your money' })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'How am I doing this month?' }).click();
  await expect(page.getByRole('article')).toContainText('Income $');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
