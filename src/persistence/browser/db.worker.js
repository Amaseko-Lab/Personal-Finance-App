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
 *  - if OPFS itself is unavailable, the worker reports `backend:'unavailable'`
 *    and the app must refuse non-durable storage.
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
let opfsBackend = 'unavailable';
const filename = '/meridian.db';

async function init() {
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
  const poolUtil = await sqlite3.installOpfsSAHPoolVfs({});
  conn = new Oo1SqliteConnection(new poolUtil.OpfsSAHPoolDb(filename), 'opfs-sahpool', filename);
  opfsBackend = 'opfs-sahpool';
}

async function requireConn() {
  if (!conn) await init();
  if (!conn) throw new Error(`OPFS persistent backend unavailable (backend='${opfsBackend}')`);
  return conn;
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
      default: return { id: req.id, ok: false, error: `unknown op '${req.op}'` };
    }
  } catch (err) {
    return {
      id: req.id,
      ok: false,
      error: err && err.message ? `${err.name}: ${err.message}` : String(err),
    };
  }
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