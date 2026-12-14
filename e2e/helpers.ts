/**
 * Shared Playwright helpers.
 *
 * Lives here, not in `src/`, so the application bundle never imports a test
 * runner. The app's side of the contract is `reportAppState()`, which writes
 * `data-state` / `data-state-json` onto `#root`; these helpers only read it.
 */

import { expect, type Locator, type Page } from '@playwright/test';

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

/**
 * Wait until every finite animation on the page has finished. The redesign's cards rise in one by one
 * (m-rise); an audit taken mid-fade would read the text at part opacity. Endless ones (loading shimmer) are ignored.
 */
export async function settled(page: Page, timeout = 10_000): Promise<void> {
  await page.waitForFunction(
    () => document.getAnimations().every((animation) =>
      animation.playState !== 'running' || animation.effect?.getComputedTiming().iterations === Infinity),
    undefined,
    { timeout },
  );
}

/** Load the Transactions screen with the opt-in deterministic dataset. */
export async function gotoSeededTransactions(page: Page): Promise<void> {
  await page.goto('/transactions?seed=1');
  await waitForReadyState(page);
}

/** What the real browser reports once the production service worker controls the page. */
export interface ServiceWorkerReadiness {
  readonly scope: string;
  readonly scriptURL: string;
  readonly updateViaCache: string;
  /** Every Cache Storage cache on the origin (Meridian creates only its shell cache). */
  readonly cacheNames: readonly string[];
  /** Pathnames stored in the single Meridian shell cache, sorted. */
  readonly cachedPaths: readonly string[];
}

/**
 * Wait until the production service worker is registered, activated and
 * controlling this page, then report its registration and shell-cache
 * contents. This is application-shell readiness only; it is never evidence
 * that financial data survived (that lives in OPFS and is read via the Store).
 */
export async function waitForServiceWorkerControl(
  page: Page,
  timeout = 45_000,
): Promise<ServiceWorkerReadiness> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration('/');
          return (
            registration?.active?.state === 'activated' &&
            navigator.serviceWorker.controller !== null
          );
        }),
      { timeout },
    )
    .toBe(true);

  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (registration?.active == null) throw new Error('No active service worker registration.');
    const cacheNames = await caches.keys();
    const shell = cacheNames.filter((name) => name.startsWith('meridian-shell-'));
    const cachedPaths =
      shell.length === 1
        ? (await (await caches.open(shell[0]!)).keys()).map((request) => new URL(request.url).pathname).sort()
        : [];
    return {
      scope: registration.scope,
      scriptURL: registration.active.scriptURL,
      updateViaCache: registration.updateViaCache,
      cacheNames,
      cachedPaths,
    };
  });
}

const OFFLINE_CONDITIONS = { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
const ONLINE_CONDITIONS = { ...OFFLINE_CONDITIONS, offline: false };

/**
 * Real browser-context offline mode that survives full document loads.
 *
 * `context.setOffline(true)` blocks the network for every later document, but
 * Chromium resets the *emulated* `navigator.onLine` to `true` in a document
 * loaded after the switch (a real offline device reports `false` at launch).
 * `assertOffline()` re-sends the same DevTools network condition Playwright's
 * `setOffline` uses — it never scripts `navigator.onLine` — and proves the
 * network is genuinely unreachable with a real request.
 */
export async function browserOffline(page: Page): Promise<{
  readonly assertOffline: () => Promise<void>;
  readonly goOnline: () => Promise<void>;
}> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await page.context().setOffline(true);

  return {
    async assertOffline() {
      await cdp.send('Network.emulateNetworkConditions', OFFLINE_CONDITIONS);
      const probe = await page.evaluate(async () => {
        try {
          await fetch(`/sw.js?offline-probe=${Date.now()}`, { cache: 'no-store' });
          return { onLine: navigator.onLine, reachable: true };
        } catch {
          return { onLine: navigator.onLine, reachable: false };
        }
      });
      expect(probe).toEqual({ onLine: false, reachable: false });
    },
    async goOnline() {
      await cdp.send('Network.emulateNetworkConditions', ONLINE_CONDITIONS);
      await page.context().setOffline(false);
    },
  };
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Picks `YYYY-MM` with a page's MonthNav picker by keyboard only (focus and
 * Enter, no pointer), so every journey that uses it also proves the picker
 * works for keyboard users: open the month button (`buttonId`, the MonthNav
 * `id`), step to the year, pick the month. The picker closes and focus
 * returns to the month button.
 */
export async function pickMonth(page: Page, buttonId: string, value: string): Promise<void> {
  const [year, monthNumber] = value.split('-').map(Number) as [number, number];
  const press = async (control: ReturnType<Page['locator']>): Promise<void> => {
    await control.focus();
    await expect(control).toBeFocused();
    await page.keyboard.press('Enter');
  };
  const trigger = page.locator(`#${buttonId}`);
  await press(trigger);
  const picker = page.getByRole('dialog', { name: 'Choose a month' });
  // Opens on the selected month, which has focus.
  await expect(picker.getByRole('button', { pressed: true })).toBeFocused();
  const shownYear = Number((await picker.getByRole('group').getAttribute('aria-label'))?.replace('Months in ', ''));
  const step = picker.getByRole('button', { name: year < shownYear ? 'Previous year' : 'Next year' });
  for (let i = 0; i < Math.abs(year - shownYear); i++) await press(step);
  await expect(picker.getByRole('group', { name: `Months in ${year}` })).toBeVisible();
  await press(picker.getByRole('button', { name: `${MONTH_NAMES[monthNumber - 1]} ${year}` }));
  await expect(picker).toBeHidden();
  await expect(trigger).toBeFocused();
}

/**
 * Transactions header: Import and Scan receipt are header buttons from 768px
 * up and live inside the More dialog below it. Returns the header control that
 * opened the dialog, which is where focus comes back to.
 */
export async function openTransactionsAction(page: Page, name: 'Import' | 'Scan receipt', keyboard = false): Promise<Locator> {
  const phone = (page.viewportSize()?.width ?? 1280) < 768;
  const press = async (control: Locator): Promise<void> => {
    if (!keyboard) return control.click();
    await control.focus();
    await expect(control).toBeFocused();
    await page.keyboard.press('Enter');
  };
  // Phone (board: Activity): the ledger's other actions sit under "More actions" in the Filter and sort sheet.
  const header = page.getByRole('main').getByRole('button', { name: phone ? 'Filter and sort' : name, exact: true });
  await press(header);
  if (phone) {
    await press(page.getByRole('dialog', { name: 'Filter and sort' }).getByRole('button', { name: 'More actions', exact: true }));
    await press(page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name, exact: true }));
  }
  return header;
}
