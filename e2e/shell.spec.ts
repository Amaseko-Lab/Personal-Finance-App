import { test, expect, type Page } from '@playwright/test';

/**
 * Design-system foundation / Application-shell browser verification.
 * Runs against the PRODUCTION build (vite preview), alongside the OPFS
 * persistence-durability spec (which is untouched and must stay green).
 */

async function gotoShell(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('main')).toBeVisible({ timeout: 30_000 });
}

test('app loads with the shell: primary nav, telemetry rail, and heading', { tag: '@cross-browser' }, async ({ page }) => {
  await gotoShell(page);
  await expect(page).toHaveTitle('Meridian');
  // Desktop sidebar navigation with the primary sections.
  const sidebar = page.getByRole('complementary', { name: 'Primary' });
  await expect(sidebar).toBeVisible();
  for (const label of ['Overview', 'Transactions', 'Budget', 'Goals', 'Plan']) {
    await expect(sidebar.getByRole('link', { name: label })).toBeVisible();
  }
  // The signature telemetry rail is present.
  await expect(page.getByTestId('telemetry-rail')).toBeVisible();
  // Exactly one level-1 heading per page.
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
});

test('primary navigation deep-links to each section', { tag: '@cross-browser' }, async ({ page }) => {
  await gotoShell(page);
  const sidebar = page.getByLabel('Primary');
  await sidebar.getByRole('link', { name: 'Transactions' }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();

  await sidebar.getByRole('link', { name: 'Budget' }).click();
    await expect(page).toHaveURL(/\/budget$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
    // Month-addressable budget page: navigation controls and a month label.
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();
  });

test('keyboard navigation reaches the skip link and main content', { tag: '@cross-browser' }, async ({ page }) => {
  await gotoShell(page);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: /skip to content/i })).toBeFocused();
  // Tab again → the skip link target chain continues into the sidebar nav.
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement?.tagName ?? '');
  expect(['A', 'BUTTON']).toContain(focused);
});

test('design-system preview page renders the full system', async ({ page }) => {
  await gotoShell(page, '/design-system');
  await expect(page.getByRole('heading', { name: /design system/i, level: 1 })).toBeVisible();
  for (const section of ['Typography', 'Color', 'Buttons', 'Financial values', 'Inputs', 'Table treatment', 'States']) {
    await expect(page.getByRole('heading', { name: section, exact: false })).toBeVisible();
  }
  // Sample data is clearly labeled — no fake dashboard.
  await expect(page.getByText(/sample data/i)).toBeVisible();
  await expect(page.getByText(/not production ui/i)).toBeVisible();
});

test.describe('mobile viewport', () => {
  // Context-level viewport (Stage 16): Playwright's Firefox can crash when a
  // page is resized and then navigated; the size under test is unchanged.
  test.use({ viewport: { width: 390, height: 844 } });

  test('mobile viewport renders bottom tab bar without horizontal overflow', { tag: '@cross-browser' }, async ({ page }) => {
    await gotoShell(page);
    const tabbar = page.getByRole('navigation', { name: 'Primary navigation' }).last();
    await expect(tabbar).toBeVisible();
    // The desktop sidebar must be hidden on mobile.
    await expect(page.getByRole('complementary', { name: 'Primary' })).toBeHidden();
    // No catastrophic horizontal overflow.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);
  });
});
