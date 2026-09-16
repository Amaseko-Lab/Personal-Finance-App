import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { openPersistence } from '../../persistence/open';
import { Ledger } from '../../domain/ledger/ledger';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

/**
 * Spike §25 — lightweight performance sanity check. The goal is to detect an
 * obviously impractical architecture, not to micro-benchmark. Results are
 * reported in the PERSISTENCE_SPIKE_REPORT; thresholds here are deliberately
 * loose so the test is not flaky on slow CI.
 *
 * Environment: Node-WASM (official @sqlite.org/sqlite-wasm), in-memory DB.
 * Browser/OPFS numbers differ (see report).
 */
describe('performance sanity (§25)', () => {
  // The operation assertions allow 30s + 5s + 5s under full-suite contention.
  it('inserts and reloads 10,000 transactions and rebuilds the ledger in reasonable time', async () => {
    const N = 10_000;
    const checking = createAccount({ id: 'a-check', name: 'Checking', type: 'checking' });
    const savings = createAccount({ id: 'a-sav', name: 'Savings', type: 'savings' });

    const txs: Array<Parameters<typeof createTransaction>[0]> = [];
    for (let i = 0; i < N; i++) {
      const day = (i % 28) + 1;
      const month = (i % 12) + 1;
      const date = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (i % 997 === 0) {
        // a transfer pair every ~1000 rows
        txs.push({ id: `tr-out-${i}`, accountId: 'a-check', date, amount: Money.fromDecimalString('-100.00'), kind: 'transfer', transferId: `tr-${i}` });
        txs.push({ id: `tr-in-${i}`, accountId: 'a-sav', date, amount: Money.fromDecimalString('100.00'), kind: 'transfer', transferId: `tr-${i}` });
      } else if (i % 137 === 0) {
        // a split every ~137 rows
        txs.push({
          id: `sp-${i}`, accountId: 'a-check', date, amount: Money.fromDecimalString('-100.00'), kind: 'expense',
          splits: [
            { categoryId: 'dining', amount: Money.fromDecimalString('-60.00') },
            { categoryId: 'entertainment', amount: Money.fromDecimalString('-40.00') },
          ],
        });
      } else if (i % 3 === 0) {
        txs.push({ id: `inc-${i}`, accountId: 'a-check', date, amount: Money.fromDecimalString('2000.00'), kind: 'income', categoryId: 'salary' });
      } else {
        txs.push({ id: `exp-${i}`, accountId: 'a-check', date, amount: Money.fromDecimalString(`-${(i % 200) + 1}.50`), kind: 'expense', categoryId: 'groceries' });
      }
    }

    const conn = await openNodeConnection();
    const { store } = await openPersistence(conn);
    try {
      await store.accounts.save(checking);
      await store.accounts.save(savings);

      // Build domain transactions from inputs (domain construction is the same
      // path the app uses; it also validates, so it is part of the "insert" cost).
      const domain = txs.map(createTransaction);

      // 1) bulk insert (single atomic transaction via saveMany).
      const t0 = performance.now();
      await store.transaction(async () => {
        await store.transactions.saveMany(domain);
      });
      const insertMs = performance.now() - t0;

      // 2) load / query.
      const t1 = performance.now();
      const loaded = await store.transactions.list();
      const loadMs = performance.now() - t1;
      expect(loaded.length).toBe(domain.length);

      // 3) Ledger reconstruction (authoritative derivation).
      const t2 = performance.now();
      const accounts = await store.accounts.list();
      const ledger = Ledger.from(accounts, loaded);
      const ledgerMs = performance.now() - t2;
      expect(ledger.transfers().length).toBeGreaterThan(0);

      // Loose, non-flaky bounds.
      expect(insertMs).toBeLessThan(30_000);
      expect(loadMs).toBeLessThan(5_000);
      expect(ledgerMs).toBeLessThan(5_000);

      // Report for the spike doc.
      console.log(`[perf] ${N} transactions: insert=${insertMs.toFixed(0)}ms, load=${loadMs.toFixed(0)}ms, ledger=${ledgerMs.toFixed(0)}ms`);
    } finally {
      await store.close();
    }
  }, 45_000);
});