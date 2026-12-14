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
    await expect(page.getByRole('link', { name: 'View net worth and portfolio' })).toBeVisible();
    // Quick actions and header buttons are at least 44px targets.
    const actions = page.getByRole('navigation', { name: 'Quick actions' }).getByRole('link');
    await expect(actions).toHaveCount(4);
    // Measure resting targets after the entrance transform stops moving them
    // through fractional pixels. Keep the full 44px minimum on both axes.
    await settled(page);
    for (const target of [...await actions.all(), page.getByRole('button', { name: 'Nothing needs you' }), page.getByRole('button', { name: 'Hide balances' })]) {
      const box = (await target.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    // Each quick action name stays on whole words: no line holds part of a word.
    for (const label of await page.locator('.m-home__action-label').all()) {
      const words = (await label.textContent())!.split(' ');
      const lines = await label.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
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
