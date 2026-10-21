import DbWorker from './db.worker.js?worker';
import { WorkerSqliteConnection, type WorkerConnectionOptions } from './worker-client';

/**
 * Open an OPFS-backed SQLite connection in the browser by spinning up the
 * dedicated DB worker. Vite's `?worker` import suffix bundles the worker graph
 * (SQLite-WASM + the `sqlite3.wasm` asset) into a dedicated worker chunk, so it
 * works identically in dev and the production static build.
 *
 * The returned connection is the same `SqliteConnection` the repositories are
 * written against; the production `createBrowserStore()` factory initializes
 * it through `createStore({ connection: conn })` (pragmas + migrations).
 */
export function openBrowserConnection(
  name = 'meridian.db',
  options: WorkerConnectionOptions = {},
): WorkerSqliteConnection {
  return new WorkerSqliteConnection(new DbWorker(), name, options);
}
