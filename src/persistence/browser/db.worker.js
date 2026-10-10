/**
 * Dedicated Web Worker that hosts the entire SQLite-WASM engine on the OPFS
 * persistence backend — keeping SQLite off the main UI thread (and enabling
 * OPFS at all, since the OPFS VFSes require a worker context).
 *
 * This file is intentionally plain JavaScript so Vite emits a `.js`-suffixed
 * worker chunk (a `.ts` worker chunk is served with the wrong MIME type by
 * many static hosts, which breaks module workers) and so we can import the
 * `sqlite3.wasm` as a Vite asset URL (`?url`) and hand it to the engine via
 * `locateFile`.
 *
 * OPFS backend selection:
 *  - `OpfsDb` (the default `opfs` VFS) is used only when the document is
 *    cross-origin isolated (`globalThis.crossOriginIsolated`), because it
 *    requires `SharedArrayBuffer` (COOP/COEP headers) + an async-proxy
 *    sub-worker, in exchange for multi-tab concurrency.
 *  - otherwise `opfs-sahpool` (`OpfsSAHPoolDb`) is the zero-header, zero-proxy
 *    primary — no COOP/COEP, no async-proxy worker; works on Safari ≥ 16.4;
 *    single-tab. This is the backend the spike proves across reload.
 *  - if OPFS itself is unavailable (`Missing required OPFS APIs`), `open`
 *    fails with code `WORKER_UNSUPPORTED_ENVIRONMENT` and the app must refuse
 *    non-durable storage.
 *  - if another tab or worker holds the pool's files, `open` fails with code
 *    `WORKER_DATABASE_LOCKED` before the pool is installed (see
 *    `assertSahPoolFree`); `close` releases the files before replying.
 *  - if the files cannot be read, or the install fails after that check,
 *    `open` fails with `WORKER_DATABASE_UNREADABLE` and the files are left
 *    as they are (the build-time `sahpool-install-guard` keeps sqlite-wasm
 *    from deleting them).
 *  - if a database was recorded here (the presence marker, written by the
 *    `markPresent` op after the first successful open and migration) but is
 *    gone or empty, `open` fails with `WORKER_DATABASE_MISSING` instead of
 *    creating an empty one, unless the request says `allowMissing`.
 *    See `sahpool-open.ts`.
 *
 * RPC: one message = one op, executed strictly in order over a FIFO queue so a
 * client's `BEGIN → writes → COMMIT` sequence runs on the single DB handle in
 * exactly that order.
 *   req  { id, op, sql?, params?, rows?, version?, allowMissing? }
 *   resp { id, ok:true, value? } | { id, ok:false, error }
 */
import sqlite3Init from '@sqlite.org/sqlite-wasm';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { Oo1SqliteConnection } from '../sqlite/oo1-connection';
import {
  DatabaseMissingError,
  hasPresenceMarker,
  openSahPool,
  releasePool,
  writePresenceMarker,
} from './sahpool-open';

let conn = null;
/** close was handled: the worker is finished and answers no further op. */
let closed = false;
let poolUtil = null;
let opfsBackend = 'unavailable';
/** The presence marker is written (found at open, or written by `markPresent`). */
let recorded = false;
const filename = '/meridian.db';

/**
 * The origin-private file system APIs every OPFS VFS needs — the same set
 * sqlite-wasm checks before it tosses `Missing required OPFS APIs.`. Checked up
 * front so an engine without them (e.g. no `navigator.storage`) is refused
 * immediately and unambiguously, before the WASM engine is even loaded.
 */
function missingOpfsApis() {
  const missing = [];
  if (!globalThis.FileSystemHandle) missing.push('FileSystemHandle');
  if (!globalThis.FileSystemDirectoryHandle) missing.push('FileSystemDirectoryHandle');
  if (!globalThis.FileSystemFileHandle?.prototype?.createSyncAccessHandle) {
    missing.push('FileSystemFileHandle.createSyncAccessHandle');
  }
  if (typeof globalThis.navigator?.storage?.getDirectory !== 'function') {
    missing.push('navigator.storage.getDirectory');
  }
  return missing;
}

