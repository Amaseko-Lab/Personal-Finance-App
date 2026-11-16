import { test, expect, type Page } from '@playwright/test';
import { readAppState, waitForAppState, waitForReadyState, type AppStateReady } from './helpers';

/**
 * One tab at a time (design critique 2026-09-30, P1) — production build, real
 * OPFS, two tabs of one browser profile.
 *
 * The on-device database has one writer. A second tab used to fail with a raw
 * exception and a $0.00 figure rail; it now says the app is open in another
 * tab, shows no figure at all, and offers "Use here", which moves the app to
 * that tab (the first tab pauses) without losing anything. (Design round 4
 * removed the shell's figure rail, so these checks read the page itself: the
 * Overview shows figures only with a Store.)
 */

async function waitForReady(page: Page): Promise<AppStateReady> {
  await page.waitForFunction(() => document.getElementById('root')?.dataset.state === 'ready', undefined, {
    timeout: 45_000,
  });
  const state = await readAppState(page);
  if (state === null || !state.ok) throw new Error(`expected a ready Store, got ${JSON.stringify(state)}`);
  return state;
}

async function expectNoFigures(page: Page): Promise<void> {
  await expect(page.getByTestId('net-worth')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('$');
}

async function expectFigures(page: Page): Promise<void> {
  await expect(page.getByTestId('net-worth')).toContainText('$');
}

test('a second tab explains itself, can take the app over, and the first tab can take it back', async ({ context }) => {
  const first = await context.newPage();
  await first.goto('/?seed=1');
  const seeded = await waitForReadyState(first);
  expect(seeded.accountCount).toBeGreaterThan(0);
  await expectFigures(first);

  // The second tab is refused before it touches the database.
  const second = await context.newPage();
  await second.goto('/');
  const refused = await waitForAppState(second);
  expect(refused.ok).toBe(false);
  await expect(second.getByText('Meridian is open in another tab')).toBeVisible();
  await expect(second.getByText('Your local database could not be opened')).toHaveCount(0);
  await expectNoFigures(second);
  // The first tab carries on.
  await expectFigures(first);

  // "Use here" moves the app to the second tab; the first one pauses.
  await second.getByRole('button', { name: 'Use here' }).click();
  const moved = await waitForReady(second);
  expect(moved.accountCount).toBe(seeded.accountCount);
  expect(moved.transactionCount).toBe(seeded.transactionCount);
  await expectFigures(second);
  await expect(first.getByText('Meridian is now open in another tab')).toBeVisible();
  await expectNoFigures(first);

  // And back again: nothing is lost either way.
  await first.getByRole('button', { name: 'Use here' }).click();
  const back = await waitForReady(first);
  expect(back.accountCount).toBe(seeded.accountCount);
  expect(back.transactionCount).toBe(seeded.transactionCount);
  await expect(second.getByText('Meridian is now open in another tab')).toBeVisible();
  await expectNoFigures(second);
});
