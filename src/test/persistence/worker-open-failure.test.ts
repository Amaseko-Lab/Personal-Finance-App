import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkerSqliteConnection } from '../../persistence/browser/worker-client';
import { DatabaseOpenError, DatabaseTooNewError } from '../../persistence/errors';

/**
 * 1.0.0-rc.1 finding B1 — worker initialization and cleanup.
 *
 * `db.worker.js` answers a failed `open` with `{ ok: false, code, error }` and no
 * `value`. The client used to read `value.backend` anyway, so the real
 * OPFS-unavailable path surfaced a bare TypeError instead of the typed
 * `DatabaseOpenError`, and neither the connection nor the browser factory
 * terminated the worker — each "Try again" left another worker behind.
 */

type Reply = (req: { id: number; op: string }) => Record<string, unknown>;

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  terminated = false;
  constructor(private readonly reply: Reply) {}
  postMessage(req: { id: number; op: string }): void {
    setTimeout(() => this.onmessage?.({ data: { id: req.id, ...this.reply(req) } } as MessageEvent), 0);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const failedOpen = (code: string, error: string): Reply => (req) =>
  req.op === 'open' ? { ok: false, code, error } : { ok: true };

describe('worker connection open failure', () => {
  it('rejects ready() with the typed error from the worker envelope and terminates the worker', async () => {
    const worker = new FakeWorker(failedOpen('WORKER_UNSUPPORTED_ENVIRONMENT', 'Error: OPFS persistent backend unavailable'));
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    const error = await conn.ready().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(DatabaseOpenError);
    expect((error as Error).message).toContain('OPFS persistent backend unavailable');
    expect(worker.terminated).toBe(true);
    await expect(conn.isOpfsAvailable()).rejects.toBeInstanceOf(DatabaseOpenError);
  });

  it('maps an initialization failure to DatabaseOpenError too', async () => {
    const worker = new FakeWorker(failedOpen('WORKER_INIT_FAILED', 'Error: installOpfsSAHPoolVfs failed'));
    const conn = new WorkerSqliteConnection(worker as unknown as Worker);
    await expect(conn.ready()).rejects.toBeInstanceOf(DatabaseOpenError);
    expect(worker.terminated).toBe(true);
  });
});

describe('createBrowserStore cleanup', () => {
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

  it('surfaces a failed open as DatabaseOpenError and terminates the worker', async () => {
    const worker = new FakeWorker(failedOpen('WORKER_UNSUPPORTED_ENVIRONMENT', 'Error: OPFS persistent backend unavailable'));
    const { createBrowserStore } = await factoryWith(worker);
    // The factory builds its user-facing refusal in the freshly imported module
    // graph, so compare against that graph's error class.
    const errors = await import('../../persistence/errors');
    await expect(createBrowserStore()).rejects.toBeInstanceOf(errors.DatabaseOpenError);
    expect(worker.terminated).toBe(true);
  });

  it('terminates the worker when initialization fails after a successful open (newer schema)', async () => {
    const worker = new FakeWorker((req) => {
      if (req.op === 'open') return { ok: true, value: { backend: 'opfs-sahpool' } };
      if (req.op === 'userVersion') return { ok: true, value: 999 };
      return { ok: true };
    });
    const { createBrowserStore } = await factoryWith(worker);
    // The factory module graph was re-imported, so match the typed error by its stable code.
    await expect(createBrowserStore()).rejects.toMatchObject({ code: new DatabaseTooNewError('').code });
    expect(worker.terminated).toBe(true);
  });
});