async function init(allowMissing = false) {
  const missing = missingOpfsApis();
  if (missing.length > 0) {
    // Classified as WORKER_UNSUPPORTED_ENVIRONMENT; the app refuses to open.
    throw new Error(`Missing required OPFS APIs: ${missing.join(', ')}`);
  }
  const sqlite3 = await sqlite3Init({
    locateFile: (path) => (path === 'sqlite3.wasm' ? wasmUrl : path),
  });

  const root = await navigator.storage.getDirectory();

  // The default `opfs` VFS needs SharedArrayBuffer (cross-origin isolation).
  if (globalThis.crossOriginIsolated === true && sqlite3.oo1.OpfsDb) {
    recorded = await hasPresenceMarker(root, filename);
    if (recorded && !allowMissing && !(await rootFileExists(root, filename))) {
      throw new DatabaseMissingError(`${filename} is gone`);
    }
    conn = new Oo1SqliteConnection(new sqlite3.oo1.OpfsDb(filename), 'opfs', filename);
    opfsBackend = 'opfs';
    await refuseEmpty(recorded && !allowMissing);
    return;
  }
  // `opfs-sahpool`: no headers, no SharedArrayBuffer, no async-proxy worker.
  // It must be installed explicitly; see `openSahPool` for what it refuses.
  const opened = await openSahPool({
    root,
    install: () => sqlite3.installOpfsSAHPoolVfs({}),
    filename,
    allowMissing,
  });
  poolUtil = opened.pool;
  recorded = opened.recorded;
  conn = new Oo1SqliteConnection(new poolUtil.OpfsSAHPoolDb(filename), 'opfs-sahpool', filename);
  opfsBackend = 'opfs-sahpool';
  await refuseEmpty(opened.expectExisting);
}

/** A recorded database that opens empty (never migrated) is missing, not new. */
async function refuseEmpty(expectExisting) {
  if (!expectExisting || (await conn.userVersion()) > 0) return;
  await release();
  throw new DatabaseMissingError(`${filename} is empty`);
}

async function rootFileExists(root, name) {
  try {
    await root.getFileHandle(name.replace(/^\/+/, ''));
    return true;
  } catch (err) {
    if (err && err.name === 'NotFoundError') return false;
    throw err;
  }
}

/** Close the database and hand the pool's access handles back. */
async function release() {
  if (conn) await conn.close();
  conn = null;
  // Now, not whenever the terminated worker is torn down, so the tab that
  // takes over can open the files at once.
  if (poolUtil) {
    releasePool(poolUtil);
    poolUtil = null;
  }
}

async function requireConn() {
  if (closed) throw new Error('DB has been closed');
  if (!conn) await init();
  if (!conn) throw new Error(`OPFS persistent backend unavailable (backend='${opfsBackend}')`);
  return conn;
}

