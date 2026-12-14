import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { settled, waitForReadyState } from './helpers';

test.use({ viewport: { width: 375, height: 812 } });

for (const extraLarge of [false, true]) {
  test(`upcoming bills page, as on the approved board${extraLarge ? ' at Extra large text' : ''}`, async ({ page }) => {
    if (extraLarge) await page.addInitScript(() => localStorage.setItem('meridian.textsize.v1', 'xl'));
    await page.goto('/bills?seed=portfolio');
    await waitForReadyState(page);
    await expect(page.getByRole('heading', { name: 'Upcoming bills', level: 1 })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/');
    await expect(page.getByRole('region', { name: 'Still to pay in the next 30 days' })).toBeVisible();
    await page.getByRole('button', { name: 'Paid', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Paid', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
    expect(audit.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });
}
