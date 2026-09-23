import { test, expect } from '@playwright/test';
import { waitForReadyState } from './helpers';

test.describe('savings goals', () => {
  test('creates a goal, records a signed contribution, and reloads it from the production Store', { tag: '@cross-browser' }, async ({ page }) => {
    await page.goto('/goals?seed=1');
    await waitForReadyState(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
    await page.locator('#goals-month').fill('2026-08');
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
    await expect(page.getByText('not automatically linked to ledger transactions')).toBeVisible();
    await expect(page.getByTestId('available-to-budget')).toHaveText(/\+\$4,750\.00/);

    await page.goto('/goals');
    await waitForReadyState(page);
    const reloadedGoalCard = page.getByRole('article', { name: 'Emergency reserve' });
    await expect(reloadedGoalCard).toBeVisible();
    await expect(reloadedGoalCard.getByRole('listitem').getByText('+$250.00')).toBeVisible();
    await expect(reloadedGoalCard.getByText('Saved')).toBeVisible();
  });

  test('keeps signed availability visible and explains a negative planning result', async ({ page }) => {
    await page.goto('/goals?seed=1');
    await waitForReadyState(page);
    await page.locator('#goals-month').fill('2026-08');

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
    await expect(page.getByRole('status')).toContainText('Reservations exceed cleared liquid funds');
    const capacity = page.locator('.goals-summary__metric').filter({ hasText: 'Available capacity' });
    await expect(capacity.getByText('Available capacity', { exact: true })).toBeVisible();
    await expect(capacity.getByText('$0.00', { exact: true })).toBeVisible();
  });
});
