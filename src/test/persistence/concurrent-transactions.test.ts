import { describe, expect, it } from 'vitest';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { WorkerSqliteConnection } from '../../persistence/browser/worker-client';
import type { SqliteConnection } from '../../persistence/connection';
import { InvalidStoreStateError } from '../../persistence/errors';
import { openNodeConnection } from '../../persistence/node/open-node';
import type { Oo1SqliteConnection } from '../../persistence/sqlite/oo1-connection';
import { createStore, type Store } from '../../store/store';

/**
 * 1.0.0-rc.1 finding B2 — transaction isolation.
 *
 * Nesting used to be inferred from a shared depth counter, so an independent
 * operation that arrived while another transaction was open joined it: an
 * acknowledged write could be erased by the other transaction's rollback, and
 * a rejected transaction's writes could be committed by the other's COMMIT.
 * Every scenario runs on both production adapters: the oo1 connection and the
 * browser worker client (over an in-process stand-in for `db.worker.js` that
 * speaks the same message protocol). Ordering is forced with latches, not
 * sleeps: an independent operation starts only after the transaction it could
 * be confused with has provably entered its callback.
 */

/** Minimal stand-in for `db.worker.js`: same request/response envelope, async replies. */
class InProcessDbWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor(private readonly conn: Oo1SqliteConnection) {}

  postMessage(req: { id: number; op: string; sql?: string; params?: never[]; rows?: never[][]; version?: number }): void {
    void this.handle(req).then((resp) => setTimeout(() => this.onmessage?.({ data: resp } as MessageEvent), 0));
  }

  terminate(): void {}

  private async handle(req: { id: number; op: string; sql?: string; params?: never[]; rows?: never[][]; version?: number }): Promise<unknown> {
    try {
      switch (req.op) {
        case 'open': return { id: req.id, ok: true, value: { backend: 'opfs-sahpool' } };
        case 'exec': await this.conn.exec(req.sql!); return { id: req.id, ok: true };
        case 'all': return { id: req.id, ok: true, value: await this.conn.all(req.sql!, req.params) };
        case 'get': return { id: req.id, ok: true, value: (await this.conn.get(req.sql!, req.params)) ?? null };
        case 'run': await this.conn.run(req.sql!, req.params); return { id: req.id, ok: true };
        case 'runMany': await this.conn.runMany(req.sql!, req.rows ?? []); return { id: req.id, ok: true };
        case 'userVersion': return { id: req.id, ok: true, value: await this.conn.userVersion() };
        case 'setUserVersion': await this.conn.setUserVersion(req.version ?? 0); return { id: req.id, ok: true };
        case 'integrityCheck': return { id: req.id, ok: true, value: await this.conn.integrityCheck() };
        case 'close': await this.conn.close(); return { id: req.id, ok: true };
        default: return { id: req.id, ok: false, code: 'WORKER_INVALID_INPUT', error: `unknown op '${req.op}'` };
      }
    } catch (err) {
      return { id: req.id, ok: false, code: 'WORKER_PERSISTENCE_FAILED', error: String(err) };
    }
  }
}

const ADAPTERS: ReadonlyArray<readonly [string, () => Promise<SqliteConnection>]> = [
  ['oo1 connection', () => openNodeConnection()],
  ['worker client', async () => new WorkerSqliteConnection(new InProcessDbWorker(await openNodeConnection()) as unknown as Worker)],
];

function latch(): { readonly promise: Promise<void>; readonly open: () => void } {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { promise, open };
}

/** Resolves to the settled status, or 'pending' if `promise` has not settled within a few macrotasks. */
async function statusSoon(promise: Promise<unknown>): Promise<'fulfilled' | 'rejected' | 'pending'> {
  return Promise.race([
    promise.then(() => 'fulfilled' as const, () => 'rejected' as const),
    new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 30)),
  ]);
}

