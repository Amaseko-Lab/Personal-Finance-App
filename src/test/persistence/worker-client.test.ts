// Stage 16 — the browser connection must turn a failed worker `open` into an
// honest outcome: an unsupported environment (no OPFS, as in engines without
// navigator.storage) is the documented 'unavailable' backend, which the Store
// factory refuses clearly; any other failure is a typed persistence error.
// Before the repair the client read `r.value.backend` from a failed reply and
// crashed with a raw TypeError.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { WorkerSqliteConnection, WORKER_ERROR_CODES } from '../../persistence/browser/worker-client';
import { PersistenceError } from '../../persistence/errors';

interface Req {
  readonly id: number;
  readonly op: string;
}

/** A scripted stand-in for the DB worker: replies to `open`, acknowledges the rest. */
function fakeWorker(openReply: Record<string, unknown>): Worker & { readonly terminated: () => boolean } {
  let terminated = false;
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage(req: Req) {
      const reply = req.op === 'open' ? { id: req.id, ...openReply } : { id: req.id, ok: true };
      queueMicrotask(() => worker.onmessage?.({ data: reply } as MessageEvent));
    },
    terminate() {
      terminated = true;
    },
    terminated: () => terminated,
  };
  return worker as unknown as Worker & { readonly terminated: () => boolean };
}

afterEach(() => {
  vi.doUnmock('../../persistence/browser/open-browser');
  vi.resetModules();
});

describe('WorkerSqliteConnection — open outcomes', () => {
  it('reports a worker-classified unsupported environment as the unavailable backend', async () => {
    const connection = new WorkerSqliteConnection(
      fakeWorker({ ok: false, code: WORKER_ERROR_CODES.UNSUPPORTED_ENVIRONMENT, error: 'Error: Missing required OPFS APIs.' }),
    );
    await expect(connection.ready()).resolves.toBe('unavailable');
    expect(connection.backend).toBe('unavailable');
    await expect(connection.isOpfsAvailable()).resolves.toBe(false);
  });

  it('turns any other failed open into a typed persistence error, never a TypeError', async () => {
    const connection = new WorkerSqliteConnection(
      fakeWorker({ ok: false, code: WORKER_ERROR_CODES.PERSISTENCE_FAILED, error: 'NoModificationAllowedError: No modification allowed' }),
    );
    const failure = await connection.ready().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PersistenceError);
    expect(failure).not.toBeInstanceOf(TypeError);
    expect((failure as Error).message).toContain('NoModificationAllowedError');
  });

  it('keeps the successful open unchanged', async () => {
    const connection = new WorkerSqliteConnection(fakeWorker({ ok: true, value: { backend: 'opfs-sahpool', hasConnection: true } }));
    await expect(connection.ready()).resolves.toBe('opfs-sahpool');
    expect(connection.backend).toBe('opfs-sahpool');
  });
});

describe('createBrowserStore — refusal without OPFS', () => {
  it('refuses with the user-facing cause + fix and releases the worker', async () => {
    const worker = fakeWorker({ ok: false, code: WORKER_ERROR_CODES.UNSUPPORTED_ENVIRONMENT, error: 'Error: Missing required OPFS APIs.' });
    vi.doMock('../../persistence/browser/open-browser', () => ({
      openBrowserConnection: () => new WorkerSqliteConnection(worker),
    }));
    const { createBrowserStore, OPFS_UNAVAILABLE_MESSAGE } = await import('../../store/factory');
    // The same module graph as the freshly imported factory.
    const errors = await import('../../persistence/errors');
    const failure = await createBrowserStore().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(errors.DatabaseOpenError);
    expect((failure as Error).message).toBe(OPFS_UNAVAILABLE_MESSAGE);
    expect(OPFS_UNAVAILABLE_MESSAGE).not.toMatch(/createMemoryStore/);
    expect(worker.terminated()).toBe(true);
  });

  it('propagates a typed failure and still releases the worker', async () => {
    const worker = fakeWorker({ ok: false, code: WORKER_ERROR_CODES.PERSISTENCE_FAILED, error: 'disk I/O error' });
    vi.doMock('../../persistence/browser/open-browser', () => ({
      openBrowserConnection: () => new WorkerSqliteConnection(worker),
    }));
    const { createBrowserStore } = await import('../../store/factory');
    const failure = await createBrowserStore().catch((error: unknown) => error);
    // Raised by the (statically imported) connection and propagated unchanged.
    expect(failure).toBeInstanceOf(PersistenceError);
    expect((failure as Error).message).toContain('disk I/O error');
    expect(worker.terminated()).toBe(true);
  });
});
