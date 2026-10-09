import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { FakeDirectory, FakeFile, domError, poolFiles, rootWithPool } from './fake-opfs';

/**
 * The DB worker's `open` and `markPresent` ops, run in-process against a fake
 * origin-private file system and a stubbed sqlite-wasm (whose pool opens a real
 * in-memory SQLite database). Proves the error codes the app branches on, that
 * a failed install deletes nothing, and that a recorded database that has gone
 * missing or empty is refused rather than recreated.
 */

const FILENAME = '/meridian.db';

interface Resp {
  readonly id: number;
  readonly ok: boolean;
  readonly code?: string;
  readonly error?: string;
  readonly filesPresent?: boolean | null;
  readonly value?: unknown;
}

interface FakePool {
  getFileNames(): string[];
  pauseVfs: Mock<() => unknown>;
  OpfsSAHPoolDb: new (filename: string) => unknown;
}

interface WorkerOptions {
  readonly install?: () => Promise<FakePool>;
  /** Files the pool reports holding (default: the database). */
  readonly fileNames?: readonly string[];
  /** `PRAGMA user_version` of the database the pool opens (0: empty). */
  readonly userVersion?: number;
}

let nextId = 0;

async function loadWorker(root: FakeDirectory, options: WorkerOptions = {}) {
  const { default: init } = await vi.importActual<typeof import('@sqlite.org/sqlite-wasm')>('@sqlite.org/sqlite-wasm');
  const real = await init();
  const pool: FakePool = {
    getFileNames: () => [...(options.fileNames ?? [FILENAME])],
    pauseVfs: vi.fn<() => unknown>(),
    OpfsSAHPoolDb: function OpfsSAHPoolDb() {
      const db = new real.oo1.DB();
      db.exec(`PRAGMA user_version = ${options.userVersion ?? 3}`);
      return db;
    } as unknown as FakePool['OpfsSAHPoolDb'],
  };
  const install = vi.fn(options.install ?? (async () => pool));
  const sqlite3 = { oo1: {}, installOpfsSAHPoolVfs: install };

  const posted: Resp[] = [];
  const waiting = new Map<number, (r: Resp) => void>();
  const self: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (r: Resp) => void } = {
    onmessage: null,
    postMessage: (r) => {
      posted.push(r);
      waiting.get(r.id)?.(r);
    },
  };
  vi.stubGlobal('self', self);
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } });
  vi.stubGlobal('FileSystemHandle', class {});
  vi.stubGlobal('FileSystemDirectoryHandle', class {});
  vi.stubGlobal('FileSystemFileHandle', class { createSyncAccessHandle(): void {} });

  vi.resetModules();
  vi.doMock('@sqlite.org/sqlite-wasm', () => ({ default: async () => sqlite3 }));
  vi.doMock('@sqlite.org/sqlite-wasm/sqlite3.wasm?url', () => ({ default: 'sqlite3.wasm' }));
  // @ts-expect-error -- the worker entry is plain JavaScript without type declarations
  await import('../../persistence/browser/db.worker.js');

  const send = (op: string, extra: Record<string, unknown> = {}): Promise<Resp> =>
    new Promise((resolve) => {
      const id = ++nextId;
      waiting.set(id, resolve);
      self.onmessage!({ data: { id, op, ...extra } });
    });
  return { send, install, pool };
}

