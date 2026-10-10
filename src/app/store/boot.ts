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
 *
 * One tab at a time: the database is open in at most one tab. When another tab
 * asks for it (`bootStore({ takeover: true })` there), this tab hands it over:
 * listeners registered with {@link onStoreHandedOver} hear a
 * `DatabaseInUseError('handed-over')` first, so the UI stops using the Store,
 * then the Store is closed — after every in-flight transaction — which
 * releases the database to the other tab.
 */

import { createBrowserStore, DatabaseInUseError, type Store } from '../../store';
import {
  readCounts,
  reportAppState,
  reportBootFailure,
  reportBootStarted,
  seedStoreIfRequested,
} from './state-reporter';

let bootPromise: Promise<Store> | null = null;
let seedPromise: Promise<boolean> | null = null;
const handOverListeners = new Set<(error: Error) => void>();

const FORCE_FAILURE_PARAM = 'forceBootFailure';

/** How a boot attempt opens the database. */
export interface BootOptions {
  /** Ask the tab that has the database open to hand it to this tab. */
  readonly takeover?: boolean;
  /** Start with an empty database although the recorded one is missing (a confirmed choice). */
  readonly startFresh?: boolean;
}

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
 * Run `listener` when this tab hands its database to another tab. Returns an
 * unsubscribe function.
 */
export function onStoreHandedOver(listener: (error: Error) => void): () => void {
  handOverListeners.add(listener);
  return () => {
    handOverListeners.delete(listener);
  };
}

/** Another tab asked for the database: stop using it here, then close it. */
async function handOver(opening: Promise<Store>): Promise<void> {
  if (bootPromise !== opening) return; // already handed over
  bootPromise = null;
  const handedOver = new DatabaseInUseError('handed-over');
  reportBootFailure(handedOver);
  for (const listener of [...handOverListeners]) listener(handedOver);
  const store = await opening;
  // Closing waits for in-flight transactions and refuses new ones; the
  // database is released to the other tab once the connection has closed.
  await store.close().catch(() => undefined);
}

/**
 * Open (or return) the application Store.
 *
 * Rejects on initialization failure and clears the memoized promise, so a
 * caller can offer an explicit retry rather than being stuck on a dead handle.
 */
export async function bootStore(options: BootOptions = {}): Promise<Store> {
  reportBootStarted();

  if (bootPromise === null) {
    if (shouldForceBootFailure()) {
      const forced = new Error('Simulated database failure (?forceBootFailure=1).');
      reportBootFailure(forced);
      throw forced;
    }
    const opening: Promise<Store> = createBrowserStore('meridian.db', {
      takeover: options.takeover === true,
      startFresh: options.startFresh === true,
      // Deferred: `opening` is assigned once createBrowserStore() returns.
      onReleaseRequested: () => queueMicrotask(() => void handOver(opening)),
    }).catch((err: unknown) => {
      // Let a later attempt try again instead of caching the rejection forever.
      if (bootPromise === opening) bootPromise = null;
      reportBootFailure(err);
      throw err;
    });
    bootPromise = opening;
  }

  const current = bootPromise;
  const store = await current;
  const assertStillOurs = (): void => {
    // Handed to another tab while this attempt was finishing.
    if (bootPromise !== current) throw new DatabaseInUseError('handed-over');
  };
  assertStillOurs();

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
  assertStillOurs();

  try {
    const counts = await readCounts(store);
    assertStillOurs();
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
  assertStillOurs();

  return store;
}

/** Test-only: drop the memoized promise so a fresh Store can be opened. */
export function resetStoreBootForTests(): void {
  bootPromise = null;
  seedPromise = null;
  handOverListeners.clear();
}
