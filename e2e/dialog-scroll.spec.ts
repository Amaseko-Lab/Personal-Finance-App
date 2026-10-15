import { test, expect } from '@playwright/test';
import { gotoSeededTransactions } from './helpers';

for (const width of [1280, 375]) {
  test(`modal locks page scrolling but keeps its own content scrollable (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await gotoSeededTransactions(page);
    await page.getByRole('button', { name: 'Edit Seed groceries' }).focus();
    await page.keyboard.press('x');
    await page.keyboard.press('j');
    await page.keyboard.press('x');
    // Give both scroll containers enough content, independent of seed density.
    await page.evaluate(() => {
      const filler = document.createElement('div');
      filler.style.height = '2000px';
      document.body.append(filler);
    });
    const mainX = await page.locator('main').evaluate((el) => el.getBoundingClientRect().x);
    await page.getByRole('region', { name: 'Bulk actions' }).getByRole('button', { name: 'Delete 2' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Delete 2 records?' });
    await expect(dialog).toBeVisible();
    await dialog.evaluate((el) => {
      const filler = document.createElement('p');
      filler.textContent = 'Long dialog content that must remain scrollable. '.repeat(150);
      el.querySelector('.meridian-dialog__body')!.append(filler);
    });
    expect(await page.locator('html').evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');
    expect(await page.locator('body').evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');
    expect(await page.locator('main').evaluate((el) => el.getBoundingClientRect().x)).toBe(mainX);
    const pageY = await page.evaluate(() => window.scrollY);
    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, 500);
    // Wait for input/painting, including a queued native close event, if any.
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await page.evaluate(() => window.scrollY)).toBe(pageY);
    const box = await dialog.boundingBox();
    if (box === null) throw new Error('Modal has no visible bounds.');
    expect(box.width).toBeLessThanOrEqual(width);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => dialog.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(pageY);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/meridian-dialog-open/);
    const afterCloseY = await page.evaluate(() => window.scrollY);
    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, 500);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(afterCloseY);
  });
}
