import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';
import { TEXT_SIZE_KEY } from '../src/app/theme/text-size';

test.use({ viewport: { width: 375, height: 812 } });

async function fitsPhone(page: Page): Promise<void> {
  const layout = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    outside: [...document.querySelectorAll<HTMLElement>('#main-content *')].filter((el) =>
      el.getBoundingClientRect().right > window.innerWidth && getComputedStyle(el).position !== 'absolute',
    ).map((el) => `${el.tagName}.${el.className}: ${Math.round(el.getBoundingClientRect().width)}px`),
  }));
  expect(layout.overflow, layout.outside.join('\n')).toBeLessThanOrEqual(0);
}

for (const textSize of ['m', 'xl'] as const) {
  test.describe(`phone Add and Ask (${textSize === 'xl' ? 'Extra large' : 'Medium'} text)`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(([key, size]) => localStorage.setItem(key!, size!), [TEXT_SIZE_KEY, textSize]);
      await page.goto('/?seed=1');
      await waitForReadyState(page);
    });

    test('Add is its own screen: the pad saves an expense, Scan and Close work', async ({ page }) => {
      const bar = page.locator('.meridian-tabbar');
      await bar.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page).toHaveURL(/\/add$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Add transaction' })).toBeVisible();
      await expect(bar).toHaveCount(0);
      const amount = page.getByLabel(/^Amount in [A-Z]{3}$/);
      await expect(amount).toBeFocused();
      await fitsPhone(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
      for (const control of await page.locator('#main-content button, #main-content a').all()) {
        expect((await control.boundingBox())!.height, await control.innerText()).toBeGreaterThanOrEqual(48);
      }

      const pad = page.getByRole('group', { name: 'Number pad' });
      for (const key of ['4', '2', 'Decimal point', '1', '8', '7']) await pad.getByRole('button', { name: key, exact: true }).click();
      await expect(amount).toHaveValue('42.18');
      await page.getByRole('button', { name: 'Add a note', exact: true }).click();
      await page.getByLabel('Note', { exact: true }).fill('Pad lunch');
      await page.getByRole('button', { name: 'Save expense', exact: true }).click();
      await expect(page.getByTestId('toast-message')).toContainText('42.18');
      await expect(amount).toHaveValue('');
      await expect(amount).toBeFocused();

      await page.getByRole('button', { name: 'Scan a receipt instead', exact: true }).click();
      const scanner = page.getByRole('dialog', { name: 'Scan a receipt' });
      await expect(scanner.getByLabel('Take photo', { exact: true })).toBeFocused();
      expect(await scanner.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await scanner.getByRole('button', { name: 'Type instead', exact: true }).click();
      await expect(scanner).not.toBeVisible();

      // Close goes back to Home with the bar; the entry is on Activity.
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(bar).toBeVisible();
      await bar.getByRole('link', { name: 'Activity', exact: true }).click();
      await expect(page.getByText('Pad lunch').first()).toBeVisible();
      await fitsPhone(page);
    });

    test('Ask offers Settings, and the built-in choice opens chat for the session', async ({ page }) => {
      await page.locator('.meridian-tabbar').getByRole('link', { name: 'Ask', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Ask about your money' })).toBeVisible();
      const setup = page.getByRole('link', { name: 'Set up an AI provider' });
      await expect(setup).toBeVisible();
      await expect(page.getByLabel('Your question')).toHaveCount(0);
      await fitsPhone(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
      expect((await setup.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      await setup.click();
      await expect(page).toHaveURL(/\/settings\/ai-providers$/);
      await expect(page.getByRole('heading', { name: 'AI providers', level: 1 })).toBeVisible();
      await page.locator('.meridian-tabbar').getByRole('link', { name: 'Ask', exact: true }).click();
      await page.getByRole('button', { name: 'Use the built-in assistant' }).click();
      await expect(page.getByLabel('Your question')).toBeVisible();
      await expect(page.getByLabel('Your question')).toBeFocused();
      await page.getByRole('button', { name: 'How am I doing this month?' }).click();
      await expect(page.getByRole('article', { name: 'Answer from Built-in (on this device)' })).toBeVisible();
      await page.reload();
      await waitForReadyState(page);
      await expect(page.getByLabel('Your question')).toBeVisible();
      await expect(setup).toHaveCount(0);
      await fitsPhone(page);
    });
  });
}
