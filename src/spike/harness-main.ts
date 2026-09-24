import { createBrowserStore } from '../store';
import { createAccount } from '../domain/ledger/account';
import { createTransaction } from '../domain/ledger/transaction';
import { Money } from '../domain/money/money';
import { seedAllowedOn } from '../app/store/seed-hosts';

/**
 * Developer diagnostic harness for persistence (§33).
 *
 * Flow (driven by the Playwright test):
 *   /?seed=1  → open OPFS Store, reset, write a known marker record.
 *   /         → open the same OPFS Store and report whether the marker survived
 *               the page reload.
 *
 * Everything is reported as JSON in #root so the browser test can assert on
 * durable state deterministically. This is developer-only tooling — it is NOT
 * linked from production navigation, and uses the production `createBrowserStore()`
 * API so the harness doubles as a live smoke check of the real Store.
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
    // The harness opens the real database and `?seed=1` erases it, so off a
    // loopback host (any real deployment) it never touches storage.
    if (!seedAllowedOn(window.location.hostname)) {
      base.error = 'The persistence harness runs only on a local development host.';
      render(base);
      return;
    }

    let store;
    try {
      store = await createBrowserStore('meridian.db');
      base.backend = store.backend;
      base.opfs = store.backend !== 'unavailable';
      base.schemaVersion = store.schemaVersion;
      if (!base.opfs) {
        base.error = 'OPFS persistent backend is not available; refusing non-durable storage.';
        render(base);
        return;
      }

      if (seed) {
        // Reset to empty, then write the known marker.
        await store.backup.restore({
          formatVersion: 1,
          schemaVersion: store.schemaVersion,
          currency: 'USD',
          accounts: [],
          transactions: [],
          budgetAssignments: [],
        });
        await store.accounts.create(
          createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }),
        );
        await store.accounts.create(
          createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }),
        );
        await store.transactions.create(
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
    } finally {
      if (store !== undefined) await store.close().catch(() => undefined);
    }
  })();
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