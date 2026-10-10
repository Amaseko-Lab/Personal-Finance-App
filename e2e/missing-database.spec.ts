import { test, expect, type Page } from '@playwright/test';
import { waitForAppState, waitForReadyState } from './helpers';

/**
 * A database this device recorded is never silently replaced by an empty one
 * (security audit 2026-10). After the first open the worker records a presence
 * marker beside the `opfs-sahpool` directory; if the pool is then deleted, the
 * next open refuses with a plain message, and an empty database is created
 * only after the person confirms a fresh start.
 */

const MARKER = '.meridian.db.exists';
const POOL = '.opfs-sahpool';

async function opfsEntries(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    return names.sort();
  });
}

/** Delete the pool directory once the app's worker has let go of its files. */
async function deletePool(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async (pool) => {
          try {
            await (await navigator.storage.getDirectory()).removeEntry(pool, { recursive: true });
            return 'deleted';
          } catch (err) {
            return String(err);
          }
        }, POOL),
      { timeout: 15_000 },
    )
    .toBe('deleted');
}

test('a deleted database is refused, not recreated, until a confirmed fresh start', async ({ page }) => {
  await page.goto('/');
  await waitForReadyState(page);
  expect(await opfsEntries(page)).toEqual(expect.arrayContaining([MARKER, POOL]));

  // Leave the app (its worker closes) and delete the database files behind it.
  await page.goto('/offline.html');
  await deletePool(page);
  expect(await opfsEntries(page)).not.toContain(POOL);

  await page.goto('/');
  const refused = await waitForAppState(page);
  expect(refused.ok).toBe(false);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Meridian can’t find your data on this device');
  await expect(alert).toContainText('has not created a new, empty one');
  // Nothing was created in its place.
  expect(await opfsEntries(page)).not.toContain(POOL);

  // Reloading does not wear the refusal down.
  await page.reload();
  expect((await waitForAppState(page)).ok).toBe(false);
  expect(await opfsEntries(page)).not.toContain(POOL);

  // A fresh start is a confirmed, two-step choice.
  await page.getByRole('button', { name: 'Start again…' }).click();
  await page.getByRole('button', { name: 'Start with an empty database' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const fresh = await waitForReadyState(page);
  expect(fresh.accountCount).toBe(0);
  expect(await opfsEntries(page)).toEqual(expect.arrayContaining([MARKER, POOL]));

  // The new database is the recorded one now: it reopens normally.
  await page.reload();
  expect((await waitForReadyState(page)).ok).toBe(true);
});
