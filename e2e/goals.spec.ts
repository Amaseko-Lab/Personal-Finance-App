import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { pickMonth, waitForReadyState } from './helpers';

for (const width of [375, 768, 1024, 1440]) {
  test(`seeded goals disclosure, meters and layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/goals?seed=portfolio');
    await waitForReadyState(page);
    const cards = page.getByRole('article');
    await expect(cards.first()).toBeVisible();
    // One disclosure on a phone (inputs and calculation together), the calculation disclosure on wider screens.
    const disclosure = page.locator(width < 768 ? '.goals-summary details.phone-more' : '.goals-summary details.goals-summary__details');
    await expect(disclosure).not.toHaveAttribute('open');
    await expect(disclosure.getByText('Active accounts only.', { exact: false })).not.toBeVisible();
    await expect(cards.first().getByRole('progressbar')).toHaveAttribute('aria-label', / progress$/);
    await expect(cards.first().getByRole('progressbar')).toHaveAttribute('aria-valuetext', /% saved$/);
    if (width === 768 || width === 1024) {
      const rows = await page.locator('.goals-summary .meridian-readout').evaluateAll((tiles) => {
        const counts: Record<number, number> = {};
        for (const tile of tiles) {
          const top = Math.round(tile.getBoundingClientRect().top);
          counts[top] = (counts[top] ?? 0) + 1;
        }
        return Object.values(counts);
      });
      expect(rows).toEqual([3, 2]);
    }
    if (width === 1440) {
      const first = await cards.first().boundingBox();
      expect(first!.y).toBeLessThan(900);
      expect((await cards.first().getByRole('heading', { level: 2 }).boundingBox())!.y).toBeLessThan(900);
    }
    for (const extraLarge of width === 375 ? [false, true] : [false]) {
      if (extraLarge) await page.evaluate(() => document.documentElement.setAttribute('data-text-size', 'xl'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      if (width === 375 || width === 1440) {
        const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(audit.violations).toEqual([]);
      }
      if (width === 375) {
        for (const button of await cards.first().locator('.goal-card__actions button').all()) {
          expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
        }
      }
    }
    await disclosure.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(disclosure.getByText(width < 768 ? 'Cleared checking, savings and cash' : 'Active accounts only.', { exact: width < 768 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test.describe('savings goals', () => {
  test('creates a goal, records a signed contribution, and reloads it from the production Store', async ({ page }) => {
    await page.goto('/goals?seed=1');
    await waitForReadyState(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
    await pickMonth(page, 'goals-month', '2026-08');
    await expect(page.getByText('August 2026')).toBeVisible();

    await page.getByRole('button', { name: 'New goal' }).click();
    const goalForm = page.getByRole('form', { name: 'Goal form' });
    await goalForm.getByLabel('Goal name').fill('Emergency reserve');
    await goalForm.getByLabel('Target amount').fill('1000.00');
    await goalForm.getByLabel('Target month').fill('2026-12');
    await goalForm.getByRole('button', { name: 'Save goal' }).click();

    const goalCard = page.getByRole('article', { name: 'Emergency reserve' });
    await expect(goalCard).toBeVisible();
    await expect(goalCard.getByText('Deadline: December 2026')).toBeVisible();
    await expect(goalCard.getByText('Contribution history')).toBeVisible();

    await goalCard.getByRole('button', { name: 'Add contribution to Emergency reserve' }).click();
    const contributionForm = page.getByRole('form', { name: 'Contribution for Emergency reserve' });
    await contributionForm.getByLabel('Contribution amount').fill('250.00');
    await contributionForm.getByLabel('Contribution date').fill('2026-08-02');
    await contributionForm.getByRole('button', { name: 'Save contribution' }).click();

    await expect(goalCard.getByRole('listitem').getByText('+$250.00')).toBeVisible();
    await expect(page.getByText('Recording a contribution does not add a transaction.')).toBeVisible();
    await expect(page.getByTestId('available-to-budget')).toHaveText(/\+\$4,750\.00/);

    await page.goto('/goals');
    await waitForReadyState(page);
    const reloadedGoalCard = page.getByRole('article', { name: 'Emergency reserve' });
    await expect(reloadedGoalCard).toBeVisible();
    await expect(reloadedGoalCard.getByRole('listitem').getByText('+$250.00')).toBeVisible();
    await expect(reloadedGoalCard.getByText('$250.00 saved of $1,000.00')).toBeVisible();
  });

  test('keeps signed availability visible and explains a negative planning result', async ({ page }) => {
    await page.goto('/goals?seed=1');
    await waitForReadyState(page);
    await pickMonth(page, 'goals-month', '2026-08');

    await page.getByRole('button', { name: 'New goal' }).click();
    const goalForm = page.getByRole('form', { name: 'Goal form' });
    await goalForm.getByLabel('Goal name').fill('Large reserve');
    await goalForm.getByLabel('Target amount').fill('10000.00');
    await goalForm.getByRole('button', { name: 'Save goal' }).click();

    const goalCard = page.getByRole('article', { name: 'Large reserve' });
    await goalCard.getByRole('button', { name: 'Add contribution to Large reserve' }).click();
    const contributionForm = page.getByRole('form', { name: 'Contribution for Large reserve' });
    await contributionForm.getByLabel('Contribution amount').fill('6000.00');
    await contributionForm.getByLabel('Contribution date').fill('2026-08-03');
    await contributionForm.getByRole('button', { name: 'Save contribution' }).click();

    await expect(page.getByTestId('available-to-budget')).toHaveText(/−\$1,000\.00/);
    await expect(page.getByRole('status')).toContainText('More is set aside than you have.');
    const capacity = page.locator('.meridian-readout').filter({ hasText: 'Available for goals' });
    await expect(capacity.getByText('Available for goals', { exact: true })).toBeVisible();
    await expect(capacity.getByText('$0.00', { exact: true })).toBeVisible();
  });
});
