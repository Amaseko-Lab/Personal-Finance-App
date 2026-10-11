import type { SqliteConnection, SqlRow, SqlValue } from '../connection';
import {
  DatabaseInUseError,
  DatabaseMissingError,
  DatabaseOpenError,
  DatabaseUnreadableError,
  MigrationError,
  ConstraintError,
  InvalidInputError,
  InvalidStoreStateError,
  StorageBackendError,
  StorageUnavailableError,
  PersistenceError,
} from '../errors';
import { TransactionOwnership } from '../transaction-ownership';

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
  /** Another tab or worker holds the database files (found before the install; retryable). */
  DATABASE_LOCKED: 'WORKER_DATABASE_LOCKED',
  /** The database files could not be read, or the install failed; left untouched, not retryable. */
  DATABASE_UNREADABLE: 'WORKER_DATABASE_UNREADABLE',
  /** A database was recorded on this device but is gone or empty. */
  DATABASE_MISSING: 'WORKER_DATABASE_MISSING',
} as const;

export type WorkerErrorCode = (typeof WORKER_ERROR_CODES)[keyof typeof WORKER_ERROR_CODES];

/**
 * Reconstruct a typed {@link PersistenceError} subclass from the worker's
 * structured (code, message) envelope — never a bare `Error`. Unknown codes
 * degrade to a generic {@link PersistenceError} (still structured, still a
 * stable `code`), not a raw message string.
 */
