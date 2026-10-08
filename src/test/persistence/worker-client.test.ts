import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkerSqliteConnection, WORKER_ERROR_CODES } from '../../persistence/browser/worker-client';
import {
  DatabaseOpenError,
  PersistenceError,
  STORAGE_UNAVAILABLE_CODE,
  StorageUnavailableError,
  isStorageUnavailableError,
} from '../../persistence/errors';

/**
 * Browser hardening (repository Stage 16, ported onto 1.0.0): a browser
 * without the origin-private file system must be refused clearly.
 *
 * The DB worker classifies `Missing required OPFS APIs` (its own up-front
 * capability check, and sqlite-wasm's opfs-sahpool check) as
 * `WORKER_UNSUPPORTED_ENVIRONMENT`. The connection turns that into a typed
 * {@link StorageUnavailableError}, and `createBrowserStore()` replaces the
 * technical text with the user-facing `OPFS_UNAVAILABLE_MESSAGE` — never a
 * generic failure, and never a fallback to non-durable storage.
 */

type Reply = (req: { id: number; op: string }) => Record<string, unknown>;

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  terminated = false;
  readonly ops: string[] = [];
  constructor(private readonly reply: Reply) {}
  postMessage(req: { id: number; op: string }): void {
    this.ops.push(req.op);
    setTimeout(() => this.onmessage?.({ data: { id: req.id, ...this.reply(req) } } as MessageEvent), 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const MISSING_OPFS = 'Error: Missing required OPFS APIs: navigator.storage.getDirectory';

const failedOpen = (code: string, error: string): Reply => (req) =>
  req.op === 'open' ? { ok: false, code, error } : { ok: true };

describe('WorkerSqliteConnection — unsupported environment', () => {
  it('rejects ready() with a StorageUnavailableError (still a DatabaseOpenError) carrying the worker detail', async () => {
    const worker = new FakeWorker(failedOpen(WORKER_ERROR_CODES.UNSUPPORTED_ENVIRONMENT, MISSING_OPFS));
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    const error = await conn.ready().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(StorageUnavailableError);
    expect(error).toBeInstanceOf(DatabaseOpenError);
    expect(error).not.toBeInstanceOf(TypeError);
    expect((error as PersistenceError).code).toBe(STORAGE_UNAVAILABLE_CODE);
    expect((error as Error).message).toContain('Missing required OPFS APIs');
    expect(isStorageUnavailableError(error)).toBe(true);
    expect(worker.terminated).toBe(true);
  });

  it('does not classify other open failures as missing storage', async () => {
    for (const code of [WORKER_ERROR_CODES.INITIALIZATION_FAILED, WORKER_ERROR_CODES.PERSISTENCE_FAILED]) {
      const worker = new FakeWorker(failedOpen(code, 'NoModificationAllowedError: No modification allowed'));
      const conn = new WorkerSqliteConnection(worker as unknown as Worker);
      const error = await conn.ready().then(() => null, (e: unknown) => e);
      expect(error).toBeInstanceOf(PersistenceError);
      expect(isStorageUnavailableError(error)).toBe(false);
      expect((error as Error).message).toContain('NoModificationAllowedError');
      expect(worker.terminated).toBe(true);
    }
  });

  it('keeps a successful open unchanged', async () => {
    const worker = new FakeWorker((req) =>
      req.op === 'open' ? { ok: true, value: { backend: 'opfs-sahpool', hasConnection: true } } : { ok: true },
    );
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    await expect(conn.ready()).resolves.toBe('opfs-sahpool');
    expect(conn.backend).toBe('opfs-sahpool');
    await expect(conn.isOpfsAvailable()).resolves.toBe(true);
    expect(worker.terminated).toBe(false);
  });

  it('identifies the refusal by stable code, not class identity', () => {
    expect(isStorageUnavailableError(new StorageUnavailableError('x'))).toBe(true);
    expect(isStorageUnavailableError(Object.assign(new Error('x'), { code: STORAGE_UNAVAILABLE_CODE }))).toBe(true);
    expect(isStorageUnavailableError(new DatabaseOpenError('x'))).toBe(false);
    expect(isStorageUnavailableError({ code: STORAGE_UNAVAILABLE_CODE })).toBe(false);
    expect(new DatabaseOpenError('x').code).toBe('DATABASE_OPEN_FAILED');
  });
});

describe('createBrowserStore — refusal without OPFS', () => {
  afterEach(() => {
    vi.doUnmock('../../persistence/browser/open-browser');
    vi.resetModules();
  });

  async function factoryWith(worker: FakeWorker): Promise<typeof import('../../store/factory')> {
    vi.resetModules();
    vi.doMock('../../persistence/browser/open-browser', () => ({
      openBrowserConnection: () => new WorkerSqliteConnection(worker as unknown as Worker),
    }));
    return import('../../store/factory');
  }

  it('refuses with the user-facing cause and fix, keeps the technical cause, and releases the worker', async () => {
    const worker = new FakeWorker(failedOpen(WORKER_ERROR_CODES.UNSUPPORTED_ENVIRONMENT, MISSING_OPFS));
    const { createBrowserStore, OPFS_UNAVAILABLE_MESSAGE } = await factoryWith(worker);
    const errors = await import('../../persistence/errors');
    const failure = await createBrowserStore().then(() => null, (e: unknown) => e);
    expect(failure).toBeInstanceOf(errors.StorageUnavailableError);
    expect(failure).toBeInstanceOf(errors.DatabaseOpenError);
    expect((failure as Error).message).toBe(OPFS_UNAVAILABLE_MESSAGE);
    expect(String(((failure as Error).cause as Error).message)).toContain('Missing required OPFS APIs');
    expect(worker.terminated).toBe(true);
    // No store work was attempted on the refused connection.
    expect(worker.ops).not.toContain('exec');
    expect(worker.ops).not.toContain('userVersion');
  });

  it('words the refusal for a person: cause, no data risk, and what to do — no developer escape hatch', async () => {
    const { OPFS_UNAVAILABLE_MESSAGE } = await import('../../store/factory');
    expect(OPFS_UNAVAILABLE_MESSAGE).toContain('private on-device storage');
    expect(OPFS_UNAVAILABLE_MESSAGE).toContain('will not open a store that could lose your data');
    expect(OPFS_UNAVAILABLE_MESSAGE).toContain('Open Meridian in a current browser that supports it.');
    expect(OPFS_UNAVAILABLE_MESSAGE).not.toMatch(/createMemoryStore|OPFS_|undefined/);
  });

  it('refuses an open that reports the unavailable backend instead of opening a store', async () => {
    const worker = new FakeWorker((req) =>
      req.op === 'open' ? { ok: true, value: { backend: 'unavailable', hasConnection: false } } : { ok: true },
    );
    const { createBrowserStore, OPFS_UNAVAILABLE_MESSAGE } = await factoryWith(worker);
    const failure = await createBrowserStore().then(() => null, (e: unknown) => e);
    expect((failure as Error).message).toBe(OPFS_UNAVAILABLE_MESSAGE);
    expect(isStorageUnavailableError(failure)).toBe(true);
    expect(worker.terminated).toBe(true);
    expect(worker.ops).not.toContain('userVersion');
  });

  it('propagates any other failed open unchanged (not the OPFS refusal) and still releases the worker', async () => {
    const worker = new FakeWorker(failedOpen(WORKER_ERROR_CODES.PERSISTENCE_FAILED, 'Error: disk I/O error'));
    const { createBrowserStore, OPFS_UNAVAILABLE_MESSAGE } = await factoryWith(worker);
    const failure = await createBrowserStore().then(() => null, (e: unknown) => e);
    // Raised by the statically imported connection and propagated as-is.
    expect(failure).toBeInstanceOf(PersistenceError);
    expect((failure as Error).message).toContain('disk I/O error');
    expect((failure as Error).message).not.toBe(OPFS_UNAVAILABLE_MESSAGE);
    expect(isStorageUnavailableError(failure)).toBe(false);
    expect(worker.terminated).toBe(true);
  });
});
