/**
 * Application-state observability for browser-based verification.
 *
 * After the Store is initialized the app records one small JSON snapshot on the
 * `#root` element as `data-state` / `data-state-json`, so browser tests can
 * assert on **real persisted state** (backend, schema version, account and
 * transaction counts) instead of scraping rendered text or reaching into React
 * internals.
 *
 * Deliberately narrow: two data attributes on a single element. `#root`'s text
 * content is never touched — React owns it — and nothing about SQLite, SQL or
 * OPFS reaches the UI. No test-runner dependency is imported here either: the
 * browser-side helpers live in `e2e/helpers.ts`.
 *
 * Reporting is best-effort. It must never be able to fail, or slow down, a
 * successful boot.
 */

import type { Store } from '../../store';

/**
 * The snapshot published after a boot attempt.
 *
 * A discriminated union rather than a bag of optional fields: a failed boot has
 * no counts to report, and pretending otherwise would invite callers to read
 * them.
 */
export type AppStateSnapshot =
  | {
      readonly ok: true;
      readonly backend: string;
      readonly schemaVersion: number;
      readonly accountCount: number;
      readonly transactionCount: number;
      /** True when this load ran the opt-in `?seed=1` dataset. */
      readonly seeded: boolean;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

function rootElement(): HTMLElement | null {
  return document.getElementById('root');
}

/** Mark the start of a boot attempt. Clears a stale snapshot from an earlier try. */
export function reportBootStarted(): void {
  const el = rootElement();
  if (el === null) return;
  el.dataset.state = 'loading';
  delete el.dataset.stateJson;
  delete el.dataset.error;
}

/** Record the outcome of a boot attempt. */
export function reportAppState(snapshot: AppStateSnapshot): void {
  const el = rootElement();
  if (el === null) return;
  el.dataset.state = snapshot.ok ? 'ready' : 'error';
  el.dataset.stateJson = JSON.stringify(snapshot);
  if (!snapshot.ok) el.dataset.error = snapshot.error;
}

/** Record a failed boot attempt from its (typed) error. */
export function reportBootFailure(error: unknown): void {
  reportAppState({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  });
}

/** Current record counts, for the snapshot. */
export async function readCounts(
  store: Store,
): Promise<{ readonly accountCount: number; readonly transactionCount: number }> {
  const [accounts, transactions] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
  ]);
  return { accountCount: accounts.length, transactionCount: transactions.length };
}

// ---------------------------------------------------------------------------
// Opt-in deterministic dataset (`?seed=1`)
//
// Browser tests need a known starting state. The gate is a URL search param so
// a normal load can never trigger it, and the seeded records are clearly
// labelled ("Seed salary") so they are obvious in any screenshot or trace.
// ---------------------------------------------------------------------------

const SEED_PARAM = 'seed';

/** True only when the page was loaded with `?seed=1`. */
export function shouldSeed(): boolean {
  try {
    return new URLSearchParams(window.location.search).get(SEED_PARAM) === '1';
  } catch {
    return false;
  }
}

/**
 * Reset the database and write a known dataset: two accounts and a small
 * ledger with an income, an expense, a transfer pair and a pending row.
 * Returns the resulting transaction count, or `null` when seeding was not
 * requested.
 *
 * Every seeded row is memo-prefixed `Seed ` so it is unmistakable in a
 * screenshot, trace or bug report.
 */
export async function seedStoreIfRequested(store: Store): Promise<number | null> {
  if (!shouldSeed()) return null;

  const { createAccount } = await import('../../domain/ledger/account');
  const { createTransaction } = await import('../../domain/ledger/transaction');
  const { Money } = await import('../../domain/money/money');

  // Start from a known-empty database so a previous run cannot leak into this one.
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
      id: 't-seed-salary',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: Money.fromDecimalString('5000.00'),
      kind: 'income',
      categoryId: 'salary',
      memo: 'Seed salary',
    }),
  );
  await store.transactions.create(
    createTransaction({
      id: 't-seed-groceries',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: Money.fromDecimalString('-150.00'),
      kind: 'expense',
      categoryId: 'groceries',
      memo: 'Seed groceries',
    }),
  );
  // A transfer is two legs sharing one transferId, summing to exactly zero.
  const outLeg = createTransaction({
    id: 't-seed-transfer-out',
    accountId: 'acc-checking',
    date: '2026-08-03',
    amount: Money.fromDecimalString('-1000.00'),
    kind: 'transfer',
    transferId: 'tr-seed-1',
    memo: 'Seed transfer',
  });
  const inLeg = createTransaction({
    id: 't-seed-transfer-in',
    accountId: 'acc-savings',
    date: '2026-08-03',
    amount: Money.fromDecimalString('1000.00'),
    kind: 'transfer',
    transferId: 'tr-seed-1',
    memo: 'Seed transfer',
  });
  await store.transactions.createTransfer([outLeg, inLeg]);
  await store.transactions.create(
    createTransaction({
      id: 't-seed-pending',
      accountId: 'acc-checking',
      date: '2026-08-04',
      amount: Money.fromDecimalString('-70.00'),
      kind: 'expense',
      categoryId: 'groceries',
      status: 'pending',
      memo: 'Seed pending',
    }),
  );

  const transactions = await store.transactions.list();
  return transactions.length;
}