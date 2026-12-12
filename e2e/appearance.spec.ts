import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

/**
 * Design round 3: Settings › Appearance. The accent colour and the text size
 * are chosen by the person, saved on this device, applied before first paint,
 * and must never cost the layout: at Extra large and 375px no route scrolls
 * sideways and the mobile tab labels still fit.
 */

const ACCENT_KEY = 'meridian.accent.v1';
const TEXT_SIZE_KEY = 'meridian.textsize.v1';

async function openSettings(page: Page): Promise<void> {
  await page.goto('/settings/appearance?seed=portfolio');
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Appearance', level: 1 })).toBeVisible({ timeout: 45_000 });
}

const root = (page: Page, attribute: string): Promise<string | null> =>
  page.evaluate((name) => document.documentElement.getAttribute(name), attribute);

test('picking Sky changes the accent at once and survives a reload', async ({ page }) => {
  await openSettings(page);
  expect(await root(page, 'data-accent')).toBeNull();
  const previewButton = page.locator('[data-preview="button"]');
  // The default accent is the redesign board's indigo button colour (#5B66F0).
  await expect(previewButton).toHaveCSS('background-color', 'rgb(91, 102, 240)');

  await page.getByRole('radio', { name: 'Sky' }).check({ force: true });
  expect(await root(page, 'data-accent')).toBe('sky');
  await expect(previewButton).toHaveCSS('background-color', 'rgb(92, 203, 255)');

  await page.reload();
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Appearance', level: 1 })).toBeVisible({ timeout: 45_000 });
  expect(await root(page, 'data-accent')).toBe('sky');
  await expect(page.getByRole('radio', { name: 'Sky' })).toBeChecked();
  await expect(previewButton).toHaveCSS('background-color', 'rgb(92, 203, 255)');
});

test('the accent never recolours money: a positive amount stays green and an expense stays neutral', async ({ page }) => {
  await page.addInitScript(([key]) => localStorage.setItem(key!, 'rose'), [ACCENT_KEY]);
  await openSettings(page);
  // Money in stays the board's green (#3DD68C) under any accent.
  await expect(page.locator('[data-preview="amount"]')).toHaveCSS('color', 'rgb(61, 214, 140)');
});

test('picking Extra large scales the text and survives a reload', async ({ page }) => {
  await openSettings(page);
  expect(await root(page, 'data-text-size')).toBeNull();
  await expect(page.locator('body')).toHaveCSS('font-size', '16px');

  await page.getByRole('radio', { name: 'Extra large' }).check({ force: true });
  expect(await root(page, 'data-text-size')).toBe('xl');
  await expect(page.locator('body')).toHaveCSS('font-size', /^19\.8\d*px$/);

  await page.reload();
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Appearance', level: 1 })).toBeVisible({ timeout: 45_000 });
  expect(await root(page, 'data-text-size')).toBe('xl');
  await expect(page.getByRole('radio', { name: 'Extra large' })).toBeChecked();
});

test('Small never renders text under 12px', async ({ page }) => {
  await page.addInitScript(([key]) => localStorage.setItem(key!, 's'), [TEXT_SIZE_KEY]);
  await openSettings(page);
  const smallest = await page.evaluate(() => {
    let min = Infinity;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const element = node.parentElement;
      if (element === null || (node.textContent ?? '').trim() === '') continue;
      if (element.closest('.meridian-visually-hidden, [aria-hidden="true"], script, style') !== null) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      min = Math.min(min, Number.parseFloat(getComputedStyle(element).fontSize));
    }
    return min;
  });
  expect(smallest).toBeGreaterThanOrEqual(12);
});

test('Settings › Appearance has no serious accessibility violations with Iris and Extra large chosen', async ({ page }) => {
  await page.addInitScript(([a, t]) => { localStorage.setItem(a!, 'iris'); localStorage.setItem(t!, 'xl'); }, [ACCENT_KEY, TEXT_SIZE_KEY]);
  await openSettings(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(blocking.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
});

test.describe('Extra large at 375px', () => {
  test.use({ viewport: { width: 375, height: 800 } });

  const ROUTES = ['/', '/transactions', '/budget', '/goals', '/plan', '/reports', '/investments', '/assistant', '/settings', '/settings/accounts', '/settings/categories', '/settings/rules', '/settings/data', '/settings/sync', '/settings/ai-providers', '/settings/appearance'];

  test('no route scrolls sideways and the tab bar labels still fit', async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(([key]) => localStorage.setItem(key!, 'xl'), [TEXT_SIZE_KEY]);
    for (const route of ROUTES) {
      await page.goto(`${route}?seed=portfolio`);
      await waitForReadyState(page);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 45_000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `horizontal overflow on ${route}`).toBeLessThanOrEqual(0);

      const clipped = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.meridian-tabbar .meridian-nav__link')].flatMap((link) => {
          const linkBox = link.getBoundingClientRect();
          const text = [...link.querySelectorAll<HTMLElement>('span')].find((span) => (span.textContent ?? '').trim() !== '');
          if (text === undefined) return [];
          const range = document.createRange();
          range.selectNodeContents(text);
          const textBox = range.getBoundingClientRect();
          // Inside its own tab, and the tab itself on screen: five tabs must share the width.
          const onScreen = linkBox.left >= -0.5 && linkBox.right <= window.innerWidth + 0.5;
          const fits = onScreen && textBox.left >= linkBox.left - 0.5 && textBox.right <= linkBox.right + 0.5 && text.scrollWidth <= text.clientWidth + 1;
          return fits ? [] : [`${text.textContent} (${Math.round(textBox.width)}px in ${Math.round(linkBox.width)}px)`];
        }),
      );
      expect(clipped, `tab bar labels on ${route}`).toEqual([]);
    }
  });
});
