import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Design round 3 primitives on the design-system page, in the production
 * build under the production CSP: each opens from the keyboard, passes a
 * WCAG 2.2 A/AA axe audit while open, returns focus when closed, and adds no
 * inline <style> the CSP would block (src/security/inline-style-guard.ts).
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

async function audit(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  await test.info().attach(`axe-${label}`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const blocking = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(' ')} :: ${(n.any[0]?.message ?? n.failureSummary ?? '').slice(0, 200)}`));
  expect(blocking, `${label}: serious/critical axe violations`).toEqual([]);
}

async function openDesignSystem(page: Page, problems: string[]): Promise<void> {
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  await page.goto('/design-system');
  await expect(page.getByRole('heading', { name: 'Menus and sheets' })).toBeVisible({ timeout: 45_000 });
}

test('each primitive opens from the keyboard, passes axe while open, and returns focus', async ({ page }) => {
  const problems: string[] = [];
  await openDesignSystem(page, problems);

  // MonthNav picker.
  const month = page.getByRole('button', { name: 'Choose month, August 2026' });
  await month.focus();
  await page.keyboard.press('Enter');
  const picker = page.getByRole('dialog', { name: 'Choose a month' });
  await expect(picker.getByRole('button', { name: 'August 2026' })).toBeFocused();
  await audit(page, 'month-picker');
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(month).toBeFocused();

  // Popover.
  const popoverTrigger = page.getByRole('button', { name: 'Show a popover' });
  await popoverTrigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Left to spend' })).toBeVisible();
  await audit(page, 'popover');
  await page.keyboard.press('Escape');
  await expect(popoverTrigger).toBeFocused();

  // Dropdown menu.
  const more = page.getByRole('button', { name: 'More', exact: true });
  await more.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'More' });
  await expect(menu.getByRole('menuitem', { name: 'Export CSV' })).toBeFocused();
  await audit(page, 'dropdown-menu');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();

  // Select.
  const select = page.getByRole('combobox', { name: 'Repeats' });
  await select.focus();
  await page.keyboard.press('Enter');
  const list = page.getByRole('listbox');
  await expect(list.getByRole('option', { name: 'Every month' })).toBeFocused();
  await audit(page, 'select');
  await page.keyboard.press('ArrowDown');
  // Radix moves focus on the next tick; choose only once it has.
  await expect(list.getByRole('option', { name: 'Every year' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(list).toBeHidden();
  await expect(select).toBeFocused();
  await expect(select).toContainText('Every year');

  // Tooltip.
  const add = page.getByRole('button', { name: 'Add a transaction' });
  await add.focus();
  const tip = page.getByRole('tooltip', { name: 'Add a transaction' });
  await expect(tip).toBeVisible();
  await audit(page, 'tooltip');
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();

  // Drawer: modal, so the page behind it cannot scroll (the scroll lock's CSS
  // is applied without an inline <style>).
  const opener = page.getByRole('button', { name: 'Open a bottom sheet' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Add a transaction' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Type it in' })).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');
  await audit(page, 'drawer');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');

  expect(await page.locator('style').count()).toBe(0);
  expect(problems).toEqual([]);
});

test('the month picker and the bottom sheet fit a 375px screen', async ({ page }) => {
  const problems: string[] = [];
  await page.setViewportSize({ width: 375, height: 812 });
  await openDesignSystem(page, problems);
  const overflow = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  await page.getByRole('button', { name: 'Choose month, August 2026' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose a month' });
  await expect(picker).toBeVisible();
  await expect(picker).toHaveClass(/meridian-drawer/);
  const box = await picker.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  expect(await overflow()).toBeLessThanOrEqual(0);
  // Month buttons stay finger-sized (48px under 768px).
  expect((await picker.getByRole('button', { name: 'March 2026' }).boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await picker.getByRole('button', { name: 'March 2026' }).click();
  await expect(page.getByRole('group', { name: 'Sample month controls' }).getByText('March 2026')).toBeVisible();

  await page.getByRole('button', { name: 'Open a bottom sheet' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a transaction' });
  await expect(sheet).toBeVisible();
  const sheetBox = await sheet.boundingBox();
  expect(sheetBox!.width).toBeLessThanOrEqual(375);
  expect(sheetBox!.y + sheetBox!.height).toBeLessThanOrEqual(812 + 1);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toBeHidden();
  expect(problems).toEqual([]);
});
