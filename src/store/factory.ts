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
import { DatabaseOpenError } from '../persistence/errors';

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
 * Browser OPFS-backed store in the dedicated DB worker. Fails clearly (throws
 * {@link DatabaseOpenError}) if OPFS persistent storage is unavailable; it does
 * not silently degrade to a non-durable backend.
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
    const backend = await conn.ready();
    if (backend === 'unavailable') {
      throw new DatabaseOpenError(
        'OPFS persistent storage is unavailable in this browser/context; refusing to open a ' +
          'non-durable store. Use createMemoryStore() only for an explicit demo/limited mode.',
      );
    }
    return await createStore({ connection: conn });
  } catch (err) {
    await conn.close().catch(() => undefined);
    throw err;
  }
}