import { afterEach, describe, expect, it, vi } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { WorkerSqliteConnection, WORKER_ERROR_CODES } from '../../persistence/browser/worker-client';
import type { Oo1SqliteConnection } from '../../persistence/sqlite/oo1-connection';
import { createAccount } from '../../domain/ledger/account';

/**
 * One tab at a time, end to end through `createBrowserStore()` (design
 * critique 2026-09-30, P1). Each "tab" gets its own fake DB worker; every
 * worker executes against ONE shared SQLite database, standing in for the
 * single OPFS file. Every op each worker receives is logged, so the tests can
 * prove the ordering that keeps money safe: a refused tab never reaches the
 * database, and a takeover opens only after the holder's in-flight
 * transaction has committed and its connection has closed.
 */

interface Req {
  readonly id: number;
  readonly op: string;
  readonly sql?: string;
  readonly params?: never[];
  readonly rows?: never[][];
  readonly version?: number;
  readonly allowMissing?: boolean;
}

type OpenReply = () => Record<string, unknown>;

class SharedFileWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  terminated = false;
  constructor(
    private readonly label: string,
    private readonly file: Promise<Oo1SqliteConnection>,
    private readonly log: string[],
    private readonly openReply: OpenReply,
  ) {}

  postMessage(req: Req): void {
    this.log.push(
      `${this.label} ${req.op}${req.sql !== undefined && /^(BEGIN|COMMIT|ROLLBACK)/.test(req.sql) ? ` ${req.sql}` : ''}` +
        (req.allowMissing === true ? ' allowMissing' : ''),
    );
    void this.handle(req).then((resp) => {
      setTimeout(() => this.onmessage?.({ data: { id: req.id, ...resp } } as MessageEvent), 0);
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  private async handle(req: Req): Promise<Record<string, unknown>> {
    try {
      const db = await this.file;
      switch (req.op) {
        case 'open': return this.openReply();
        case 'close': return { ok: true }; // the shared "file" outlives each tab
        case 'markPresent': return { ok: true };
        case 'exec': await db.exec(req.sql!); return { ok: true };
        case 'all': return { ok: true, value: await db.all(req.sql!, req.params) };
        case 'get': return { ok: true, value: (await db.get(req.sql!, req.params)) ?? null };
        case 'run': await db.run(req.sql!, req.params); return { ok: true };
        case 'runMany': await db.runMany(req.sql!, req.rows ?? []); return { ok: true };
        case 'userVersion': return { ok: true, value: await db.userVersion() };
        case 'setUserVersion': await db.setUserVersion(req.version ?? 0); return { ok: true };
        case 'integrityCheck': return { ok: true, value: await db.integrityCheck() };
        default: return { ok: false, code: 'WORKER_INVALID_INPUT', error: `unknown op ${req.op}` };
      }
    } catch (err) {
      return { ok: false, code: 'WORKER_PERSISTENCE_FAILED', error: String(err) };
    }
  }
}

const opened: OpenReply = () => ({ ok: true, value: { backend: 'opfs-sahpool' } });
const locked: OpenReply = () => ({
  ok: false,
  code: WORKER_ERROR_CODES.DATABASE_LOCKED,
  error: 'DatabaseLockedError: Database locked: its files are open in another tab or worker (NoModificationAllowedError)',
});

let sequence = 0;
/** A fresh database (and so lock) name per test. */
function uniqueName(): string {
  sequence += 1;
  return `takeover-test-${process.pid}-${sequence}.db`;
}

interface Harness {
  readonly factory: typeof import('../../store/factory');
  readonly errors: typeof import('../../persistence/errors');
  readonly workers: SharedFileWorker[];
  readonly log: string[];
}

/** Load the factory with `openBrowserConnection` making a new tab's worker per call. */
async function harness(openReplies: OpenReply[] = []): Promise<Harness> {
  const file = openNodeConnection();
  const log: string[] = [];
  const workers: SharedFileWorker[] = [];
  vi.resetModules();
  vi.doMock('../../persistence/browser/open-browser', () => ({
    openBrowserConnection: (name: string, options?: { allowMissing?: boolean }) => {
      const worker = new SharedFileWorker(`tab${workers.length + 1}`, file, log, openReplies[workers.length] ?? opened);
      workers.push(worker);
      return new WorkerSqliteConnection(worker as unknown as Worker, name, options);
    },
  }));
  const factory = await import('../../store/factory');
  const errors = await import('../../persistence/errors');
  return { factory, errors, workers, log };
}

afterEach(() => {
  vi.doUnmock('../../persistence/browser/open-browser');
  vi.resetModules();
});

describe('createBrowserStore — one tab at a time', () => {
  it('refuses a second tab with DatabaseInUseError before it reaches the database', async () => {
    const { factory, errors, workers } = await harness();
    const name = uniqueName();
    const first = await factory.createBrowserStore(name);

    const refused = await factory.createBrowserStore(name).then(() => null, (e: unknown) => e);
    expect(errors.isDatabaseInUseError(refused)).toBe(true);
    expect((refused as InstanceType<typeof errors.DatabaseInUseError>).reason).toBe('elsewhere');
    expect(refused).toBeInstanceOf(errors.DatabaseOpenError);
    // No worker was even started for the refused tab.
    expect(workers).toHaveLength(1);

    await first.close();
  });

  it('closing the Store releases the database to the next tab', async () => {
    const { factory, workers } = await harness();
    const name = uniqueName();
    const first = await factory.createBrowserStore(name);
    await first.accounts.create(createAccount({ id: 'kept', name: 'Kept', type: 'checking' }));
    await first.close();
    expect(workers[0]!.terminated).toBe(true);

    const second = await factory.createBrowserStore(name);
    expect((await second.accounts.list()).map((a) => a.id)).toEqual(['kept']);
    await second.close();
  });

  it('a takeover waits for the in-flight transaction to commit and the holder to close', async () => {
    const { factory, errors, workers, log } = await harness();
    const name = uniqueName();
    let releaseRequests = 0;
    let first!: Awaited<ReturnType<typeof factory.createBrowserStore>>;
    first = await factory.createBrowserStore(name, {
      onReleaseRequested: () => {
        releaseRequests += 1;
        void first.close();
      },
    });

    // A multi-record write is mid-transaction when the other tab asks.
    let finishWrite!: () => void;
    const writeMayFinish = new Promise<void>((resolve) => {
      finishWrite = resolve;
    });
    const write = first.transaction(async (tx) => {
      await tx.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      await writeMayFinish;
      await tx.accounts.create(createAccount({ id: 'b', name: 'B', type: 'savings' }));
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    const taking = factory.createBrowserStore(name, { takeover: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(releaseRequests).toBe(1);
    // The holder is still finishing its write: the new tab has not opened anything.
    expect(workers).toHaveLength(1);

    finishWrite();
    await write;
    const second = await taking;

    // Both rows committed together, before the hand-over.
    expect((await second.accounts.list()).map((a) => a.id).sort()).toEqual(['a', 'b']);
    const commit = log.indexOf('tab1 exec COMMIT');
    const close = log.indexOf('tab1 close');
    const open = log.indexOf('tab2 open');
    expect(commit).toBeGreaterThan(-1);
    expect(close).toBeGreaterThan(commit);
    expect(open).toBeGreaterThan(close);
    expect(workers[0]!.terminated).toBe(true);

    // The tab that let go cannot write any more.
    await expect(first.accounts.create(createAccount({ id: 'late', name: 'Late', type: 'checking' }))).rejects.toBeInstanceOf(
      errors.InvalidStoreStateError,
    );
    expect((await second.accounts.list()).map((a) => a.id)).not.toContain('late');
    await second.close();
  });

  it('retries briefly while the files are still being let go, then opens', async () => {
    const { factory, workers } = await harness([locked]);
    const name = uniqueName();
    const store = await factory.createBrowserStore(name);
    expect(workers).toHaveLength(2);
    expect(workers[0]!.terminated).toBe(true);
    await store.close();
  });

  it('reports a busy file as in use (and releases the lock) when it stays busy', async () => {
    const { factory, errors, workers } = await harness(Array.from({ length: 8 }, () => locked));
    const name = uniqueName();
    const refused = await factory.createBrowserStore(name).then(() => null, (e: unknown) => e);
    expect(errors.isDatabaseInUseError(refused)).toBe(true);
    expect(workers).toHaveLength(8);
    expect(workers.every((w) => w.terminated)).toBe(true);
    // The lock was released: a later attempt (files free again) opens.
    const store = await factory.createBrowserStore(name);
    await store.close();
  });
});

const unreadable: OpenReply = () => ({
  ok: false,
  code: WORKER_ERROR_CODES.DATABASE_UNREADABLE,
  error: 'DatabaseUnreadableError: Database files unreadable (opfs-sahpool install failed: NoModificationAllowedError: x)',
  filesPresent: true,
});
const missing: OpenReply = () => ({
  ok: false,
  code: WORKER_ERROR_CODES.DATABASE_MISSING,
  error: 'DatabaseMissingError: Database missing: one was recorded on this device, but /meridian.db is empty',
});

describe('createBrowserStore — a database that cannot be read or is missing', () => {
  it('records the database as present only after it has opened and migrated', async () => {
    const { factory, log } = await harness();
    const store = await factory.createBrowserStore(uniqueName());
    const migrated = log.lastIndexOf('tab1 exec COMMIT');
    expect(migrated).toBeGreaterThan(-1);
    expect(log.indexOf('tab1 markPresent')).toBeGreaterThan(migrated);
    expect(log.filter((entry) => entry.endsWith('markPresent'))).toHaveLength(1);
    await store.close();
  });

  it('an install failure is DatabaseUnreadableError, never retried, and releases the lock', async () => {
    const { factory, errors, workers } = await harness([unreadable]);
    const name = uniqueName();
    const refused = await factory.createBrowserStore(name).then(() => null, (e: unknown) => e);
    expect(errors.isDatabaseUnreadableError(refused)).toBe(true);
    expect(errors.isDatabaseInUseError(refused)).toBe(false);
    expect((refused as InstanceType<typeof errors.DatabaseUnreadableError>).filesPresent).toBe(true);
    expect((refused as Error).message).toMatch(/left exactly as they were/);
    expect(String(((refused as Error).cause as Error).message)).toContain('NoModificationAllowedError');
    expect(workers).toHaveLength(1);
    expect(workers[0]!.terminated).toBe(true);
    const store = await factory.createBrowserStore(name);
    await store.close();
  });

  it('a missing database is DatabaseMissingError, never retried; only a fresh start opens it', async () => {
    const { factory, errors, workers, log } = await harness([missing]);
    const name = uniqueName();
    const refused = await factory.createBrowserStore(name).then(() => null, (e: unknown) => e);
    expect(errors.isDatabaseMissingError(refused)).toBe(true);
    expect(workers).toHaveLength(1);
    expect(log).not.toContain('tab1 open allowMissing');

    const store = await factory.createBrowserStore(name, { startFresh: true });
    expect(log).toContain('tab2 open allowMissing');
    expect(log).toContain('tab2 markPresent');
    await store.close();
  });
});

describe('WorkerSqliteConnection — closed and locked', () => {
  it('maps a locked database to DatabaseInUseError', async () => {
    const { errors } = await harness();
    const file = openNodeConnection();
    const conn = new WorkerSqliteConnection(new SharedFileWorker('t', file, [], locked) as unknown as Worker);
    const error = await conn.ready().then(() => null, (e: unknown) => e);
    // The connection module was imported statically, so compare by stable code.
    expect(errors.isDatabaseInUseError(error)).toBe(true);
  });

  it('refuses an operation after close instead of waiting on a terminated worker', async () => {
    const { errors } = await harness();
    const conn = new WorkerSqliteConnection(new SharedFileWorker('t', openNodeConnection(), [], opened) as unknown as Worker);
    await conn.ready();
    await conn.close();
    const error = await conn.all('SELECT 1').then(() => null, (e: unknown) => e);
    expect((error as { code?: string }).code).toBe(new errors.InvalidStoreStateError('').code);
  });
});
