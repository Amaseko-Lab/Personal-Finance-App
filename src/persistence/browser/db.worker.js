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
 *
 * RPC: one message = one op, executed strictly in order over a FIFO queue so a
 * client's `BEGIN → writes → COMMIT` sequence runs on the single DB handle in
 * exactly that order.
 *   req  { id, op, sql?, params?, rows?, version? }
 *   resp { id, ok:true, value? } | { id, ok:false, error }
 */
import sqlite3Init from '@sqlite.org/sqlite-wasm';
import wasmUrl from '@sqlite.org/sqlite-wasm/sqlite3.wasm?url';
import { Oo1SqliteConnection } from '../sqlite/oo1-connection';

let conn = null;
let poolUtil = null;
let opfsBackend = 'unavailable';
const filename = '/meridian.db';

/** Where `opfs-sahpool` keeps its files (sqlite-wasm's defaults; never change). */
const SAHPOOL_DIR = '.opfs-sahpool';
const SAHPOOL_FILES_DIR = '.opaque';

/** Raised when another tab or worker holds the pool's files. */
class DatabaseLockedError extends Error {
  constructor(detail) {
    super(`Database locked: its files are open in another tab or worker (${detail})`);
    this.name = 'DatabaseLockedError';
  }
}

/**
 * Check that no other tab or worker holds the pool's files before installing
 * `opfs-sahpool`. When the install fails to get a file's access handle,
 * sqlite-wasm removes the whole pool directory as cleanup; that is refused only
 * while the other holder keeps its handles. So a busy file is reported here and
 * the install never runs. The app's Web Lock (`tab-lock.ts`) normally keeps a
 * second tab from getting this far; this covers a holder outside that protocol.
 */
async function assertSahPoolFree() {
  let files;
  try {
    const root = await navigator.storage.getDirectory();
    files = await (await root.getDirectoryHandle(SAHPOOL_DIR)).getDirectoryHandle(SAHPOOL_FILES_DIR);
  } catch {
    return; // nothing stored yet
  }
  for await (const [, handle] of files) {
    if (handle.kind !== 'file') continue;
    let access;
    try {
      access = await handle.createSyncAccessHandle();
    } catch (err) {
      throw new DatabaseLockedError(err && err.name ? err.name : String(err));
    }
    access.close();
  }
}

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

async function init() {
  const missing = missingOpfsApis();
  if (missing.length > 0) {
    // Classified as WORKER_UNSUPPORTED_ENVIRONMENT; the app refuses to open.
    throw new Error(`Missing required OPFS APIs: ${missing.join(', ')}`);
  }
  const sqlite3 = await sqlite3Init({
    locateFile: (path) => (path === 'sqlite3.wasm' ? wasmUrl : path),
  });

  // The default `opfs` VFS needs SharedArrayBuffer (cross-origin isolation).
  if (globalThis.crossOriginIsolated === true && sqlite3.oo1.OpfsDb) {
    conn = new Oo1SqliteConnection(new sqlite3.oo1.OpfsDb(filename), 'opfs', filename);
    opfsBackend = 'opfs';
    return;
  }
  // `opfs-sahpool`: no headers, no SharedArrayBuffer, no async-proxy worker.
  // It must be installed explicitly; a rejection means OPFS is unavailable.
  await assertSahPoolFree();
  poolUtil = await sqlite3.installOpfsSAHPoolVfs({});
  conn = new Oo1SqliteConnection(new poolUtil.OpfsSAHPoolDb(filename), 'opfs-sahpool', filename);
  opfsBackend = 'opfs-sahpool';
}

async function requireConn() {
  if (!conn) await init();
  if (!conn) throw new Error(`OPFS persistent backend unavailable (backend='${opfsBackend}')`);
  return conn;
}

// Classify a worker-side error into a stable machine-readable code (#27).
// Distinguishes the cases the application must branch on: init/environment
// failure, migration failure, constraint violation, or generic persistence.
function classifyError(err, op) {
  const msg = err && err.message ? `${err.name}: ${err.message}` : String(err);
  // Another tab holds the files (checked first: the message also names OPFS).
  // A busy access handle only means that while opening.
  if (/DatabaseLockedError/.test(msg) || (op === 'open' && /NoModificationAllowedError|Access Handles cannot be created/.test(msg))) {
    return { error: msg, code: 'WORKER_DATABASE_LOCKED' };
  }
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
    if (req.op === 'open') {
      await init();
      return { id: req.id, ok: true, value: { backend: opfsBackend, hasConnection: conn !== null } };
    }
    if (req.op === 'close') {
      if (conn) await conn.close();
      conn = null;
      // Hand the pool's access handles back now, not whenever the terminated
      // worker is torn down, so the tab that takes over can open them at once.
      if (poolUtil) {
        try {
          poolUtil.pauseVfs();
        } catch {
          /* the handles are released when the worker is terminated */
        }
        poolUtil = null;
      }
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
    const { error, code } = classifyError(err, req.op);
    return { id: req.id, ok: false, error, code };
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