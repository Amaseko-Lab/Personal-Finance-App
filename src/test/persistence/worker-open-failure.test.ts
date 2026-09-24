import { describe, it, expect, vi } from 'vitest';
import { WorkerSqliteConnection } from '../../persistence/browser/worker-client';
import { DatabaseOpenError, PersistenceError } from '../../persistence/errors';

/**
 * Regression for finding B1 (independent verification, 2026-09-24):
 * `WorkerSqliteConnection`'s constructor dereferenced `r.value.backend`
 * unconditionally, without checking `r.ok`. When the worker's `open` op
 * failed (returned a structured `{ ok: false, code, error }` envelope, as
 * every other op does), `r.value` was `undefined` and `.backend` threw a bare
 * `TypeError` instead of surfacing the worker's typed error — and the worker
 * was never terminated, leaking it.
 *
 * A minimal fake `Worker` stands in for the real browser Worker: it responds
 * to the 'open' postMessage with a failure envelope, exactly like the real
 * worker does when e.g. OPFS initialization throws inside the worker.
 */
function makeFailingWorker(): { worker: Worker; terminate: ReturnType<typeof vi.fn> } {
  const terminate = vi.fn();
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage(req: { id: number; op: string }) {
      if (req.op === 'open') {
        queueMicrotask(() => {
          worker.onmessage?.({
            data: { id: req.id, ok: false, code: 'WORKER_INIT_FAILED', error: 'OPFS unavailable in this worker' },
          } as MessageEvent);
        });
      }
    },
    terminate,
  } as unknown as Worker;
  return { worker, terminate };
}

describe('worker open failure (#B1)', () => {
  it('surfaces a typed PersistenceError instead of a bare TypeError from a dereferenced value', async () => {
    const { worker } = makeFailingWorker();
    const conn = new WorkerSqliteConnection(worker);

    await expect(conn.ready()).rejects.toThrow(DatabaseOpenError);
    await expect(conn.ready()).rejects.toBeInstanceOf(PersistenceError);
    await expect(conn.ready()).rejects.toThrow(/OPFS unavailable/);
  });

  it('terminates the worker when the open op fails, instead of leaking it', async () => {
    const { worker, terminate } = makeFailingWorker();
    const conn = new WorkerSqliteConnection(worker);

    await conn.ready().catch(() => undefined);
    expect(terminate).toHaveBeenCalled();
  });

  it('a rejected ready() does not surface as an unhandled promise rejection', async () => {
    const { worker } = makeFailingWorker();
    // Constructing and never touching `ready()` synchronously must not crash
    // the process/test run via an unhandled rejection.
    new WorkerSqliteConnection(worker);
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
});
