import { afterEach, describe, expect, it } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { WorkerSqliteConnection } from '../../persistence/browser/worker-client';
import type { SqliteConnection, SqlValue } from '../../persistence/connection';
import { createStore, type Store } from '../../store/store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { parseQif } from '../../import';
import {
  commitImport,
  createCsvImportPreview,
  createQifImportPreview,
} from '../../app/transactions/import-commands';

/**
 * Regression for finding B2 (independent verification, 2026-09-24; round 2).
 *
 * A SQLite connection has one transaction at a time, so a call that is not
 * part of the open transaction must never be allowed to run inside it. The
 * first repair (4088d5f) still decided "nested" from a shared depth counter:
 * an independent operation that arrived *after* another transaction's
 * callback had started was folded into it, could fulfil, and was then erased
 * by that transaction's rollback (or a rejected write was committed by it).
 *
 * Every case below starts the second operation only after the first has
 * provably entered its callback (a latch, never a sleep), runs against BOTH
 * connection adapters, and asserts durable persisted state.
 */

interface Deferred<T = void> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}
function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
/** Let every already-queued microtask and macrotask run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

interface WorkerRequest {
  readonly id: number;
  readonly op: string;
  readonly sql?: string;
  readonly params?: readonly SqlValue[];
  readonly rows?: ReadonlyArray<readonly SqlValue[]>;
  readonly version?: number;
}
type BeforeOp = (req: WorkerRequest) => Promise<void> | void;

/**
 * The real `WorkerSqliteConnection` client over an in-process stand-in for
 * `db.worker.js`: same message protocol, same error envelope, backed by a
 * Node SQLite connection. `before` can pause or fail individual worker ops.
 */
async function openWorkerConnection(before?: BeforeOp): Promise<WorkerSqliteConnection> {
  const inner = await openNodeConnection();
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage(req: WorkerRequest) {
      void (async () => {
        let resp: Record<string, unknown>;
        try {
          await before?.(req);
          switch (req.op) {
            case 'open': resp = { id: req.id, ok: true, value: { backend: 'memory' } }; break;
            case 'close': await inner.close(); resp = { id: req.id, ok: true }; break;
            case 'exec': await inner.exec(req.sql!); resp = { id: req.id, ok: true }; break;
            case 'all': resp = { id: req.id, ok: true, value: await inner.all(req.sql!, req.params) }; break;
            case 'get': resp = { id: req.id, ok: true, value: (await inner.get(req.sql!, req.params)) ?? null }; break;
            case 'run': await inner.run(req.sql!, req.params); resp = { id: req.id, ok: true }; break;
            case 'runMany': await inner.runMany(req.sql!, req.rows ?? []); resp = { id: req.id, ok: true }; break;
            case 'userVersion': resp = { id: req.id, ok: true, value: await inner.userVersion() }; break;
            case 'setUserVersion': await inner.setUserVersion(req.version ?? 0); resp = { id: req.id, ok: true }; break;
            case 'integrityCheck': resp = { id: req.id, ok: true, value: await inner.integrityCheck() }; break;
            default: throw new Error(`unknown op ${req.op}`);
          }
        } catch (err) {
          resp = { id: req.id, ok: false, code: 'WORKER_PERSISTENCE_FAILED', error: err instanceof Error ? err.message : String(err) };
        }
        worker.onmessage?.({ data: resp } as MessageEvent);
      })();
    },
    terminate() { /* in-process stand-in */ },
  };
  return new WorkerSqliteConnection(worker as unknown as Worker, 'worker-standin');
}

const ADAPTERS: ReadonlyArray<readonly [string, () => Promise<SqliteConnection>]> = [
  ['Oo1SqliteConnection', () => openNodeConnection()],
  ['WorkerSqliteConnection', () => openWorkerConnection()],
];

const usd = (v: string): Money => Money.fromDecimalString(v, 'USD');
const account = (id: string) => createAccount({ id, name: id, type: 'checking' });
const expense = (id: string) =>
  createTransaction({ id, accountId: 'base', date: '2026-09-01', amount: usd('-1.00'), kind: 'expense' });

