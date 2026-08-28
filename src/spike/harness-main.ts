import { openBrowserConnection } from '../persistence/browser/open-browser';
import { openPersistence } from '../persistence/open';
import { createAccount } from '../domain/ledger/account';
import { createTransaction } from '../domain/ledger/transaction';
import { Money } from '../domain/money/money';

/**
 * Developer diagnostic harness for the persistence spike (§33 + §10).
 *
 * Flow (driven by the Playwright test):
 *   /?seed=1  → open OPFS DB, clear, write a known marker record.
 *   /         → open the same OPFS DB and report whether the marker survived
 *               the page reload.
 *
 * Everything is reported as JSON in #root so the browser test can assert on
 * durable state deterministically. This is NOT production UI.
 */

const MARKER_MEMO = 'OPFS-DURABLE-MARKER';

interface State {
  ok: boolean;
  backend: string;
  opfs: boolean;
  crossOriginIsolated: boolean;
  action: 'seed' | 'check';
  error?: string;
  marker?: 'written' | 'found' | 'missing';
  schemaVersion?: number;
  txCount?: number;
  checkingBalanceMinor?: string;
}

type Renderer = (state: State) => void;

export function wireHarness(render: Renderer): void {
  const params = new URLSearchParams(window.location.search);
  const seed = params.has('seed') && params.get('seed') === '1';

  (async () => {
    const base: State = {
      ok: false,
      backend: '',
      opfs: false,
      crossOriginIsolated: globalThis.crossOriginIsolated === true,
      action: seed ? 'seed' : 'check',
    };
    let conn;
    try {
      conn = openBrowserConnection('meridian.db');
      const backend = await conn.ready();
      base.backend = backend;
      base.opfs = backend !== 'unavailable';
      if (!base.opfs) {
        base.error = 'OPFS persistent backend is not available; refusing non-durable storage.';
        render(base);
        return;
      }

      const { store, schemaVersion } = await openPersistence(conn);
      base.schemaVersion = schemaVersion;

      if (seed) {
        await clearAll(store);
        await store.accounts.save(
          createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }),
        );
        await store.accounts.save(
          createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }),
        );
        await store.transactions.save(
          createTransaction({
            id: 'marker-salary',
            accountId: 'acc-checking',
            date: '2026-08-01',
            amount: Money.fromDecimalString('5000.00'),
            kind: 'income',
            categoryId: 'salary',
            memo: MARKER_MEMO,
          }),
        );
        base.ok = true;
        base.marker = 'written';
        render(base);
        return;
      }

      // Check path: read records back after the reload.
      const [accounts, transactions] = await Promise.all([
        store.accounts.list(),
        store.transactions.list(),
      ]);
      const marker = transactions.find((t) => t.memo === MARKER_MEMO);
      base.txCount = transactions.length;
      base.checkingBalanceMinor = String(
        transactions
          .filter((t) => t.accountId === 'acc-checking')
          .reduce((sum, t) => sum + t.amount.minorUnits, 0n),
      );
      base.marker = marker ? 'found' : 'missing';
      base.ok = marker !== undefined && accounts.length >= 2 && transactions.length >= 1;
      render(base);
    } catch (err) {
      base.error = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      render(base);
    }
  })();

  function clearAll(
    store: import('../persistence/sqlite-repos').PersistenceStore,
  ): Promise<void> {
    return store.transaction(async () => {
      for (const a of await store.budgetAssignments.list()) {
        await store.budgetAssignments.delete(a.categoryId, a.month);
      }
      for (const t of await store.transactions.list()) {
        await store.transactions.delete(t.id);
      }
      for (const a of await store.accounts.list()) {
        await store.accounts.delete(a.id);
      }
    });
  }
}

// Auto-run when loaded as a module (this file is only reachable via the
// harness page, never the production app).
wireHarness((state) => {
  const el = document.getElementById('root');
  if (!el) return;
  el.textContent = JSON.stringify(state, null, 2);
  el.setAttribute('data-state', state.ok ? 'ok' : 'error');
  if (state.error) el.setAttribute('data-error', state.error);
});