/**
 * Store factories.
 *
 * Two ways to obtain a {@link Store}:
 *
 * - `createMemoryStore()` — Node in-memory SQLite (Vitest tests, explicit
 *   demo/limited mode). No OPFS/worker/browser involved.
 * - `createBrowserStore(name?)` — OPFS-backed store in a dedicated Web Worker
 *   on the official `@sqlite.org/sqlite-wasm` `opfs-sahpool` VFS (browser).
 *
 * Both run the same initializer: enable foreign keys, run migrations, and
 * return a ready Store — or throw an explicit failure. A browser store NEVER
 * silently falls back to transient in-memory mode: if OPFS is unavailable the
 * worker reports `backend:'unavailable'` and we fail clearly rather than appear
 * durable when we are not. (A separate `createMemoryStore()` is the explicit
 * way to opt into non-durable storage.)
 */

import { openNodeConnection } from '../persistence/node/open-node';
import { openBrowserConnection } from '../persistence/browser/open-browser';
import { createStore, type Store } from './store';
import { acquireDatabaseTabLock } from '../persistence/browser/tab-lock';
import {
  DatabaseInUseError,
  type DatabaseMissingError,
  type DatabaseUnreadableError,
  StorageUnavailableError,
  isDatabaseInUseError,
  isStorageUnavailableError,
} from '../persistence/errors';

/**
 * Node in-memory SQLite store. Fresh, isolated database per call — ideal for
 * deterministic repository tests. This is also the explicit opt-in for a
 * labeled non-durable/limited mode; it is never chosen automatically.
 */
export async function createMemoryStore(): Promise<Store> {
  const conn = await openNodeConnection();
  return createStore({ connection: conn });
}

/**
 * The user-facing refusal when the browser has no usable origin-private file
 * system (cause + fix). Shown verbatim by the application's store-failure
 * screen. The explicit non-durable alternative for developers is
 * `createMemoryStore()`; it is never chosen automatically, so this message
 * does not offer it.
 */
export const OPFS_UNAVAILABLE_MESSAGE =
  'This browser does not provide the private on-device storage (the origin-private file system) ' +
  'that Meridian keeps your data in, so it will not open a store that could lose your data. ' +
  'Open Meridian in a current browser that supports it.';

export interface BrowserStoreOptions {
  /**
   * Ask the tab that has the database open to let go, and wait for it,
   * instead of refusing straight away (see `tab-lock.ts`).
   */
  readonly takeover?: boolean;
  /**
   * Called when another tab asks for the database. The owner should stop
   * using the Store and `close()` it; closing releases the database to that
   * tab once every in-flight transaction has finished.
   */
  readonly onReleaseRequested?: () => void;
  /**
   * Start again with a new, empty database although this device recorded one
   * that is now gone or empty ({@link DatabaseMissingError}). Only ever set by
   * a deliberate choice of the person; never as an automatic fallback.
   */
  readonly startFresh?: boolean;
}

/** Attempts to open the files while this tab holds the lock but they are still busy. */
const LOCKED_FILE_ATTEMPTS = 8;
const LOCKED_FILE_RETRY_MS = 250;

/**
 * Browser OPFS-backed store in the dedicated DB worker, opened only while this
 * tab holds the database's tab lock (one writer at a time). Fails clearly:
 * {@link DatabaseInUseError} when another tab has the database open,
 * {@link StorageUnavailableError} with {@link OPFS_UNAVAILABLE_MESSAGE} if the
 * browser lacks the OPFS APIs; it does not silently degrade to a non-durable
 * backend. Any other open failure propagates as its typed persistence error;
 * only {@link DatabaseInUseError} (files still being let go) is retried, never
 * a {@link DatabaseUnreadableError} or {@link DatabaseMissingError}.
 * Closing the Store releases the lock.
 */
export async function createBrowserStore(
  name = 'meridian.db',
  options: BrowserStoreOptions = {},
): Promise<Store> {
  const lock = await acquireDatabaseTabLock(name, { takeover: options.takeover === true });
  try {
    // A tab that has just let go (or crashed) may still be releasing the files
    // for a moment after its lock is released: try again briefly before
    // reporting the database as busy.
    for (let attempt = 1; ; attempt += 1) {
      try {
        const store = await openBrowserStore(name, options.startFresh === true, () => lock.release());
        if (options.onReleaseRequested !== undefined) lock.onReleaseRequested(options.onReleaseRequested);
        return store;
      } catch (err) {
        if (!isDatabaseInUseError(err) || attempt >= LOCKED_FILE_ATTEMPTS) throw err;
        await new Promise((resolve) => setTimeout(resolve, LOCKED_FILE_RETRY_MS));
      }
    }
  } catch (err) {
    await lock.release();
    // Still busy after this tab asked for it: the holder is not answering.
    if (isDatabaseInUseError(err) && options.takeover === true) throw new DatabaseInUseError('no-response', err.message);
    throw err;
  }
}

async function openBrowserStore(name: string, startFresh: boolean, onClosed: () => Promise<void>): Promise<Store> {
  const conn = openBrowserConnection(name, { allowMissing: startFresh });
  // Any failure to open — a rejected `ready()` (the worker's typed open error),
  // an unavailable backend, or a failed initializer/migration — closes the
  // connection, terminating the worker, so a retry never competes with a
  // leaked worker for the same OPFS files.
  try {
    // Surface backend availability up-front so unavailability is a clear,
    // early failure rather than a late mystery mid-write.
    let backend: string;
    try {
      backend = await conn.ready();
    } catch (err) {
      // The worker classified the environment as lacking OPFS: replace the
      // technical message with the user-facing refusal, keeping it as `cause`.
      if (isStorageUnavailableError(err)) throw opfsUnavailable(err);
      throw err;
    }
    if (backend === 'unavailable') throw opfsUnavailable();
    const store = await createStore({ connection: conn, onClosed });
    // Opened and migrated: from now on, missing files here are refused, not
    // replaced by an empty database.
    await conn.markPresent();
    return store;
  } catch (err) {
    await conn.close().catch(() => undefined);
    throw err;
  }
}

function opfsUnavailable(cause?: unknown): StorageUnavailableError {
  const refusal = new StorageUnavailableError(OPFS_UNAVAILABLE_MESSAGE);
  if (cause !== undefined) refusal.cause = cause;
  return refusal;
}
