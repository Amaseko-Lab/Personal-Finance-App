import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

/**
 * Stage 16 — automated WCAG checks with axe-core against the PRODUCTION build.
 *
 * Every routed screen is scanned on the seeded dataset at a desktop and a
 * compact viewport, and again in the dark color scheme, plus the interactive
 * states that add UI (the transaction form, the delete confirmation). The gate is WCAG 2.0/2.1/2.2 A + AA: any
 * violation fails with its rule id, impact and target nodes, so a regression is
 * readable from the report alone. No rule is disabled.
 */

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const ROUTES: readonly { readonly path: string; readonly heading: string | RegExp }[] = [
  { path: '/', heading: 'Overview' },
  { path: '/transactions', heading: 'Transactions' },
  { path: '/budget', heading: 'Budget' },
  { path: '/goals', heading: 'Goals' },
  { path: '/plan', heading: 'Plan' },
  { path: '/reports', heading: 'Reports' },
  { path: '/investments', heading: 'Investments' },
  { path: '/net-worth', heading: /net worth/i },
  { path: '/settings', heading: 'Accounts & categories' },
  { path: '/design-system', heading: /design system/i },
];

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 900, colorScheme: 'light' },
  { name: 'compact', width: 390, height: 844, colorScheme: 'light' },
  // The dark token set is a separate palette; its contrast is checked too.
  { name: 'desktop dark', width: 1280, height: 900, colorScheme: 'dark' },
] as const;

interface Violation {
  readonly id: string;
  readonly impact: string | null | undefined;
  readonly help: string;
  readonly targets: readonly string[];
}

async function violations(page: Page): Promise<Violation[]> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.map((n) => n.target.join(' ')),
  }));
}

async function openSeeded(page: Page, path: string, heading: string | RegExp): Promise<void> {
  // Seed once per page load; later navigations reuse the same OPFS data.
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}seed=1`);
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  // Let async read models settle so the scan sees the rendered data, not skeletons.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

for (const viewport of VIEWPORTS) {
  test.describe(`axe WCAG A/AA — ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height }, colorScheme: viewport.colorScheme });

    for (const route of ROUTES) {
      test(`${route.path} has no WCAG A/AA violations`, async ({ page }) => {
        await openSeeded(page, route.path, route.heading);
        expect(await violations(page)).toEqual([]);
      });
    }
  });
}

test('the open transaction form has no WCAG A/AA violations', async ({ page }) => {
  await openSeeded(page, '/transactions', 'Transactions');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await expect(page.getByRole('form').first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('the delete confirmation has no WCAG A/AA violations and traps focus', async ({ page }) => {
  await openSeeded(page, '/transactions', 'Transactions');
  const trigger = page.getByRole('button', { name: 'Delete' }).first();
  await trigger.click();
  const dialog = page.getByRole('alertdialog', { name: /Delete this (transaction|transfer)\?/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  expect(await violations(page)).toEqual([]);

  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: /^Delete (transaction|transfer)$/ })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('only the current destination carries aria-current="page"', async ({ page }) => {
  await openSeeded(page, '/budget', 'Budget');
  const current = page.locator('a[aria-current="page"]');
  // The desktop rail and the mobile tab bar both render; both point at /budget.
  await expect(current).toHaveCount(2);
  for (const href of await current.evaluateAll((els) => els.map((el) => el.getAttribute('href')))) {
    expect(href).toBe('/budget');
  }
  await expect(page.locator('a[aria-current]:not([href="/budget"])')).toHaveCount(0);
});

test('focus is never dropped on <body> by open, cancel or a confirmed delete', async ({ page }) => {
  await openSeeded(page, '/transactions', 'Transactions');
  const activeTag = () => page.evaluate(() => document.activeElement?.tagName ?? 'NONE');

  // Opening the form moves focus into it; cancelling returns it to the opener.
  const add = page.getByRole('button', { name: 'Add transaction' });
  await add.click();
  await expect(page.getByRole('heading', { level: 2, name: 'Add transaction' })).toBeFocused();
  await page.getByRole('form', { name: 'Add transaction' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(add).toBeFocused();

  // A confirmed delete removes the opener's row; focus lands on main content.
  const row = page.getByRole('row', { name: /Seed groceries/ });
  await row.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete transaction' }).click();
  await expect(page.getByRole('row', { name: /Seed groceries/ })).toHaveCount(0);
  await expect(page.locator('#main-content')).toBeFocused();
  expect(await activeTag()).not.toBe('BODY');
});
