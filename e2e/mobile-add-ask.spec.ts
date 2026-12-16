import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';
import { TEXT_SIZE_KEY } from '../src/app/theme/text-size';

/** A 1 by 1 PNG, for the receipt photo. */
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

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

    test('Add follows the board: amount, then details, then Activity with Undo; Scan and Close work', async ({ page }) => {
      const bar = page.locator('.meridian-tabbar');
      const main = page.locator('#main-content');
      const tall = async (): Promise<void> => {
        for (const control of await main.locator('button, a').all()) {
          if (!(await control.isVisible())) continue;
          expect((await control.boundingBox())!.height, await control.innerText()).toBeGreaterThanOrEqual(48);
        }
      };
      const axe = async (): Promise<void> => {
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
      };
      await bar.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page).toHaveURL(/\/add$/);
      await expect(page.getByRole('heading', { level: 1, name: 'New transaction' })).toBeVisible();
      await expect(bar).toHaveCount(0);
      const amount = page.getByLabel(/^Amount in [A-Z]{3}$/);
      await expect(amount).toBeFocused();
      await fitsPhone(page);
      await axe();
      await tall();

      // Scan receipt opens the scanner; Type comes back with nothing lost.
      await page.getByRole('button', { name: 'Scan receipt', exact: true }).click();
      const scanner = page.getByRole('dialog', { name: 'Scan a receipt' });
      await expect(scanner.getByLabel('Take photo', { exact: true })).toBeFocused();
      expect(await scanner.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await scanner.getByRole('button', { name: 'Type instead', exact: true }).click();
      await expect(scanner).not.toBeVisible();

      const pad = page.getByRole('group', { name: 'Number pad' });
      for (const key of ['4', '2', 'Decimal point', '1', '8', '7']) await pad.getByRole('button', { name: key, exact: true }).click();
      await expect(amount).toHaveValue('42.18');
      await page.getByRole('button', { name: 'Next', exact: true }).click();

      await expect(page.getByRole('heading', { level: 1, name: 'Details' })).toBeVisible();
      await page.getByLabel('Where', { exact: true }).fill('Pad lunch');
      // The separate Note and a receipt photo, shrunk on this device before it is kept.
      await page.getByLabel('Note', { exact: true }).fill('Lunch with the team');
      await page.getByTestId('receipt-photo-input').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from(TINY_PNG, 'base64') });
      await expect(page.getByRole('img', { name: 'Receipt photo' })).toBeVisible();
      await fitsPhone(page);
      await axe();
      await tall();
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      // Saved: Activity opens with the entry and an Undo.
      await expect(page).toHaveURL(/\/transactions$/);
      await expect(page.getByTestId('toast-message')).toHaveText('Saved · Pad lunch');
      await expect(page.getByText('Pad lunch').first()).toBeVisible();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(page.getByTestId('toast-message')).toHaveText('Removed');
      await expect(page.getByText('Pad lunch')).toHaveCount(0);
      await page.getByRole('button', { name: 'Put back', exact: true }).click();
      await expect(page.getByText('Pad lunch').first()).toBeVisible();

      // Put back keeps the Note and photo; details show both.
      await page.getByRole('button', { name: 'Edit Pad lunch', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'Transaction details' });
      await expect(sheet.getByText('Lunch with the team')).toBeVisible();
      await expect(sheet.getByRole('img', { name: 'Receipt photo' })).toBeVisible();
      await sheet.getByRole('button', { name: 'Done', exact: true }).click();

      // Close on the amount goes back with the bar.
      await bar.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(bar).toBeVisible();
      await fitsPhone(page);
    });

    test('Ask opens ready on this device, with the question field just above the tab bar', async ({ page }) => {
      const bar = page.locator('.meridian-tabbar');
      await bar.getByRole('link', { name: 'Ask', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Ask Meridian' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'What do you want to know?' })).toBeVisible();
      const question = page.getByLabel('Your question');
      await expect(question).toBeVisible();
      // The field sits right above the bar, not under it.
      const field = (await question.boundingBox())!;
      const tabs = (await bar.boundingBox())!;
      expect(field.y + field.height).toBeLessThanOrEqual(tabs.y);
      expect(tabs.y - (field.y + field.height)).toBeLessThan(40);
      await fitsPhone(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
      for (const control of await page.locator('#main-content button').all()) {
        expect((await control.boundingBox())!.height, await control.innerText()).toBeGreaterThanOrEqual(48);
      }
      await page.getByRole('button', { name: 'How am I doing this month?' }).click();
      await expect(page.getByRole('article', { name: 'Answer from Built-in (on this device)' })).toBeVisible();
      await page.getByRole('button', { name: 'New chat' }).click();
      await expect(page.getByRole('article')).toHaveCount(0);
      await question.fill('Am I on budget?');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect(page.getByRole('article', { name: 'Answer from Built-in (on this device)' })).toBeVisible();
      await fitsPhone(page);
    });
  });
}