const account = (id: string) => createAccount({ id, name: id, type: 'checking' });
const expense = (id: string) =>
  createTransaction({ id, accountId: 'acc', date: '2026-01-01', amount: Money.fromDecimalString('-1.00', 'USD'), kind: 'expense' });
const transferPair = (id: string) =>
  [
    createTransaction({ id: `${id}-out`, accountId: 'acc', date: '2026-01-02', amount: Money.fromDecimalString('-5.00', 'USD'), kind: 'transfer', transferId: id }),
    createTransaction({ id: `${id}-in`, accountId: 'acc2', date: '2026-01-02', amount: Money.fromDecimalString('5.00', 'USD'), kind: 'transfer', transferId: id }),
  ] as const;

async function accountIds(store: Store): Promise<string[]> {
  return (await store.accounts.list()).map((a) => a.id).sort();
}
async function transactionIds(store: Store): Promise<string[]> {
  return (await store.transactions.list()).map((t) => t.id).sort();
}

describe.each(ADAPTERS)('transaction isolation (%s)', (_label, open) => {
  async function freshStore(): Promise<Store> {
    return createStore({ connection: await open() });
  }

  it('an independent plain write during a failing transaction persists and is not rolled back with it', async () => {
    const store = await freshStore();
    const entered = latch();
    const release = latch();
    const a = store.transaction(async (tx) => {
      await tx.accounts.create(account('a1'));
      entered.open();
      await release.promise;
      throw new Error('A fails');
    });
    await entered.promise;
    const b = store.accounts.create(account('b1'));
    // B is independent: it waits for A to end rather than joining A.
    expect(await statusSoon(b)).toBe('pending');
    release.open();
    await expect(a).rejects.toThrow('A fails');
    await expect(b).resolves.toBeUndefined();
    expect(await accountIds(store)).toEqual(['b1']);
    expect(await store.integrity()).toBe('');
  });

  it('a failing independent transaction that overlaps a committing one leaves none of its writes', async () => {
    const store = await freshStore();
    const aEntered = latch();
    const bEntered = latch();
    const a = store.transaction(async (tx) => {
      await tx.accounts.create(account('a1'));
      aEntered.open();
    });
    await aEntered.promise;
    const b = store.transaction(async (tx) => {
      await tx.accounts.create(account('b1'));
      bEntered.open();
      await tx.accounts.create(account('b2'));
      throw new Error('B fails');
    });
    await expect(a).resolves.toBeUndefined();
    await expect(b).rejects.toThrow('B fails');
    await bEntered.promise;
    expect(await accountIds(store)).toEqual(['a1']);
    expect(await store.integrity()).toBe('');
  });

  it('two overlapping successful transactions both persist, one after the other', async () => {
    const store = await freshStore();
    const order: string[] = [];
    const aEntered = latch();
    const release = latch();
    const a = store.transaction(async (tx) => {
      order.push('a:start');
      await tx.accounts.create(account('a1'));
      aEntered.open();
      await release.promise;
      await tx.accounts.create(account('a2'));
      order.push('a:end');
    });
    await aEntered.promise;
    const b = store.transaction(async (tx) => {
      order.push('b:start');
      await tx.accounts.create(account('b1'));
      order.push('b:end');
    });
    expect(await statusSoon(b)).toBe('pending');
    release.open();
    await Promise.all([a, b]);
    expect(order).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
    expect(await accountIds(store)).toEqual(['a1', 'a2', 'b1']);
  });

  it('one transaction failing while an overlapping one succeeds keeps only the successful writes', async () => {
    const store = await freshStore();
    const entered = latch();
    const release = latch();
    const a = store.transaction(async (tx) => {
      await tx.accounts.create(account('a1'));
      entered.open();
      await release.promise;
      throw new Error('A fails');
    });
    await entered.promise;
    const b = store.transaction(async (tx) => {
      await tx.accounts.create(account('b1'));
    });
    release.open();
    const [ra, rb] = await Promise.allSettled([a, b]);
    expect([ra.status, rb.status]).toEqual(['rejected', 'fulfilled']);
    expect(await accountIds(store)).toEqual(['b1']);
  });

  it('a repository transfer that starts during another transaction is atomic on its own', async () => {
    const store = await freshStore();
    await store.accounts.create(account('acc'));
    await store.accounts.create(account('acc2'));
    await store.transactions.create(expense('taken'));
    const entered = latch();
    const a = store.transaction(async (tx) => {
      await tx.accounts.create(account('a1'));
      entered.open();
    });
    await entered.promise;
    // The first leg inserts; the second collides with an existing id, so the
    // transfer must leave no leg behind even though `a` commits meanwhile.
    const [out, into] = transferPair('dup');
    const b = store.transactions.createTransfer([out, { ...into, id: 'taken' }]);
    await expect(a).resolves.toBeUndefined();
    await expect(b).rejects.toThrow();
    expect(await transactionIds(store)).toEqual(['taken']);
    expect((await store.transactions.list()).find((t) => t.transferId === 'dup')).toBeUndefined();
  });

  it('supports intentional nesting through the handle, with an outer rollback undoing nested success', async () => {
    const store = await freshStore();
    await store.accounts.create(account('acc'));
    await store.transaction(async (tx) => {
      await tx.transactions.saveMany([expense('n1'), expense('n2')]);
    });
    expect(await transactionIds(store)).toEqual(['n1', 'n2']);

    await expect(
      store.transaction(async (tx) => {
        await tx.transactions.saveMany([expense('n3')]);
        throw new Error('outer fails after nested success');
      }),
    ).rejects.toThrow('outer fails');
    expect(await transactionIds(store)).toEqual(['n1', 'n2']);
  });

  it('a caught nested failure rolls back only its savepoint; the outer transaction commits the rest', async () => {
    const store = await freshStore();
    await store.accounts.create(account('acc'));
    await store.transaction(async (tx) => {
      await tx.transactions.create(expense('kept'));
      await expect(tx.transactions.saveMany([expense('dropped'), expense('kept')])).rejects.toThrow();
    });
    expect(await transactionIds(store)).toEqual(['kept']);
    expect(await store.integrity()).toBe('');
  });

  it('sibling nested operations started together on one handle run one at a time and fail independently', async () => {
    const store = await freshStore();
    await store.accounts.create(account('acc'));
    await store.transaction(async (tx) => {
      const results = await Promise.allSettled([
        tx.transactions.saveMany([expense('a1'), expense('a2')]),
        tx.transactions.saveMany([expense('b1'), expense('b1')]),
      ]);
      expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    });
    expect(await transactionIds(store)).toEqual(['a1', 'a2']);
    expect(await store.integrity()).toBe('');
  });

  it('a handle used after its transaction ended is rejected and writes nothing', async () => {
    const store = await freshStore();
    let leaked: Parameters<Parameters<Store['transaction']>[0]>[0] | undefined;
    await store.transaction(async (tx) => {
      leaked = tx;
    });
    await expect(leaked!.accounts.create(account('late'))).rejects.toBeInstanceOf(InvalidStoreStateError);
    expect(await accountIds(store)).toEqual([]);
  });

  it('many overlapping transactions, nested writes and plain writes all settle without deadlock', async () => {
    const store = await freshStore();
    await store.accounts.create(account('acc'));
    const work: Promise<unknown>[] = [];
    for (let i = 0; i < 10; i += 1) {
      work.push(store.transaction(async (tx) => {
        await tx.transactions.saveMany([expense(`t${i}`)]);
        if (i % 3 === 0) throw new Error(`fail ${i}`);
      }));
      work.push(store.accounts.create(account(`p${i}`)));
    }
    const settled = await Promise.race([
      Promise.allSettled(work),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 4000)),
    ]);
    expect(settled).not.toBe('timeout');
    expect(await transactionIds(store)).toEqual(['t1', 't2', 't4', 't5', 't7', 't8']);
    expect((await accountIds(store)).filter((id) => id.startsWith('p'))).toHaveLength(10);
  });
});
