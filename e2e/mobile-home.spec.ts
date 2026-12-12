import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

test.use({ viewport: { width: 375, height: 812 } });

for (const extraLarge of [false, true]) {
  test(`phone home, month sheet and sticky spending${extraLarge ? ' at Extra large text' : ''}`, async ({ page }) => {
    if (extraLarge) await page.addInitScript(() => localStorage.setItem('meridian.textsize.v1', 'xl'));
    await page.goto('/?seed=portfolio&month=2026-09');
    await waitForReadyState(page);
    await expect(page.getByRole('heading', { name: 'September 2026', level: 1 })).toBeVisible();
    for (const name of ['Left to spend', 'Needs attention', 'Recent', 'Goals']) {
      await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('link', { name: /Net worth/ })).toBeVisible();
    // Needs attention rows are hairline links at least 56px tall; Recent rows at least 64px.
    for (const link of await page.getByRole('region', { name: 'Needs attention', exact: true }).getByRole('listitem').getByRole('link').all()) {
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(56);
    }
    for (const link of await page.getByRole('region', { name: 'Recent', exact: true }).getByRole('listitem').getByRole('link').all()) {
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(64);
    }
    await expect(page.getByRole('link', { name: 'Full budget' })).toBeVisible();
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('home.png'), fullPage: true });
    const trigger = page.getByRole('button', { name: 'Choose month, September 2026' });
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: 'Choose a month' });
    await expect(sheet).toHaveClass(/meridian-drawer/);
    await expect(sheet.getByRole('button', { name: 'September 2026' })).toBeFocused();
    // Measure the sheet once it has finished sliding in: mid-slide sizes are off by a fraction of a pixel.
    await sheet.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('month-sheet.png') });
    for (const button of await sheet.getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    }
    const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
    expect(audit.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    await sheet.getByRole('button', { name: 'August 2026' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('heading', { name: 'August 2026', level: 1 })).toBeVisible();
    const newTrigger = page.getByRole('button', { name: 'Choose month, August 2026' });
    await expect(newTrigger).toBeFocused();
    await newTrigger.click();
    // Radix starts listening for outside taps in a timer after the sheet
    // mounts, which a busy CI runner can delay past focus moving in; tap
    // once the sheet has finished opening, as a person would.
    await expect(sheet.getByRole('button', { name: 'August 2026' })).toBeFocused();
    await sheet.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    // The modal accessibility guard makes the decorative overlay inert;
    // a real pointer tap there reaches the outside-dismiss handler.
    await page.mouse.click(10, 10);
    await expect(sheet).toBeHidden();
    await expect(newTrigger).toBeFocused();
    // Return to the seeded budget month, then scroll its headline out of view.
    await newTrigger.click();
    await sheet.getByRole('button', { name: 'September 2026' }).click();
    const sticky = page.getByTestId('mobile-spend-sticky');
    await expect(sticky).toBeHidden();
    // The hero and the left to spend card sit at the top; the Goals card is the last one on the screen.
    await page.getByRole('link', { name: 'All goals' }).scrollIntoViewIfNeeded();
    await expect(sticky).toBeVisible();
    await expect(sticky).toContainText('Left to spend');
    await page.screenshot({ path: test.info().outputPath('scrolled-home.png') });
    expect(await overflow()).toBeLessThanOrEqual(0);
    // A focused link is never covered by the supplemental sticky readout.
    await page.getByRole('link', { name: 'All goals' }).focus();
    await expect(sticky).toBeHidden();
  });
}
