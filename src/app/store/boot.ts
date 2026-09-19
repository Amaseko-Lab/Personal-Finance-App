/**
 * Application bootstrap: open the production Store, once.
 *
 * `bootStore()` is the single entry point the application uses to obtain its
 * Store. It is memoized at module scope because React StrictMode invokes
 * effects twice in development — opening a second OPFS worker per mount would
 * leak a worker and could interleave two handles on one database file.
 *
 * Order of operations:
 *   1. mark the attempt as started (clears any stale snapshot),
 *   2. open the Store (or fail loudly — never a partially-initialized app),
 *   3. optionally seed a known dataset (`?seed=1`, browser tests only),
 *   4. publish a state snapshot for browser verification.
 *
 * Steps 3 and 4 are observability and test setup. Neither is part of the Store
 * contract, so neither can fail the boot: a seeding error or a missing `#root`
 * must not stop a user from reaching their data.
 */

import { createBrowserStore, type Store } from '../../store';
import {
  readCounts,
  reportAppState,
  reportBootFailure,
  reportBootStarted,
  seedStoreIfRequested,
} from './state-reporter';

let bootPromise: Promise<Store> | null = null;
let seedPromise: Promise<boolean> | null = null;

const FORCE_FAILURE_PARAM = 'forceBootFailure';

/**
 * Opt-in failure injection, so the error surface can be verified in a real
 * browser (`?forceBootFailure=1`). Gated behind a URL param that a normal user
 * never hits; without it the app always tries to open the real database.
 */
function shouldForceBootFailure(): boolean {
  try {
    return new URLSearchParams(window.location.search).get(FORCE_FAILURE_PARAM) === '1';
  } catch {
    return false;
  }
}

/**
 * Open (or return) the application Store.
 *
 * Rejects on initialization failure and clears the memoized promise, so a
 * caller can offer an explicit retry rather than being stuck on a dead handle.
 */
export async function bootStore(): Promise<Store> {
  reportBootStarted();

  if (bootPromise === null) {
    if (shouldForceBootFailure()) {
      const forced = new Error('Simulated database failure (?forceBootFailure=1).');
      reportBootFailure(forced);
      throw forced;
    }
    bootPromise = createBrowserStore().catch((err: unknown) => {
      // Let a later attempt try again instead of caching the rejection forever.
      bootPromise = null;
      reportBootFailure(err);
      throw err;
    });
  }

  const store = await bootPromise;

  if (seedPromise === null) {
    seedPromise = (async () => {
      try {
        return (await seedStoreIfRequested(store)) !== null;
      } catch {
        // Seeding is opt-in test setup; a failure here is not a boot failure.
        return false;
      }
    })();
  }
  const seeded = await seedPromise;

  try {
    const counts = await readCounts(store);
    reportAppState({
      ok: true,
      backend: store.backend,
      schemaVersion: store.schemaVersion,
      accountCount: counts.accountCount,
      transactionCount: counts.transactionCount,
      seeded,
    });
  } catch {
    // Best-effort observability — never break a successful boot.
  }

  return store;
}

/** Test-only: drop the memoized promise so a fresh Store can be opened. */
export function resetStoreBootForTests(): void {
  bootPromise = null;
  seedPromise = null;
}
