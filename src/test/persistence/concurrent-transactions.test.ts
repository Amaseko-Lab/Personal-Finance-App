import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { openPersistence } from '../../persistence/open';
import type { PersistenceStore } from '../../persistence/sqlite-repos';
import { money } from './spike-fixtures';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';

/**
 * Regression for finding B2 (independent verification, 2026-09-24):
 * `SqliteConnection.transaction()` tracked nesting with a single shared
 * `_txnDepth` counter. Two logically INDEPENDENT callers invoking
 * `transaction()` concurrently (e.g. via `Promise.all`, as two unrelated
 * features writing at the same time would) both observed the counter
 * incremented by the other and were treated as if one were nested inside the
 * other's transaction, sharing its SAVEPOINT/BEGIN scope. If the first
 * caller's transaction later failed and rolled back, the second caller's
 * already-"successful" (promise-resolved) write was silently discarded too.
 *
 * The fix serializes independent (root) transactions through a queue so they
 * never interleave: each fully commits or rolls back before the next begins.
 * Genuine nesting (a transaction() call made synchronously from within an
 * already-running transaction's own callback, e.g. backup restore calling a
 * repository's self-transactional save) is unaffected and still uses
 * SAVEPOINT — covered by the existing atomicity.test.ts suite.
 */
describe('independent concurrent transactions (#B2)', () => {
  async function freshStore(): Promise<PersistenceStore> {
    const conn = await openNodeConnection();
    const { store } = await openPersistence(conn);
    return store;
  }

  it('an independent successful transaction is not rolled back by an unrelated failing one', async () => {
    const store = await freshStore();
    try {
      await store.accounts.save(createAccount({ id: 'acc-a', name: 'A', type: 'checking' }));
      await store.accounts.save(createAccount({ id: 'acc-b', name: 'B', type: 'checking' }));

      // Fire two unrelated transactions concurrently, without either awaiting
      // the other first — the shape that used to corrupt via shared depth.
      const failing = store.transaction(async () => {
        await store.transactions.save(
          createTransaction({ id: 'doomed', accountId: 'acc-a', date: '2026-01-01', amount: money('-10.00'), kind: 'expense' }),
        );
        // Yield so the two transactions' operations can interleave in time.
        await new Promise((resolve) => setTimeout(resolve, 5));
        throw new Error('unrelated failure');
      });
      const succeeding = store.transaction(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        await store.transactions.save(
          createTransaction({ id: 'safe', accountId: 'acc-b', date: '2026-01-01', amount: money('20.00'), kind: 'income' }),
        );
      });

      await expect(failing).rejects.toThrow('unrelated failure');
      await expect(succeeding).resolves.toBeUndefined();

      const ids = (await store.transactions.list()).map((t) => t.id).sort();
      // The failing transaction's write must never have persisted...
      expect(ids).not.toContain('doomed');
      // ...and the independent, already-resolved write must survive it.
      expect(ids).toContain('safe');
    } finally {
      await store.close();
    }
  });

  it('two independent successful transactions both commit when run concurrently', async () => {
    const store = await freshStore();
    try {
      await store.accounts.save(createAccount({ id: 'acc-a', name: 'A', type: 'checking' }));
      await store.accounts.save(createAccount({ id: 'acc-b', name: 'B', type: 'checking' }));

      const first = store.transaction(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        await store.transactions.save(
          createTransaction({ id: 'first', accountId: 'acc-a', date: '2026-01-01', amount: money('-5.00'), kind: 'expense' }),
        );
      });
      const second = store.transaction(async () => {
        await store.transactions.save(
          createTransaction({ id: 'second', accountId: 'acc-b', date: '2026-01-01', amount: money('5.00'), kind: 'income' }),
        );
      });

      await Promise.all([first, second]);

      const ids = (await store.transactions.list()).map((t) => t.id).sort();
      expect(ids).toEqual(['first', 'second']);
    } finally {
      await store.close();
    }
  });
});
