import { test, expect, type Locator, type Page } from '@playwright/test';
import { pickMonth, waitForReadyState } from './helpers';

/**
 * Design audit 2026-11-18, group G1: shell and primitive geometry on a phone.
 * Month selector targets and stability (A03, A12), the Ready to assign help
 * (A13), Settings child headers (A18), 48px form and ledger targets (A07), the
 * tab bar stepping aside for the keyboard (A02) and the tablet rail (A09).
 */

const TEXT_SIZE_KEY = 'meridian.textsize.v1';

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('Element has no box');
  return found;
}

async function noHorizontalScroll(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test.describe('phone month selector', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const size of ['medium', 'xl'] as const) {
    // Goals on a phone has no month row (approved board: goals are not monthly).
    for (const [path, id] of [['/budget', 'budget-month'], ['/net-worth', 'networth-month']] as const) {
      test(`${path}: 48px arrows that stay put across months at ${size} text`, async ({ page }) => {
        await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [TEXT_SIZE_KEY, size]);
        await page.goto(`${path}?seed=history&month=2026-05`);
        await waitForReadyState(page);
        const group = page.getByRole('group', { name: /month controls/ });
        const previous = group.getByRole('button', { name: 'Previous month' });
        const next = group.getByRole('button', { name: 'Next month' });

        const may = { previous: await box(previous), next: await box(next) };
        for (const arrow of [may.previous, may.next]) {
          expect(arrow.width).toBeGreaterThanOrEqual(48);
          expect(arrow.height).toBeGreaterThanOrEqual(48);
        }
        // Full-width row: the arrows sit at the two edges of the content column.
        expect(may.previous.x).toBeLessThanOrEqual(17);
        expect(may.next.x + may.next.width).toBeGreaterThanOrEqual(375 - 17);

        await pickMonth(page, id, '2026-09');
        await expect(page.getByRole('button', { name: 'Choose month, September 2026' })).toBeVisible();
        const september = { previous: await box(previous), next: await box(next) };
        expect(Math.abs(september.previous.x - may.previous.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(september.next.x - may.next.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(september.previous.y - may.previous.y)).toBeLessThanOrEqual(1);

        // Focus stays on the arrow that was pressed.
        await previous.click();
        await expect(page.getByRole('button', { name: 'Choose month, August 2026' })).toBeVisible();
        await expect(previous).toBeFocused();
        await next.click();
        await expect(next).toBeFocused();
        await noHorizontalScroll(page);
      });
    }
  }
});

test.describe('Budget Ready to assign help', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the Info button sits on the label line, is 48px and names the figure', async ({ page }) => {
    await page.goto('/budget?seed=history&month=2026-08');
    await waitForReadyState(page);
    const help = page.getByRole('button', { name: 'About Ready to assign' });
    const label = page.locator('dt', { hasText: 'Ready to assign' });
    await expect(label.getByRole('button', { name: 'About Ready to assign' })).toBeVisible();
    const target = await box(help);
    expect(target.width).toBeGreaterThanOrEqual(48);
    expect(target.height).toBeGreaterThanOrEqual(48);
    const value = await box(page.getByTestId('ready-to-assign'));
    // The button is centred on the label line, above the number, not in a row below it.
    expect(target.y + target.height / 2).toBeLessThan(value.y);
    await help.click();
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('note')).toContainText('Cleared cash not yet set aside');
  });
});