function errorFromEnvelope(resp: Resp, fallback: string): PersistenceError {
  const { code } = resp;
  const message = resp.error ?? fallback;
  switch (code) {
    case WORKER_ERROR_CODES.INITIALIZATION_FAILED:
      return new DatabaseOpenError(message);
    case WORKER_ERROR_CODES.UNSUPPORTED_ENVIRONMENT:
      // No usable origin-private file system (e.g. `Missing required OPFS APIs.`).
      return new StorageUnavailableError(message);
    case WORKER_ERROR_CODES.DATABASE_LOCKED:
      return new DatabaseInUseError('elsewhere', message);
    // Plain messages for the person; the worker's report stays as the cause.
    case WORKER_ERROR_CODES.DATABASE_UNREADABLE:
      return withCause(new DatabaseUnreadableError(resp.filesPresent ?? null), message);
    case WORKER_ERROR_CODES.DATABASE_MISSING:
      return withCause(new DatabaseMissingError(), message);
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

function withCause<E extends Error>(error: E, detail: string): E {
  error.cause = new Error(detail);
  return error;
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
  allowMissing?: boolean;
}
interface Resp {
  id: number;
  ok: boolean;
  value?: unknown;
  error?: string;
  /** Stable machine-readable error code for cross-boundary classification (#27). */
  code?: string;
  /** For `WORKER_DATABASE_UNREADABLE`: whether the pool directory was still there. */
  filesPresent?: boolean | null;
}
interface Task {
  req: Req;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

let nextId = 0;

/** How long the worker gets to answer `open` before the app gives up on it. */
export const WORKER_STARTUP_TIMEOUT_MS = 30_000;

const WORKER_TIMEOUT_MESSAGE =
  "Meridian's storage did not start within 30 seconds, so it has not opened your data. " +
  'Reload the page to try again. Your data has not been changed.';
const WORKER_FAILED_MESSAGE =
  "Meridian's storage component failed to load, so it has not opened your data. " +
  'Reload the page to try again. Your data has not been changed.';
/** After a successful open a write may have been in flight, so do not promise nothing changed. */
const WORKER_CRASHED_MESSAGE =
  "Meridian's storage stopped working. Reload the page to continue; " +
  'the last change you made may not have been saved.';

export interface WorkerConnectionOptions {
  /**
   * Open even if a database recorded on this device is gone or empty, creating
   * a new one: only when the person has chosen to start again.
   */
  readonly allowMissing?: boolean;
  /** Override the startup timeout (milliseconds); tests only. */
  readonly startupTimeoutMs?: number;
}

export class WorkerSqliteConnection implements SqliteConnection {
  readonly name: string;
  /** The storage backend in use, populated once the `open` op resolves. */
  backend: string;
  private readonly worker: Worker;
  private readonly pending = new Map<number, { resolve: (r: Resp) => void; reject: (e: Error) => void }>();
  /** Set once the worker has errored or timed out; every later request rejects with it. */
  private failure: Error | null = null;
  /** True once `open` has succeeded; a later worker failure may have interrupted a write. */
  private opened = false;
  private readonly tasks: Task[] = [];
  private pumping = false;
  private closed = false;
  private readonly ownership = new TransactionOwnership(
    {
      exec: async (sql) => { await this.op<void>('exec', { sql }); },
      all: async (sql, params) => (await this.op<SqlRow[] | null>('all', { sql, params })) ?? [],
      get: async (sql, params) => {
        const row = await this.op<SqlRow | null>('get', { sql, params });
        return row === null || row === undefined ? undefined : row;
      },
      run: async (sql, params) => { await this.op<void>('run', { sql, params }); },
      runMany: async (sql, rows) => { await this.op<void>('runMany', { sql, rows }); },
      userVersion: () => this.op<number>('userVersion', {}),
      setUserVersion: async (version) => { await this.op<void>('setUserVersion', { version }); },
      integrityCheck: async () => (await this.op<string>('integrityCheck', {})) ?? '',
    },
    () => ({ backend: this.backend, name: this.name }),
  );

  constructor(worker: Worker, name = 'meridian.db', options: WorkerConnectionOptions = {}) {
    this.worker = worker;
    this.name = name;
    this.backend = '';
    this.worker.onmessage = (event: MessageEvent<Resp>) => {
      const resp = event.data;
      const entry = this.pending.get(resp.id);
      if (entry) {
        this.pending.delete(resp.id);
        entry.resolve(resp);
      }
    };
    // A worker script or wasm that fails to load fires `error`, never a reply.
    this.worker.onerror = (event: ErrorEvent) => {
      event.preventDefault?.();
      this.failWorker(event.message);
    };
    this.worker.onmessageerror = () => {
      this.failWorker('a worker message could not be read');
    };
    // Fire the 'open' op immediately so OPFS availability is known lazily.
    // A failed open is a typed PersistenceError from the worker's envelope, and
    // the worker is terminated — never a dereference of the missing `value`.
    const open: Req = { id: ++nextId, op: 'open', ...(options.allowMissing === true ? { allowMissing: true } : {}) };
    const startupTimer = setTimeout(
      () => this.fail(new DatabaseOpenError(WORKER_TIMEOUT_MESSAGE), 'startup timed out'),
      options.startupTimeoutMs ?? WORKER_STARTUP_TIMEOUT_MS,
    );
    this._ready = this.send(open).finally(() => clearTimeout(startupTimer)).then((r) => {
      if (!r.ok) {
        this.worker.terminate();
        throw errorFromEnvelope(r, "sqlite worker op 'open' failed");
      }
      const backend = (r.value as { backend: string }).backend;
      this.backend = backend; // populate the field so the Store sees the real backend
      this.opened = true;
      return backend;
    });
    // Callers observe a failed open through `ready()`; an open nobody has
    // awaited yet must not surface as an unhandled rejection.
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

  /** A worker `error`/`messageerror`: the message depends on whether `open` had succeeded. */
  private failWorker(detail: string): void {
    this.fail(new DatabaseOpenError(this.opened ? WORKER_CRASHED_MESSAGE : WORKER_FAILED_MESSAGE), detail);
  }

  /** Reject every pending request, stop the worker and refuse later requests. */
  private fail(error: DatabaseOpenError, detail: string): void {
    if (this.failure !== null) return;
    if (detail) error.cause = new Error(detail);
    this.failure = error;
    const entries = [...this.pending.values()];
    this.pending.clear();
    this.worker.terminate();
    for (const entry of entries) entry.reject(error);
  }

  private send(req: Req): Promise<Resp> {
    return new Promise<Resp>((resolve, reject) => {
      if (this.failure !== null) {
        reject(this.failure);
        return;
      }
      this.pending.set(req.id, { resolve, reject });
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
        let resp: Resp;
        try {
          resp = await this.send(task.req);
        } catch (err) {
          task.reject(err as Error);
          continue;
        }
        if (resp.ok) task.resolve(resp.value);
        else task.reject(errorFromEnvelope(resp, `sqlite worker op '${task.req.op}' failed`));
      }
    } finally {
      this.pumping = false;
    }
  }

  private async op<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    // The worker is gone after close: fail instead of waiting on it forever.
    if (this.closed) throw new InvalidStoreStateError('this database connection has been closed');
    await this.ready(); // never run DB ops before the backend is known
    const req: Req = { id: ++nextId, op, ...(args as object) };
    return (await this.enqueue(req)) as T;
  }

  // --- SqliteConnection ----------------------------------------------------

  // Every public method is a root operation admitted through the ownership
  // gate; statements inside an open transaction go through the handle passed
  // to its callback, which nests as savepoints (see `transaction-ownership.ts`).

  exec(sql: string): Promise<void> { return this.ownership.root(() => this.op<void>('exec', { sql })); }
  all(sql: string, params?: readonly SqlValue[]): Promise<SqlRow[]> { return this.ownership.root(async () => (await this.op<SqlRow[] | null>('all', { sql, params })) ?? []); }
  get(sql: string, params?: readonly SqlValue[]): Promise<SqlRow | undefined> {
    return this.ownership.root(async () => {
      const row = await this.op<SqlRow | null>('get', { sql, params });
      return row === null || row === undefined ? undefined : row;
    });
  }
  run(sql: string, params?: readonly SqlValue[]): Promise<void> { return this.ownership.root(() => this.op<void>('run', { sql, params })); }
  runMany(sql: string, rows: ReadonlyArray<readonly SqlValue[]>): Promise<void> { return this.ownership.root(() => this.op<void>('runMany', { sql, rows })); }
  userVersion(): Promise<number> { return this.ownership.root(() => this.op<number>('userVersion', {})); }
  setUserVersion(version: number): Promise<void> { return this.ownership.root(() => this.op<void>('setUserVersion', { version })); }
  integrityCheck(): Promise<string> { return this.ownership.root(async () => (await this.op<string>('integrityCheck', {})) ?? ''); }
  transaction<T>(fn: (tx: SqliteConnection) => Promise<T>): Promise<T> {
    return this.ownership.transaction(fn);
  }
  /**
   * Durably record that a migrated database exists on this device, so a later
   * open refuses (rather than recreates) it if its files go missing.
   */
  markPresent(): Promise<void> { return this.ownership.root(() => this.op<void>('markPresent', {})); }
  close(): Promise<void> {
    // A root operation: it runs once every transaction admitted before it has
    // committed or rolled back, and anything admitted after it is refused.
    return this.ownership.root(async () => {
      if (this.closed) return;
      try {
        await this.op<void>('close', {});
      } finally {
        this.closed = true;
        this.worker.terminate();
      }
    });
  }
}

/**
 * Create a worker-backed connection using Vite's first-class worker-bundling
 * pattern (`new Worker(new URL(..., import.meta.url))`).
 */
export function openWorkerConnection(
  workerUrl: URL,
  name = 'meridian.db',
  options: WorkerConnectionOptions = {},
): WorkerSqliteConnection {
  return new WorkerSqliteConnection(new Worker(workerUrl, { type: 'module' }), name, options);
}