afterEach(() => {
  vi.doUnmock('@sqlite.org/sqlite-wasm');
  vi.doUnmock('@sqlite.org/sqlite-wasm/sqlite3.wasm?url');
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('db.worker open', () => {
  it('a first open succeeds and markPresent records the database beside the pool', async () => {
    const root = new FakeDirectory('');
    const { send } = await loadWorker(root);
    expect(await send('open')).toMatchObject({ ok: true, value: { backend: 'opfs-sahpool' } });
    expect(root.entries.has('.meridian.db.exists')).toBe(false);
    expect(await send('markPresent')).toMatchObject({ ok: true });
    expect(root.entries.has('.meridian.db.exists')).toBe(true);
  });

  it('a busy file before the install is WORKER_DATABASE_LOCKED and the install never runs', async () => {
    const root = rootWithPool();
    (poolFiles(root).entries.get('ABCDEFGH') as { accessError: Error | null }).accessError = domError('NoModificationAllowedError');
    const { send, install } = await loadWorker(root);
    expect(await send('open')).toMatchObject({ ok: false, code: 'WORKER_DATABASE_LOCKED' });
    expect(install).not.toHaveBeenCalled();
  });

  it.each(['NoModificationAllowedError', 'UnknownError', 'InvalidStateError'])(
    'an install failure (%s) after the check is WORKER_DATABASE_UNREADABLE, never locked, and deletes nothing',
    async (name) => {
      const root = rootWithPool();
      const { send } = await loadWorker(root, { install: () => Promise.reject(domError(name, 'Access Handles cannot be created')) });
      const resp = await send('open');
      expect(resp).toMatchObject({ ok: false, code: 'WORKER_DATABASE_UNREADABLE', filesPresent: true });
      expect(resp.error).toContain(name);
      expect(root.removed).toEqual([]);
    },
  );

  it('a lookup failure other than NotFoundError refuses instead of starting empty', async () => {
    const root = rootWithPool();
    root.lookupError = domError('SecurityError');
    const { send, install } = await loadWorker(root);
    expect(await send('open')).toMatchObject({ ok: false, code: 'WORKER_DATABASE_UNREADABLE' });
    expect(install).not.toHaveBeenCalled();
  });

  it('a recorded database whose pool was deleted is WORKER_DATABASE_MISSING', async () => {
    const root = new FakeDirectory('');
    root.entries.set('.meridian.db.exists', new FakeFile('.meridian.db.exists'));
    const { send, install } = await loadWorker(root);
    expect(await send('open')).toMatchObject({ ok: false, code: 'WORKER_DATABASE_MISSING' });
    expect(install).not.toHaveBeenCalled();
    expect(root.entries.has('.opfs-sahpool')).toBe(false);
  });

  it('a recorded database that opens empty is WORKER_DATABASE_MISSING and the pool is released', async () => {
    const root = rootWithPool();
    const first = await loadWorker(root);
    await first.send('open');
    await first.send('markPresent');
    const { send, pool } = await loadWorker(root, { userVersion: 0 });
    expect(await send('open')).toMatchObject({ ok: false, code: 'WORKER_DATABASE_MISSING' });
    expect(pool.pauseVfs).toHaveBeenCalled();
  });

  it('a recorded database that is there opens normally', async () => {
    const root = rootWithPool();
    const first = await loadWorker(root);
    await first.send('open');
    await first.send('markPresent');
    const { send } = await loadWorker(root);
    expect(await send('open')).toMatchObject({ ok: true });
  });

  it('allowMissing (a deliberate fresh start) opens although the recorded database is gone', async () => {
    const root = new FakeDirectory('');
    root.entries.set('.meridian.db.exists', new FakeFile('.meridian.db.exists'));
    const { send } = await loadWorker(root, { userVersion: 0 });
    expect(await send('open', { allowMissing: true })).toMatchObject({ ok: true });
    expect(await send('markPresent')).toMatchObject({ ok: true });
  });

  it('after close, every op is refused (WORKER_CLOSED) and the pool is never reinstalled', async () => {
    const { send, install } = await loadWorker(rootWithPool());
    expect((await send('open')).ok).toBe(true);
    expect((await send('close')).ok).toBe(true);
    expect(install).toHaveBeenCalledTimes(1);
    for (const op of [{ op: 'all', sql: 'SELECT 1' }, { op: 'userVersion' }, { op: 'markPresent' }, { op: 'open' }]) {
      const { op: name, ...rest } = op;
      const response = await send(name, rest);
      expect(response.ok).toBe(false);
      expect(response.code).toBe('WORKER_CLOSED');
    }
    expect(install).toHaveBeenCalledTimes(1);
  });});
