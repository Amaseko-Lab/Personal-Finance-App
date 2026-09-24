import type { SqliteConnection, SqlRow, SqlValue } from '../connection';
import {
  DatabaseOpenError,
  MigrationError,
  ConstraintError,
  InvalidInputError,
  StorageBackendError,
  PersistenceError,
} from '../errors';
import { ConnectionGate, runRootTransaction, type RawSqlOps } from '../transaction-ownership';

/**
 * Stable machine-readable error codes that cross the worker boundary (#27), so
 * the application can distinguish failure classes instead of relying on raw
 * `Error.message`. These map 1:1 onto the {@link PersistenceError} subclasses
 * on the client side.
 */
export const WORKER_ERROR_CODES = {
  INITIALIZATION_FAILED: 'WORKER_INIT_FAILED',
  UNSUPPORTED_ENVIRONMENT: 'WORKER_UNSUPPORTED_ENVIRONMENT',
  MIGRATION_FAILED: 'WORKER_MIGRATION_FAILED',
  CONSTRAINT_VIOLATION: 'WORKER_CONSTRAINT_VIOLATION',
  PERSISTENCE_FAILED: 'WORKER_PERSISTENCE_FAILED',
  INVALID_INPUT: 'WORKER_INVALID_INPUT',
  CLOSED: 'WORKER_CLOSED',
} as const;

export type WorkerErrorCode = (typeof WORKER_ERROR_CODES)[keyof typeof WORKER_ERROR_CODES];

/**
 * Reconstruct a typed {@link PersistenceError} subclass from the worker's
 * structured (code, message) envelope — never a bare `Error`. Unknown codes
 * degrade to a generic {@link PersistenceError} (still structured, still a
 * stable `code`), not a raw message string.
 */
function errorFromEnvelope(code: string | undefined, message: string): PersistenceError {
  switch (code) {
    case WORKER_ERROR_CODES.INITIALIZATION_FAILED:
      return new DatabaseOpenError(message);
    case WORKER_ERROR_CODES.UNSUPPORTED_ENVIRONMENT:
      return new DatabaseOpenError(message);
    case WORKER_ERROR_CODES.MIGRATION_FAILED:
      return new MigrationError(message);
    case WORKER_ERROR_CODES.CONSTRAINT_VIOLATION:
      return new ConstraintError(message);
    case WORKER_ERROR_CODES.INVALID_INPUT:
      return new InvalidInputError(message);
    case WORKER_ERROR_CODES.PERSISTENCE_FAILED:
    case WORKER_ERROR_CODES.CLOSED:
    case undefined:
      return new StorageBackendError('PERSISTENCE_FAILED', message);
    default:
      return new StorageBackendError(code, message);
  }
}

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
  /** Stable machine-readable error code for cross-boundary classification (#27). */
  code?: string;
}
interface Task {
  req: Req;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

let nextId = 0;

export class WorkerSqliteConnection implements SqliteConnection {
  readonly name: string;
  /** The storage backend in use, populated once the `open` op resolves. */
  backend: string;
  private readonly worker: Worker;
  private readonly pending = new Map<number, (r: Resp) => void>();
  private readonly tasks: Task[] = [];
  private pumping = false;
  /** Admits root operations one at a time; a root transaction holds it from BEGIN to COMMIT/ROLLBACK (RC1 B2). */
  private readonly gate = new ConnectionGate();
  /** Unguarded statement surface; only the gate holder or a transaction scope may use it. */
  private readonly raw: RawSqlOps = {
    exec: async (sql) => {
      await this.op<void>('exec', { sql });
    },
    all: async (sql, params) => (await this.op<SqlRow[] | null>('all', { sql, params })) ?? [],
    get: async (sql, params) => {
      const row = await this.op<SqlRow | null>('get', { sql, params });
      return row === null || row === undefined ? undefined : row;
    },
    run: async (sql, params) => {
      await this.op<void>('run', { sql, params });
    },
    runMany: async (sql, rows) => {
      await this.op<void>('runMany', { sql, rows });
    },
    userVersion: async () => await this.op<number>('userVersion', {}),
    setUserVersion: async (version) => {
      await this.op<void>('setUserVersion', { version });
    },
    integrityCheck: async () => (await this.op<string>('integrityCheck', {})) ?? '',
  };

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
    // A failed open (r.ok === false) must be surfaced as a typed
    // PersistenceError and must terminate the worker — never dereference
    // `r.value` as if the open had succeeded (#B1).
    this._ready = this.send({ id: ++nextId, op: 'open' }).then((r) => {
      if (!r.ok) {
        this.worker.terminate();
        throw errorFromEnvelope(r.code, r.error ?? "worker op 'open' failed");
      }
      const backend = (r.value as { backend: string }).backend;
      this.backend = backend; // populate the field so the Store sees the real backend
      return backend;
    });
    // A rejected `ready()` that nobody awaits yet must not surface as an
    // unhandled promise rejection; callers still observe the rejection via
    // `ready()`/`isOpfsAvailable()`/`backendName()`.
    this._ready.catch(() => undefined);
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
        else task.reject(errorFromEnvelope(resp.code, resp.error ?? `sqlite worker op '${task.req.op}' failed`));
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

  // Every public method is a root operation admitted through the gate; the
  // statements of an open transaction go through the handle passed to its
  // callback instead (see `transaction-ownership.ts`).

  exec(sql: string): Promise<void> {
    return this.gate.exclusive(() => this.raw.exec(sql));
  }
  all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> {
    return this.gate.exclusive(() => this.raw.all(sql, params));
  }
  get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> {
    return this.gate.exclusive(() => this.raw.get(sql, params));
  }
  run(sql: string, params?: readonly SqlValue[]): Promise<void> {
    return this.gate.exclusive(() => this.raw.run(sql, params));
  }
  runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> {
    return this.gate.exclusive(() => this.raw.runMany(sql, rows));
  }
  userVersion(): Promise<number> {
    return this.gate.exclusive(() => this.raw.userVersion());
  }
  setUserVersion(version: number): Promise<void> {
    return this.gate.exclusive(() => this.raw.setUserVersion(version));
  }
  integrityCheck(): Promise<string> {
    return this.gate.exclusive(() => this.raw.integrityCheck());
  }
  /** A root transaction: holds the gate from BEGIN to COMMIT/ROLLBACK; `fn` owns it through `tx`. */
  transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> {
    return this.gate.exclusive(() => runRootTransaction(this.raw, this.backend, this.name, fn));
  }
  close(): Promise<void> {
    return this.gate.exclusive(async () => {
      try {
        await this.op<void>('close', {});
      } finally {
        this.worker.terminate();
      }
    });
  }
}

/**
 * Create a worker-backed connection using Vite's first-class worker-bundling
 * pattern (`new Worker(new URL(..., import.meta.url))`).
 */
export function openWorkerConnection(workerUrl: URL, name = 'meridian.db'): WorkerSqliteConnection {
  return new WorkerSqliteConnection(new Worker(workerUrl, { type: 'module' }), name);
}