// Classify a worker-side error into a stable machine-readable code (#27).
// Distinguishes the cases the application must branch on: init/environment
// failure, migration failure, constraint violation, or generic persistence.
function classifyError(err) {
  const msg = err && err.message ? `${err.name}: ${err.message}` : String(err);
  // The open refusals come first: their messages also name OPFS, and an
  // unreadable one may quote a busy-handle error from inside the install.
  if (err && err.name === 'DatabaseMissingError') return { error: msg, code: 'WORKER_DATABASE_MISSING' };
  if (err && err.name === 'DatabaseUnreadableError') {
    return { error: msg, code: 'WORKER_DATABASE_UNREADABLE', filesPresent: err.filesPresent };
  }
  // Another tab holds the files: found by the check before the install, so
  // the pool was never touched and a retry is safe.
  if (err && err.name === 'DatabaseLockedError') return { error: msg, code: 'WORKER_DATABASE_LOCKED' };
  if (reqIsUnsupported(msg) || msg.includes('OPFS persistent backend unavailable')) {
    return { error: msg, code: 'WORKER_UNSUPPORTED_ENVIRONMENT' };
  }
  if (reqIsInit(msg) || msg.includes('sqlite3Init') || msg.includes('could not locate WASM')) {
    return { error: msg, code: 'WORKER_INIT_FAILED' };
  }
  if (msg.includes('migration') || /v\d+ to v\d+/.test(msg)) {
    return { error: msg, code: 'WORKER_MIGRATION_FAILED' };
  }
  // SQLite error codes: 19 = constraint, 2067 = FK, 1555 = uniqueness, 275 = CHECK.
  const sqliteCode = err && typeof err.resultCode === 'number' ? err.resultCode : null;
  if (sqliteCode === 19 || sqliteCode === 2067 || sqliteCode === 7875 || sqliteCode === 1555 || sqliteCode === 275) {
    return { error: msg, code: 'WORKER_CONSTRAINT_VIOLATION' };
  }
  if (msg.includes('closed') || msg.includes('DB has been closed')) {
    return { error: msg, code: 'WORKER_CLOSED' };
  }
  return { error: msg, code: 'WORKER_PERSISTENCE_FAILED' };
}

async function handle(req) {
  try {
    // After close the worker never reopens: every op, even open, is refused.
    if (closed) throw new Error('DB has been closed');
    if (req.op === 'open') {
      await init(req.allowMissing === true);
      return { id: req.id, ok: true, value: { backend: opfsBackend, hasConnection: conn !== null } };
    }
    if (req.op === 'close') {
      await release();
      closed = true;
      return { id: req.id, ok: true };
    }
    if (req.op === 'markPresent') {
      // After the first successful open and migration: from now on a missing
      // or empty database here is refused, never silently recreated.
      await requireConn();
      if (!recorded) await writePresenceMarker(await navigator.storage.getDirectory(), filename);
      recorded = true;
      return { id: req.id, ok: true };
    }
    const c = await requireConn();
    switch (req.op) {
      case 'exec': await c.exec(req.sql); return { id: req.id, ok: true };
      case 'all': return { id: req.id, ok: true, value: await c.all(req.sql, req.params) };
      case 'get': return { id: req.id, ok: true, value: (await c.get(req.sql, req.params)) ?? null };
      case 'run': await c.run(req.sql, req.params); return { id: req.id, ok: true };
      case 'runMany': await c.runMany(req.sql, req.rows ?? []); return { id: req.id, ok: true };
      case 'userVersion': return { id: req.id, ok: true, value: await c.userVersion() };
      case 'setUserVersion': await c.setUserVersion(req.version ?? 0); return { id: req.id, ok: true };
      case 'integrityCheck': return { id: req.id, ok: true, value: await c.integrityCheck() };
      default: return { id: req.id, ok: false, code: 'WORKER_INVALID_INPUT', error: `unknown op '${req.op}'` };
    }
  } catch (err) {
    return { id: req.id, ok: false, ...classifyError(err) };
  }
}

function reqIsInit(msg) {
  return /init|initialize|opfs|O.isSharedArrayBuffer|SharedArrayBuffer|installOpfs/.test(msg);
}
function reqIsUnsupported(msg) {
  // `Missing required OPFS APIs` is both our up-front capability check and
  // sqlite-wasm's own opfs-sahpool check: no usable origin-private file system.
  return /not available|unavailable|not supported|unsupported|Missing required OPFS APIs/.test(msg);
}

// Serial FIFO queue so message order == execution order.
let queue = Promise.resolve();
self.onmessage = (event) => {
  const req = event.data;
  queue = queue.then(async () => {
    const resp = await handle(req);
    self.postMessage(resp);
  });
};