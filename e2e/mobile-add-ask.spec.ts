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

    test('Add opens typing, then Scan and Type return to the focused form', async ({ page }) => {
      const bar = page.locator('.meridian-tabbar');
      await bar.getByRole('button', { name: 'Add', exact: true }).click();
      const form = page.locator('.txn-form-host');
      await expect(form.getByRole('heading', { name: 'Add transaction', exact: true })).toBeVisible();
      await expect(form.locator('input, select, textarea').first()).toBeFocused();
      await fitsPhone(page);
      const scan = form.getByRole('button', { name: 'Scan a receipt instead' });
      expect((await scan.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      await scan.click();
      await expect(form).toHaveCount(0);
      const scanner = page.getByRole('dialog', { name: 'Scan a receipt' });
      await expect(scanner).toBeVisible();
      await expect(scanner.getByLabel('Take a photo', { exact: true })).toBeFocused();
      expect(await scanner.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await fitsPhone(page);
      await scanner.getByRole('button', { name: 'Type', exact: true }).click();
      await expect(scanner).not.toBeVisible();
      await expect(form.getByRole('heading', { name: 'Add transaction', exact: true })).toBeVisible();
      expect(await form.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      // A second bottom-bar request opens a fresh add form after cancellation.
      await form.getByRole('button', { name: 'Cancel', exact: true }).click();
      await bar.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(form).toBeVisible();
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
      await expect(page).toHaveURL(/\/settings#ai-providers$/);
      await expect(page.getByRole('heading', { name: 'AI providers', exact: true })).toBeVisible();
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
