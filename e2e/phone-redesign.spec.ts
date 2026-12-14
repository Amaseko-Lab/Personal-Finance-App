import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { settled, waitForReadyState } from './helpers';

async function checkScreen(page: Page) {
  await settled(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(audit.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([]);
}

for (const width of [375, 390]) {
  test(`phone navigation, chart and transaction details at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    if (width === 375) await page.addInitScript(() => localStorage.setItem('meridian.textsize.v1', 'xl'));
    await page.goto('/?seed=portfolio&month=2026-09');
    await waitForReadyState(page);
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    const tabs = nav.locator('li > :is(a,button)');
    await expect(tabs).toHaveCount(5);
    const widths = await tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
    await page.getByRole('link', { name: 'Money in/out', exact: true }).click();
    await expect(page.getByTestId('money-flow-net')).toBeVisible();
    await checkScreen(page);
    const home = page.getByRole('link', { name: 'Back to Home' });
    await home.click();
    await page.getByRole('link', { name: 'View net worth and portfolio' }).click();
    const chart = page.locator('.meridian-chart__svg--area');
    await expect(chart).toBeVisible();
    await checkScreen(page);
    await chart.click({ position: { x: 10, y: 60 } });
    const selected = page.locator('.networth-phone__selection span').first();
    const first = await selected.innerText();
    await expect(page.getByTestId('deltas-panel')).toContainText(first);
    await page.getByRole('listbox').press('End');
    await expect(selected).not.toHaveText(first);
    await expect(page.getByTestId('deltas-panel')).toContainText(await selected.innerText());
    await nav.getByRole('link', { name: 'More' }).click();
    await expect(page.getByRole('heading', { name: 'More', level: 1 })).toBeVisible();
    await checkScreen(page);
    await page.getByRole('link', { name: 'Portfolio', exact: true }).click();
    await expect(page.getByTestId('investments-total')).toBeVisible();
    await checkScreen(page);
    // Pages listed on More go back to More (approved board).
    await expect(page.getByRole('link', { name: 'Back to More' })).toHaveAttribute('href', '/more');
    await page.getByRole('button', { name: 'Stocks', exact: true }).click();
    await expect(page.locator('tr.investments-holding')).toHaveCount(1);
    await nav.getByRole('link', { name: 'Activity' }).click();
    const opener = page.locator('button[data-row-focus]').first();
    await expect(opener).toBeVisible();
    await checkScreen(page);
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Transaction details' });
    await expect(dialog).toBeVisible();
    expect((await dialog.boundingBox())!.height).toBe(812);
    await checkScreen(page);
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
  });
}
