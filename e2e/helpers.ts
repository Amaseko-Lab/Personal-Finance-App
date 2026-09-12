/**
 * Shared Playwright helpers.
 *
 * Lives here, not in `src/`, so the application bundle never imports a test
 * runner. The app's side of the contract is `reportAppState()`, which writes
 * `data-state` / `data-state-json` onto `#root`; these helpers only read it.
 */

import { type Page } from '@playwright/test';

/** The successful snapshot. */
export type AppStateReady = Extract<AppState, { ok: true }>;

/** Shape published by `src/app/store/state-reporter.ts`. */
export type AppState =
  | {
      readonly ok: true;
      readonly backend: string;
      readonly schemaVersion: number;
      readonly accountCount: number;
      readonly transactionCount: number;
      readonly seeded: boolean;
    }
  | { readonly ok: false; readonly error: string };

/** The snapshot currently on `#root`, or `null` before the first boot attempt. */
export async function readAppState(page: Page): Promise<AppState | null> {
  return page.evaluate(() => {
    const raw = document.getElementById('root')?.dataset.stateJson;
    return raw === undefined ? null : (JSON.parse(raw) as AppState);
  });
}

/** Wait until a boot attempt has produced a snapshot (ready or error). */
export async function waitForAppState(page: Page, timeout = 45_000): Promise<AppState> {
  await page.waitForFunction(
    () => {
      const state = document.getElementById('root')?.dataset.state;
      return state !== undefined && state !== 'loading';
    },
    undefined,
    { timeout },
  );
  const state = await readAppState(page);
  if (state === null) throw new Error('App reported a boot state with no snapshot.');
  return state;
}

/** Snapshot, failing the test clearly if the boot did not succeed. */
export async function waitForReadyState(
  page: Page,
  timeout = 45_000,
): Promise<AppStateReady> {
  const state = await waitForAppState(page, timeout);
  if (!state.ok) {
    throw new Error(`Store initialization failed: ${state.error}`);
  }
  return state;
}

/** Load the Transactions screen with the opt-in deterministic dataset. */
export async function gotoSeededTransactions(page: Page): Promise<void> {
  await page.goto('/transactions?seed=1');
  await waitForReadyState(page);
}