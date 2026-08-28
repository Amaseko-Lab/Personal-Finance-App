import type { SqliteConnection, SqlRow, SqlValue } from '../connection';

/**
 * A `SqliteConnection` whose SQL is executed inside our dedicated Web Worker
 * (on the OPFS backend). The main thread never touches SQLite directly — each
 * call is a `postMessage` round-trip.
 *
 * Ordering: every op is run strictly one-at-a-time through a single FIFO pump,
 * and a new op is only *sent* after the previous op's response has arrived. So
 * a caller's `BEGIN → writes → COMMIT` sequence executes in exactly that order
 * on the worker's single DB handle, which is what makes client-driven
 * transactions correct.
 *
 * This is the browser side of the same `SqliteConnection` interface the
 * repository layer depends on, so the repositories run unchanged in tests
 * (Node in-memory) and in the browser (OPFS worker).
 */

interface Req {
  id: number;
  op: string;
  sql?: string;
  params?: readonly SqlValue[];
  rows?: ReadonlyArray<readonly SqlValue[]>;
  version?: number;
}
interface Resp {
  id: number;
  ok: boolean;
  value?: unknown;
  error?: string;
}
interface Task {
  req: Req;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

let nextId = 0;

export class WorkerSqliteConnection implements SqliteConnection {
  readonly name: string;
  /** Filled after the `open` op resolves ('' before then). */
  backend: string;
  private readonly worker: Worker;
  private readonly pending = new Map<number, (r: Resp) => void>();
  private readonly tasks: Task[] = [];
  private pumping = false;
  private txnDepth = 0;

  constructor(worker: Worker, name = 'meridian.db') {
    this.worker = worker;
    this.name = name;
    this.backend = '';
    this.worker.onmessage = (event: MessageEvent<Resp>) => {
      const resp = event.data;
      const resolve = this.pending.get(resp.id);
      if (resolve) {
        this.pending.delete(resp.id);
        resolve(resp);
      }
    };
    // Fire the 'open' op immediately so OPFS availability is known lazily.
    this._ready = this.send({ id: ++nextId, op: 'open' }).then((r) =>
      (r.value as { backend: string }).backend,
    );
    void this._ready;
  }

  private readonly _ready: Promise<string>;

  /** Resolves with the backend string once OPFS availability is known. */
  ready(): Promise<string> {
    return this._ready;
  }

  /** True once the worker reports an OPFS-persistent backend. */
  isOpfsAvailable(): Promise<boolean> {
    return this._ready.then((backend) => backend !== 'unavailable');
  }

  /** Backend string once known ('opfs' | 'opfs-sahpool' | 'unavailable'). */
  backendName(): Promise<string> {
    return this._ready;
  }

  // --- ordered execution ---------------------------------------------------

  private send(req: Req): Promise<Resp> {
    return new Promise<Resp>((resolve) => {
      this.pending.set(req.id, resolve);
      this.worker.postMessage(req);
    });
  }

  private enqueue(req: Req): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      this.tasks.push({ req, resolve, reject });
      this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.tasks.length > 0) {
        const task = this.tasks.shift()!;
        const resp = await this.send(task.req);
        if (resp.ok) task.resolve(resp.value);
        else task.reject(new Error(resp.error ?? `sqlite worker op '${task.req.op}' failed`));
      }
    } finally {
      this.pumping = false;
    }
  }

  private async op<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    await this.ready(); // never run DB ops before the backend is known
    const req: Req = { id: ++nextId, op, ...(args as object) };
    return (await this.enqueue(req)) as T;
  }

  // --- SqliteConnection ----------------------------------------------------

  async exec(sql: string): Promise<void> {
    await this.op<void>('exec', { sql });
  }
  async all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> {
    const rows = await this.op<SqlRow[] | null>('all', { sql, params });
    return rows ?? [];
  }
  async get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> {
    const row = await this.op<SqlRow | null>('get', { sql, params });
    return row === null || row === undefined ? undefined : row;
  }
  async run(sql: string, params?: readonly SqlValue[]): Promise<void> {
    await this.op<void>('run', { sql, params });
  }
  async runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> {
    await this.op<void>('runMany', { sql, rows });
  }
  async userVersion(): Promise<number> {
    return await this.op<number>('userVersion', {});
  }
  async setUserVersion(version: number): Promise<void> {
    await this.op<void>('setUserVersion', { version });
  }
  async integrityCheck(): Promise<string> {
    return (await this.op<string>('integrityCheck', {})) ?? '';
  }
  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    const depth = ++this.txnDepth;
    if (depth > 1) {
      await this.exec(`SAVEPOINT MERIDIAN_SP_${depth}`);
    } else {
      await this.exec('BEGIN');
    }
    try {
      const result = await fn();
      if (depth > 1) {
        await this.exec(`RELEASE MERIDIAN_SP_${depth}`);
      } else {
        await this.exec('COMMIT');
      }
      return result;
    } catch (err) {
      try {
        if (depth > 1) {
          await this.exec(`ROLLBACK TO MERIDIAN_SP_${depth}`);
          await this.exec(`RELEASE MERIDIAN_SP_${depth}`);
        } else {
          await this.exec('ROLLBACK');
        }
      } catch {
        /* subsumed */
      }
      throw err;
    } finally {
      this.txnDepth--;
    }
  }
  async close(): Promise<void> {
    try {
      await this.op<void>('close', {});
    } finally {
      this.worker.terminate();
    }
  }
}

/**
 * Create a worker-backed connection using Vite's first-class worker-bundling
 * pattern (`new Worker(new URL(..., import.meta.url))`).
 */
export function openWorkerConnection(workerUrl: URL, name = 'meridian.db'): WorkerSqliteConnection {
  return new WorkerSqliteConnection(new Worker(workerUrl, { type: 'module' }), name);
}