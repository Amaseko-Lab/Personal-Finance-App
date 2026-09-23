import { test, expect, type Page } from '@playwright/test';
import { expectAccessibleInThemes, expectNoAxeViolations } from './a11y';
import { activateWithKeyboard, waitForAppState, waitForReadyState } from './helpers';

/**
 * Stage 16 — what every engine in the matrix proves about Meridian itself.
 *
 * The expectation per engine is explicit, never inferred at run time:
 * Chromium and Firefox provide the origin-private file system (OPFS), so the
 * real SQLite-WASM Store must open and persist; Playwright's WebKit build on
 * this platform has no `navigator.storage`, so Meridian must refuse honestly
 * rather than run on non-durable storage. The capability itself is asserted
 * too: an engine that gains or loses OPFS fails here, forcing the matrix
 * (docs/STAGE16_REPORT.md) to be revisited instead of silently passing.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const REFUSAL_HEADING = 'Your local database could not be opened';

function expectsOpfs(browserName: string): boolean {
  return browserName !== 'webkit';
}

async function engineHasOpfs(page: Page): Promise<boolean> {
  return page.evaluate(() => typeof navigator.storage?.getDirectory === 'function');
}

test('boot is honest in every engine: a persisted OPFS Store where supported, an explicit refusal where not', { tag: '@all-engines' }, async ({ page, browserName }) => {
  await page.goto('/transactions?seed=1');
  const state = await waitForAppState(page);
  expect(await engineHasOpfs(page), `OPFS support in ${browserName} changed — revisit the Stage 16 browser matrix`).toBe(
    expectsOpfs(browserName),
  );

  if (expectsOpfs(browserName)) {
    expect(state).toMatchObject({ ok: true, backend: 'opfs-sahpool', transactionCount: 5, seeded: true });
    // A fresh document without the seed switch re-reads the same OPFS file.
    await page.goto('/transactions');
    const reloaded = await waitForReadyState(page);
    expect(reloaded).toMatchObject({ backend: 'opfs-sahpool', transactionCount: 5, seeded: false });
    await expect(page.getByRole('button', { name: 'Edit Seed groceries' })).toBeVisible();
    await expect(page.getByRole('row', { name: /Seed groceries/ })).toContainText('−$150.00');
    return;
  }

  // No OPFS: an honest, actionable refusal — never a raw script error, never data.
  expect(state.ok).toBe(false);
  if (state.ok) return;
  expect(state.error).toContain('private on-device storage');
  expect(state.error).not.toMatch(/undefined is not an object|TypeError/);
  for (const path of ['/transactions', '/', '/budget', '/goals', '/reports', '/investments', '/settings']) {
    await page.goto(path);
    await waitForAppState(page);
    await expect(page.getByRole('heading', { level: 1, name: REFUSAL_HEADING })).toBeVisible();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Open Meridian in a current browser that supports it.');
    await expect(alert).toContainText('Nothing has been written or lost');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByTestId('net-worth')).toHaveCount(0);
    await expect(page.getByText('No transactions yet')).toHaveCount(0);
    await expect(page.getByTestId('investments-total')).toHaveCount(0);
  }
  // Retrying is honest too: the same refusal, still nothing fabricated.
  await activateWithKeyboard(page.getByRole('button', { name: 'Try again' }));
  await expect(page.getByRole('heading', { level: 1, name: REFUSAL_HEADING })).toBeVisible();
});

/**
 * The compact viewport is set on the browser context, never with
 * page.setViewportSize() before a navigation: in Playwright's Firefox build
 * that pattern intermittently crashes the content process — also on the
 * pre-Stage-16 build, never with a context-level viewport (docs/STAGE16_REPORT.md,
 * "Firefox automation limitation").
 */
test.describe('compact 390px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('layouts have no horizontal overflow and no WCAG A/AA violations in every engine', { tag: ['@a11y', '@all-engines'] }, async ({ page, browserName }) => {
    const paths = expectsOpfs(browserName)
      ? [
          '/?seed=history&month=2026-08',
          '/transactions?seed=1',
          '/goals?seed=history',
          '/reports?month=2026-08&seed=reports',
          '/investments',
          '/settings?seed=1',
          '/plan',
          '/design-system',
        ]
      : ['/', '/transactions', '/settings', '/plan', '/design-system'];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 45_000 });
      if (!path.startsWith('/plan') && !path.startsWith('/design-system')) await waitForAppState(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
      // The mobile tab bar replaces the sidebar.
      await expect(page.locator('.meridian-tabbar')).toBeVisible();
      await expect(page.getByRole('complementary', { name: 'Primary' })).toBeHidden();
      await expectNoAxeViolations(page, `${path} · 390px`);
    }
  });
});

test('the states every engine can reach have no WCAG A/AA violations', { tag: ['@a11y', '@all-engines'] }, async ({ page, browserName }) => {
  if (!expectsOpfs(browserName)) {
    for (const path of ['/', '/transactions']) {
      await page.goto(path);
      await waitForAppState(page);
      await expect(page.getByRole('heading', { level: 1, name: REFUSAL_HEADING })).toBeVisible();
      await expectAccessibleInThemes(page, `Store refusal ${path}`);
    }
  }
  await page.goto('/plan');
  await expect(page.getByRole('heading', { level: 1, name: 'Plan' })).toBeVisible();
  await expectAccessibleInThemes(page, 'Plan placeholder');

  await page.goto('/design-system');
  await expect(page.getByRole('heading', { level: 1, name: 'Design system' })).toBeVisible();
  await expectAccessibleInThemes(page, 'Design-system preview');
  await page.getByRole('button', { name: 'Delete Sample coffee' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Delete sample record?' })).toBeVisible();
  // Last step: the compact pass resizes the page, and nothing navigates afterwards.
  await expectAccessibleInThemes(page, 'Confirmation dialog', { compact: true });
});