test.describe('Settings child headers', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('Back and the title share one position on every child page, with or without Add', async ({ page }) => {
    const anchors: Array<{ name: string; back: { x: number; y: number }; title: { x: number; y: number } }> = [];
    for (const section of ['accounts', 'categories', 'rules', 'data', 'sync', 'ai-providers', 'appearance']) {
      await page.goto(`/settings/${section}?seed=history`);
      await waitForReadyState(page);
      const back = await box(page.getByRole('link', { name: 'Back to Settings' }));
      const title = await box(page.getByRole('heading', { level: 1 }));
      expect(back.width).toBeGreaterThanOrEqual(48);
      expect(back.height).toBeGreaterThanOrEqual(48);
      anchors.push({ name: section, back, title });
      if (['accounts', 'categories', 'rules'].includes(section)) {
        const add = page.getByRole('button', { name: /^Add (account|category|rule)$/ });
        const addBox = await box(add);
        expect(addBox.width).toBeGreaterThanOrEqual(48);
        expect(addBox.height).toBeGreaterThanOrEqual(48);
        // Add is on the title's line, not under it.
        expect(addBox.y).toBeLessThan(title.y + 48);
        await add.click();
        // The form is open and Add is gone; Back and the title have not moved.
        await expect(add).toHaveCount(0);
        const afterBack = await box(page.getByRole('link', { name: 'Back to Settings' }));
        const afterTitle = await box(page.getByRole('heading', { level: 1 }));
        expect(Math.abs(afterBack.y - back.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(afterTitle.y - title.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(afterTitle.x - title.x)).toBeLessThanOrEqual(1);
      }
    }
    const first = anchors[0]!;
    for (const other of anchors) {
      expect(Math.abs(other.back.x - first.back.x), `${other.name} back x`).toBeLessThanOrEqual(1);
      expect(Math.abs(other.back.y - first.back.y), `${other.name} back y`).toBeLessThanOrEqual(1);
      expect(Math.abs(other.title.x - first.title.x), `${other.name} title x`).toBeLessThanOrEqual(1);
      expect(Math.abs(other.title.y - first.title.y), `${other.name} title y`).toBeLessThanOrEqual(1);
    }
  });

  test('the first content starts at the same height on every child page', async ({ page }) => {
    const tops: number[] = [];
    for (const section of ['accounts', 'data', 'appearance']) {
      await page.goto(`/settings/${section}?seed=history`);
      await waitForReadyState(page);
      const head = await box(page.getByTestId('settings-head'));
      tops.push(head.y + head.height);
    }
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
  });
});

test.describe('first-run account form on a phone', () => {
  test.use({ viewport: { width: 375, height: 700 } });

  test('Create account is a 48px target and the tab bar steps aside while typing', async ({ page }) => {
    await page.goto('/transactions?setup=account');
    await waitForReadyState(page);
    const create = page.getByRole('button', { name: 'Create account', exact: true });
    const target = await box(create);
    expect(target.height).toBeGreaterThanOrEqual(48);
    expect(target.width).toBeGreaterThanOrEqual(48);
    const tabbar = page.getByRole('navigation', { name: 'Primary navigation' });
    await expect(tabbar).toBeVisible();
    await page.getByRole('textbox', { name: 'Account name' }).focus();
    await expect(tabbar).toBeHidden();
    await create.scrollIntoViewIfNeeded();
    const visible = await box(create);
    expect(visible.y + visible.height).toBeLessThanOrEqual(700);
    // The field is the one thing that matters while typing; leaving it brings the bar back.
    await page.getByRole('combobox', { name: 'Type' }).focus();
    await expect(tabbar).toBeVisible();
  });
});

test.describe('Activity rows on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('every row opens its transaction from a 48px-high hit area', async ({ page }) => {
    await page.goto('/transactions?seed=history');
    await waitForReadyState(page);
    const links = page.locator('tr[data-ledger-row] .txn-cell__link');
    await expect(links.first()).toBeVisible();
    const count = Math.min(await links.count(), 6);
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const row = page.locator('tr[data-ledger-row]').nth(i);
      const rowBox = await box(row);
      expect(rowBox.height).toBeGreaterThanOrEqual(48);
      const link = row.locator('.txn-cell__link');
      // The whole row in view, clear of the fixed tab bar: the amount now sits on a second line.
      await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      const fresh = await box(row);
      const reaches = await link.evaluate((element, rect) => {
        const hits = (y: number): boolean => {
          const found = document.elementFromPoint(rect.x + 24, y);
          return found === element || (found !== null && element.contains(found));
        };
        return hits(rect.y + 4) && hits(rect.y + rect.height - 4);
      }, fresh);
      expect(reaches, `row ${i} link covers the row`).toBe(true);
    }
  });
});

test.describe('tablet rail', () => {
  test.use({ viewport: { width: 800, height: 1000 } });

  for (const size of ['medium', 'xl'] as const) {
    test(`route names are visible and the current route is marked at ${size} text`, async ({ page }) => {
      await page.addInitScript(([key, value]) => localStorage.setItem(key!, value!), [TEXT_SIZE_KEY, size]);
      await page.goto('/budget?seed=history');
      await waitForReadyState(page);
      const rail = page.getByRole('navigation', { name: 'Primary navigation' });
      for (const name of ['Overview', 'Transactions', 'Budget', 'Goals', 'Plan']) {
        const link = rail.getByRole('link', { name });
        await expect(link).toBeVisible();
        await expect(link.locator('.meridian-nav__label')).toBeVisible();
        // The visible name fits inside the rail (no clipping).
        const overflow = await link.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      }
      await expect(rail.getByRole('link', { name: 'Budget' })).toHaveAttribute('aria-current', 'page');
      await noHorizontalScroll(page);
    });
  }
});
