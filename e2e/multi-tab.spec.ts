import { test, expect, type Page } from '@playwright/test';
import { readAppState, waitForAppState, waitForReadyState, type AppStateReady } from './helpers';

/**
 * One tab at a time (design critique 2026-09-30, P1) — production build, real
 * OPFS, two tabs of one browser profile.
 *
 * The on-device database has one writer. A second tab used to fail with a raw
 * exception and a $0.00 rail; it now says the app is open in another tab,
 * shows em dashes in the rail, and offers "Use here", which moves the app to
 * that tab (the first tab pauses) without losing anything.
 */

async function waitForReady(page: Page): Promise<AppStateReady> {
  await page.waitForFunction(() => document.getElementById('root')?.dataset.state === 'ready', undefined, {
    timeout: 45_000,
  });
  const state = await readAppState(page);
  if (state === null || !state.ok) throw new Error(`expected a ready Store, got ${JSON.stringify(state)}`);
  return state;
}

async function expectRailEmpty(page: Page): Promise<void> {
  const rail = page.getByTestId('telemetry-rail');
  await expect(rail).toContainText('—');
  await expect(rail).not.toContainText('$');
}

test('a second tab explains itself, can take the app over, and the first tab can take it back', async ({ context }) => {
  const first = await context.newPage();
  await first.goto('/?seed=1');
  const seeded = await waitForReadyState(first);
  expect(seeded.accountCount).toBeGreaterThan(0);
  await expect(first.getByTestId('telemetry-rail')).toContainText('$');

  // The second tab is refused before it touches the database.
  const second = await context.newPage();
  await second.goto('/');
  const refused = await waitForAppState(second);
  expect(refused.ok).toBe(false);
  await expect(second.getByText('Meridian is open in another tab')).toBeVisible();
  await expect(second.getByText('Your local database could not be opened')).toHaveCount(0);
  await expectRailEmpty(second);
  // The first tab carries on.
  await expect(first.getByTestId('telemetry-rail')).toContainText('$');

  // "Use here" moves the app to the second tab; the first one pauses.
  await second.getByRole('button', { name: 'Use here' }).click();
  const moved = await waitForReady(second);
  expect(moved.accountCount).toBe(seeded.accountCount);
  expect(moved.transactionCount).toBe(seeded.transactionCount);
  await expect(second.getByTestId('telemetry-rail')).toContainText('$');
  await expect(first.getByText('Meridian is now open in another tab')).toBeVisible();
  await expectRailEmpty(first);

  // And back again: nothing is lost either way.
  await first.getByRole('button', { name: 'Use here' }).click();
  const back = await waitForReady(first);
  expect(back.accountCount).toBe(seeded.accountCount);
  expect(back.transactionCount).toBe(seeded.transactionCount);
  await expect(second.getByText('Meridian is now open in another tab')).toBeVisible();
  await expectRailEmpty(second);
});
