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
import { StorageUnavailableError, isStorageUnavailableError } from '../persistence/errors';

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

/**
 * Browser OPFS-backed store in the dedicated DB worker. Fails clearly (throws
 * {@link StorageUnavailableError} with {@link OPFS_UNAVAILABLE_MESSAGE}) if the
 * browser lacks the OPFS APIs; it does not silently degrade to a non-durable
 * backend. Any other open failure propagates as its typed persistence error.
 */
export async function createBrowserStore(name = 'meridian.db'): Promise<Store> {
  const conn = openBrowserConnection(name);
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
    return await createStore({ connection: conn });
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
