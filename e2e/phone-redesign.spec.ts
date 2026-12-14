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
    await page.getByRole('link', { name: 'September details', exact: true }).click();
    await expect(page.getByTestId('money-flow-net')).toBeVisible();
    await checkScreen(page);
    const home = page.getByRole('link', { name: 'Back to Home' });
    await home.click();
    await page.getByRole('link', { name: 'Open net worth graph' }).click();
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

test('every page on More goes back to More on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 });
  await page.goto('/?seed=portfolio&month=2026-09');
  await waitForReadyState(page);
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  // Approved board: each page listed on More has a back arrow to More and a centred title.
  for (const [label, heading] of [
    ['Portfolio', 'Portfolio'], ['Budget', 'Budget'], ['Goals', 'Goals'],
    ['Plan', 'Plan'], ['Reports', 'Reports'], ['Settings', 'Settings'],
  ] as const) {
    await nav.getByRole('link', { name: 'More' }).click();
    await page.getByRole('navigation', { name: 'More destinations' }).getByRole('link', { name: label, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    const back = page.getByRole('link', { name: 'Back to More' });
    await expect(back).toHaveAttribute('href', '/more');
    await back.click();
    await expect(page.getByRole('heading', { name: 'More', level: 1 })).toBeVisible();
  }
  // The board's Portfolio header has no refresh button; prices still refresh when the page opens.
  await page.getByRole('link', { name: 'Portfolio', exact: true }).click();
  await expect(page.getByTestId('investments-total')).toBeVisible();
  await expect(page.getByRole('button', { name: /Refresh prices/ })).toHaveCount(0);
});