let stores: Store[] = [];
afterEach(async () => {
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

async function storeOn(open: () => Promise<SqliteConnection>): Promise<Store> {
  const store = await createStore({ connection: await open() });
  stores.push(store);
  await store.accounts.create(account('base'));
  return store;
}

async function accountIds(store: Store): Promise<string[]> {
  return (await store.accounts.list()).map((a) => a.id).sort();
}

describe.each(ADAPTERS)('transaction ownership on %s (#B2)', (_name, open) => {
  /**
   * Opens transaction A, waits until A is definitely inside its callback
   * (its first write done), then starts B. A finishes only when released.
   */
  async function overlap(
    store: Store,
    a: { fail: boolean },
    startB: () => Promise<unknown>,
  ): Promise<{ a: Promise<unknown>; b: Promise<unknown>; bSettledWhileAOpen: boolean }> {
    const entered = deferred();
    const release = deferred();
    const aRun = store.transaction(async (tx) => {
      await tx.accounts.create(account('a-owned'));
      entered.resolve();
      await release.promise;
      if (a.fail) throw new Error('A failed');
    });
    await entered.promise;
    const bRun = startB();
    let bSettled = false;
    bRun.then(() => { bSettled = true; }, () => { bSettled = true; });
    await settle();
    const bSettledWhileAOpen = bSettled;
    release.resolve();
    return { a: aRun, b: bRun, bSettledWhileAOpen };
  }

  it('(1) independent success + success: both persist', async () => {
    const store = await storeOn(open);
    const run = await overlap(store, { fail: false }, () =>
      store.transaction(async (tx) => { await tx.accounts.create(account('b-owned')); }));
    await expect(run.a).resolves.toBeUndefined();
    await expect(run.b).resolves.toBeUndefined();
    expect(run.bSettledWhileAOpen).toBe(false);
    expect(await accountIds(store)).toEqual(['a-owned', 'b-owned', 'base']);
  });

  it('(2) A rolls back + independent B succeeds: only B persists', async () => {
    const store = await storeOn(open);
    const run = await overlap(store, { fail: true }, () =>
      store.transaction(async (tx) => { await tx.accounts.create(account('b-owned')); }));
    await expect(run.a).rejects.toThrow('A failed');
    await expect(run.b).resolves.toBeUndefined();
    expect(run.bSettledWhileAOpen).toBe(false);
    expect(await accountIds(store)).toEqual(['b-owned', 'base']);
  });

  it('(3) A succeeds + independent B fails: only A persists', async () => {
    const store = await storeOn(open);
    const run = await overlap(store, { fail: false }, () =>
      store.transaction(async (tx) => {
        await tx.accounts.create(account('b-owned'));
        throw new Error('B failed');
      }));
    await expect(run.a).resolves.toBeUndefined();
    await expect(run.b).rejects.toThrow('B failed');
    expect(await accountIds(store)).toEqual(['a-owned', 'base']);
  });

  it('both fail: nothing from either leaks', async () => {
    const store = await storeOn(open);
    const run = await overlap(store, { fail: true }, () =>
      store.transaction(async (tx) => {
        await tx.accounts.create(account('b-owned'));
        throw new Error('B failed');
      }));
    await expect(run.a).rejects.toThrow('A failed');
    await expect(run.b).rejects.toThrow('B failed');
    expect(await accountIds(store)).toEqual(['base']);
  });

  it('(4) an independent non-transactional repository write during A is not owned by A', async () => {
    const store = await storeOn(open);
    const run = await overlap(store, { fail: true }, () => store.accounts.create(account('plain-write')));
    await expect(run.a).rejects.toThrow('A failed');
    await expect(run.b).resolves.toBeUndefined();
    expect(run.bSettledWhileAOpen).toBe(false);
    expect(await accountIds(store)).toEqual(['base', 'plain-write']);
  });

  it('(5) legitimate awaited nesting: inner success stays part of the outer transaction', async () => {
    const store = await storeOn(open);
    // Repository saveMany opens its own (nested) transaction through `tx`.
    await store.transaction(async (tx) => {
      await tx.transactions.saveMany([expense('n1'), expense('n2')]);
      await tx.accounts.create(account('outer-owned'));
    });
    expect((await store.transactions.list()).map((t) => t.id)).toEqual(['n1', 'n2']);
    expect(await accountIds(store)).toEqual(['base', 'outer-owned']);

    // Outer rollback after a successful nested write rolls back everything.
    await expect(store.transaction(async (tx) => {
      await tx.transactions.saveMany([expense('n3')]);
      throw new Error('outer failed');
    })).rejects.toThrow('outer failed');
    expect((await store.transactions.list()).map((t) => t.id)).toEqual(['n1', 'n2']);
  });

  it('(6) legitimate nested failure rolls back to its savepoint only; the outer decides the rest', async () => {
    const conn = await open();
    const store = await createStore({ connection: conn });
    stores.push(store);
    await conn.transaction(async (tx) => {
      await tx.run("INSERT INTO accounts (id, name, type, currency, archived) VALUES ('kept', 'kept', 'checking', 'USD', 0)");
      await expect(tx.transaction(async (inner) => {
        await inner.run("INSERT INTO accounts (id, name, type, currency, archived) VALUES ('undone', 'undone', 'checking', 'USD', 0)");
        throw new Error('inner failed');
      })).rejects.toThrow('inner failed');
      await tx.transaction(async (inner) => {
        await inner.run("INSERT INTO accounts (id, name, type, currency, archived) VALUES ('nested-ok', 'n', 'checking', 'USD', 0)");
      });
    });
    expect(await accountIds(store)).toEqual(['kept', 'nested-ok']);

    // A nested failure the outer does not catch rolls back the whole transaction.
    await expect(conn.transaction(async (tx) => {
      await tx.run("INSERT INTO accounts (id, name, type, currency, archived) VALUES ('gone', 'g', 'checking', 'USD', 0)");
      await tx.transaction(async () => { throw new Error('inner failed'); });
    })).rejects.toThrow('inner failed');
    expect(await accountIds(store)).toEqual(['kept', 'nested-ok']);
    expect(await store.integrity()).toBe('');
  });

  const txIds = async (store: Store): Promise<string[]> => (await store.transactions.list()).map((t) => t.id).sort();

  it('(round 3) concurrent sibling nested operations that both succeed both persist', async () => {
    const store = await storeOn(open);
    await store.transaction(async (tx) => {
      await Promise.all([
        tx.transactions.saveMany([expense('a1'), expense('a2')]),
        tx.transactions.saveMany([expense('b1'), expense('b2')]),
      ]);
    });
    expect(await txIds(store)).toEqual(['a1', 'a2', 'b1', 'b2']);
    expect(await store.integrity()).toBe('');
  });

  it('(round 3) Codex reproduction: a rejected concurrent sibling leaves no write behind', async () => {
    const store = await storeOn(open);
    // B inserts b1, then fails on a duplicate id, so it has real work to undo.
    const outcome = await store.transaction(async (tx) =>
      Promise.allSettled([
        tx.transactions.saveMany([expense('a1'), expense('a2')]),
        tx.transactions.saveMany([expense('b1'), expense('b1')]),
      ]));
    expect(outcome.map((o) => o.status)).toEqual(['fulfilled', 'rejected']);
    const reason = (outcome[1] as PromiseRejectedResult).reason as Error;
    expect(reason.message).not.toMatch(/no such savepoint/i);
    // The outer transaction committed; only A's writes are durable.
    expect(await txIds(store)).toEqual(['a1', 'a2']);
    expect(await store.integrity()).toBe('');
  });

  it('(round 3) siblings succeed, then the outer rolls back: nothing persists', async () => {
    const store = await storeOn(open);
    await expect(store.transaction(async (tx) => {
      await Promise.all([
        tx.transactions.saveMany([expense('a1')]),
        tx.transactions.saveMany([expense('b1')]),
      ]);
      throw new Error('outer failed');
    })).rejects.toThrow('outer failed');
    expect(await txIds(store)).toEqual([]);
  });

  it('(round 3) a parent statement issued while a child savepoint is open runs after the child, outside it', async () => {
    const conn = await open();
    const store = await createStore({ connection: conn });
    stores.push(store);
    const insert = (id: string) => `INSERT INTO accounts (id, name, type, currency, archived) VALUES ('${id}', '${id}', 'checking', 'USD', 0)`;
    await conn.transaction(async (tx) => {
      const childEntered = deferred();
      const child = tx.transaction(async (inner) => {
        await inner.run(insert('child'));
        childEntered.resolve();
        await settle();
        throw new Error('child failed');
      });
      await childEntered.promise;
      // Issued on the parent while the child savepoint is open: queued behind it.
      const parentWrite = tx.run(insert('parent'));
      await expect(child).rejects.toThrow('child failed');
      await parentWrite;
    });
    expect(await accountIds(store)).toEqual(['parent']);
  });

  it('(round 3) queued work on a handle is rejected once its transaction has ended', async () => {
    const conn = await open();
    const store = await createStore({ connection: conn });
    stores.push(store);
    let late: Promise<void> | undefined;
    await conn.transaction(async (tx) => {
      const release = deferred();
      void tx.transaction(async () => { await release.promise; });
      // Waits behind the open child; the callback returns without awaiting it.
      late = tx.run("INSERT INTO accounts (id, name, type, currency, archived) VALUES ('late', 'l', 'checking', 'USD', 0)");
      late.catch(() => undefined);
      release.resolve();
    });
    await expect(late!).rejects.toThrow(/after its transaction ended/);
    expect(await accountIds(store)).toEqual([]);
  });

  it('a transaction handle cannot write after its transaction has ended', async () => {
    const conn = await open();
    const store = await createStore({ connection: conn });
    stores.push(store);
    let leaked: SqliteConnection | undefined;
    await conn.transaction(async (tx) => { leaked = tx; });
    await expect(leaked!.run("INSERT INTO accounts (id, name, type, currency, archived) VALUES ('late', 'l', 'checking', 'USD', 0)"))
      .rejects.toThrow(/after its transaction ended/);
    expect(await accountIds(store)).toEqual([]);
  });
});

describe('overlapping CSV and QIF imports through the real command path (#B2)', () => {
  const qif24 = '!Type:Bank\n' + Array.from({ length: 24 }, (_, i) =>
    `D09/${String(i + 1).padStart(2, '0')}/2026\nT-${i + 1}.00\nPQIF item ${i + 1}\n^\n`).join('');
  const csv1 = 'Date,Description,Amount\n2026-09-30,Coffee,4.50';

  function ids(prefix: string): () => string {
    let n = 0;
    return () => `${prefix}-${++n}`;
  }

  it('(7–10) a 1-row CSV that succeeds while a 24-row QIF fails: only the CSV batch, its provenance and its transaction persist', async () => {
    const qifInside = deferred();
    const releaseQif = deferred();
    let qifProvenanceInserts = 0;
    const conn = await openWorkerConnection(async (req) => {
      if (req.op === 'run' && req.sql?.startsWith('INSERT INTO import_rows') && req.params?.[0] === 'qif-1') {
        qifProvenanceInserts += 1;
        if (qifProvenanceInserts === 1) {
          qifInside.resolve();
          await releaseQif.promise;
        }
        if (qifProvenanceInserts === 24) throw new Error('injected QIF failure on its last row');
      }
    });
    const store = await createStore({ connection: conn });
    stores.push(store);
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));

    const qifPreview = await createQifImportPreview(store, { parsed: parseQif(qif24), accountId: 'checking', dateOrder: 'month-first' });
    const csvPreview = await createCsvImportPreview(store, {
      csv: csv1,
      mapping: { date: 'Date', memo: 'Description', amount: 'Amount' },
      accountId: 'checking',
      orientation: 'positive-is-expense',
    });
    expect(qifPreview.acceptedCount).toBe(24);
    expect(csvPreview.acceptedCount).toBe(1);

    // QIF is definitely inside its transaction before the CSV commit starts.
    const qif = commitImport(store, qifPreview, 'register.qif', { id: ids('qif'), now: () => 1 });
    await qifInside.promise;
    const csv = commitImport(store, csvPreview, 'bank.csv', { id: ids('csv'), now: () => 2 });
    let csvSettled = false;
    csv.then(() => { csvSettled = true; }, () => { csvSettled = true; });
    await settle();
    expect(csvSettled).toBe(false);
    releaseQif.resolve();

    await expect(qif).rejects.toThrow(/injected QIF failure/);
    const csvBatch = await csv;
    expect(csvBatch).toMatchObject({ id: 'csv-1', acceptedCount: 1 });

    // (8) import batches
    expect((await store.importBatches.list()).map((b) => b.id)).toEqual(['csv-1']);
    // (9) provenance
    expect((await store.importBatches.listRows('csv-1')).map((r) => r.transactionId)).toEqual(['csv-2']);
    expect(await store.importBatches.listRows('qif-1')).toEqual([]);
    // (10) transactions
    expect((await store.transactions.list()).map((t) => [t.id, t.memo])).toEqual([['csv-2', 'Coffee']]);
    expect(await store.integrity()).toBe('');
  });
});
