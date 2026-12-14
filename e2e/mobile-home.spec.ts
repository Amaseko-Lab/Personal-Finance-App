import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { settled, waitForReadyState } from './helpers';

test.use({ viewport: { width: 375, height: 812 } });

for (const extraLarge of [false, true]) {
  test(`phone home matches the redesign board${extraLarge ? ' at Extra large text' : ''}`, async ({ page }) => {
    if (extraLarge) await page.addInitScript(() => localStorage.setItem('meridian.textsize.v1', 'xl'));
    await page.goto('/?seed=portfolio&month=2026-09');
    await waitForReadyState(page);
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible({ timeout: 45_000 });
    for (const name of ['Net worth', 'September 2026', 'Your accounts']) {
      await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
    }
    // As on the approved board: the greeting is the title, and there is no bell and no quick actions.
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening)/);
    await expect(page.getByRole('navigation', { name: 'Quick actions' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Net worth trend, open graph' })).toBeVisible();
    // Measure resting targets after the entrance transform stops moving them
    // through fractional pixels. Keep the full 44px minimum on both axes.
    await settled(page);
    for (const target of [page.getByRole('link', { name: 'Open net worth graph' }), page.getByRole('button', { name: 'Hide balances' }), page.getByRole('link', { name: 'September details' })]) {
      const box = (await target.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    // Account rows keep their names on whole words.
    for (const title of await page.locator('.mobile-home__row-title').all()) {
      const words = (await title.textContent())!.split(' ');
      const lines = await title.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      expect(lines).toBeLessThanOrEqual(words.length);
    }
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('home.png'), fullPage: true });
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
    expect(audit.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    // The eye hides every balance on Home.
    await page.getByRole('button', { name: 'Hide balances' }).click();
    await expect(page.getByTestId('net-worth')).toHaveText('••••••');
    await expect(page.getByTestId('mobile-money-in')).toHaveText('••••••');
    await page.getByRole('button', { name: 'Hide balances' }).click();
    await expect(page.getByTestId('net-worth')).not.toHaveText('••••••');
  });
}
