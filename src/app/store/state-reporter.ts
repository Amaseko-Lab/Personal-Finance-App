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
import { seedAllowedOn } from './seed-hosts';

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

/** The deterministic corpus requested via `?seed=`, or `null` when none. */
export type SeedKind = '1' | 'history' | 'large' | 'reports' | 'portfolio';

/**
 * The active seed kind from the URL, or `null`.
 *
 * Four deterministic corpora are supported (all browser tests only, never a
 * normal load): `1` (the Stage 1 small ledger), `history` (a 16-month corpus
 * carrying every drill-through fixture), `large` (a ~10k-row smoke corpus) and
 * `reports` (the Stage 14 spending-report corpus), and `portfolio` (the roadmap
 * Stage 15–18 household corpus in `seed-portfolio.ts`).
 * Anything else is ignored — an unknown seed value must behave like no seed,
 * and so is every seed on a non-loopback host (see {@link seedAllowedOn}).
 */
export function activeSeedKind(): SeedKind | null {
  try {
    if (!seedAllowedOn(window.location.hostname)) return null;
    const value = new URLSearchParams(window.location.search).get(SEED_PARAM);
    if (value === '1' || value === 'history' || value === 'large' || value === 'reports' || value === 'portfolio') return value;
    return null;
  } catch {
    return null;
  }
}

/** True only when the page was loaded with a known `?seed=` value. */
export function shouldSeed(): boolean {
  return activeSeedKind() !== null;
}

/**
 * Reset the database and write the requested deterministic corpus.
 * Returns the resulting transaction count, or `null` when seeding was not
 * requested.
 *
 * Every seeded row is memo-prefixed `Seed ..` (or `Seed history ..` /
 * `Seed large ..`) so it is unmistakable in a screenshot, trace or bug report.
 * `?seed=1` keeps its exact original dataset and behaviour.
 */
export async function seedStoreIfRequested(store: Store): Promise<number | null> {
  const kind = activeSeedKind();
  if (kind === null) return null;

  if (kind === 'history') return seedHistory(store);
  if (kind === 'large') return seedLarge(store);
  if (kind === 'reports') return seedReports(store);
  if (kind === 'portfolio') {
    const { seedPortfolio } = await import('./seed-portfolio');
    return seedPortfolio(store);
  }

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

// ---------------------------------------------------------------------------
// `?seed=history` — a 16-month corpus that exercises every Overview / Net Worth
// drill-through fixture with exact, hand-derived totals.
//
// Accounts (created before any transaction; `acc-old` is archived during the run):
//   - acc-checking (checking, active)  — the main ordinary flow account
//   - acc-savings  (savings, active)   — transfer legs gather here
//   - acc-cc       (credit)            — a liability that dips negative
//   - acc-old      (savings, archived) — frozen at its May 2025 opening, then archived
//
// The selected month used by the E2E is 2026-08. Cleared balances as of that
// month's end (2026-08-31) and the derived figures we assert, derived from the
// rows below (pending rows never count toward cleared/net-worth/reporting):
//
//   Checking cleared  = 1000 (open) −300 +25 (Aug-25) + 12×2700 months
//                     + 2400 −400 (Dec-25) + 2150 (Aug-26) = 33_175
//                       (each flattened salary+groceries month lands +2700;
//                        Dec-25 adds −400 for the credit-card transfer)
//                       → current 33_100 after the −75 pending row ("Seed history pending")
//   Savings  cleared  = 2000 +300 (tr-1) +500 (tr-3) = 2_800
//   Credit   cleared  = −80 (Sep) −90 (Nov) +400 (Dec pay) −300 (Aug-26) = −70
//   Old      cleared  = 500 (never changes; archived, balance retained)
//
//   Net worth as of 2026-08-31 = 33_175 + 2_800 − 70 + 500 = 36_405  → "$36,405.00"
//   (net-worthy arithmetic: each monthly net-worth sample at month close; the
//    August-2026 month-over-month delta is +2_350, matching ordinary net.)
//
//   2026-08 flow: income 3_000, spending 200+150+300 = 650, ordinary net 2_350.
//   2026-08 budget pulse: assigned 200+250 = 450, spent 650,
//     groceries 200−200=0, dining 250−300=−50, other 0−150=−150 → remaining −200,
//     overspentCount 2, categoryCount 3.
//   2026-08 goal pulse: liquid = checking+savings (cc and archived excluded)
//     = 33_175+2_800 = 35_975; budgetRemaining −200; one contribution 500 →
//     availableToBudget = 35_975 − (−200) − 500 = 35_675; capacity 35_675.
//   Monthly net-worth samples (month close): 2025-05:3500 06:3500 07:3500
//     08:3525 09:6145 10:8945 11:11655 12:14455 2026-01:17255 02:20055
//     03:22855 04:25655 05:28455 06:31255 07:34055 08:36405.
// ---------------------------------------------------------------------------
async function seedHistory(store: Store): Promise<number> {
  const { createAccount } = await import('../../domain/ledger/account');
  const { createTransaction } = await import('../../domain/ledger/transaction');
  const { Money } = await import('../../domain/money/money');
  const { createBudgetAssignment } = await import('../../domain/budget/assignment');
  const { createGoal, createGoalContribution } = await import('../../domain/goals');
  type Tx = ReturnType<typeof createTransaction>;

  await store.backup.restore({
    formatVersion: 1,
    schemaVersion: store.schemaVersion,
    currency: 'USD',
    accounts: [],
    transactions: [],
    budgetAssignments: [],
  });

  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }));
  await store.accounts.create(createAccount({ id: 'acc-cc', name: 'Credit Card', type: 'credit' }));
  await store.accounts.create(createAccount({ id: 'acc-old', name: 'Old Savings', type: 'savings' }));

  const usd = (s: string) => Money.fromDecimalString(s, 'USD');

  const rows: Tx[] = [
    // ---- 2025-05: opening balances ---------------------------------------
    createTransaction({ id: 'h-2025-05-open-ch', accountId: 'acc-checking', date: '2025-05-01', amount: usd('1000.00'), kind: 'openingBalance', memo: 'Seed history opening' }),
    createTransaction({ id: 'h-2025-05-open-sav', accountId: 'acc-savings', date: '2025-05-01', amount: usd('2000.00'), kind: 'openingBalance', memo: 'Seed history opening' }),
    createTransaction({ id: 'h-2025-05-open-old', accountId: 'acc-old', date: '2025-05-01', amount: usd('500.00'), kind: 'openingBalance', memo: 'Seed history opening' }),
    // ---- 2025-06 / 2025-07: two zero-activity months (honest zero samples) ----
    // ---- 2025-08: a transfer pair + a refund -----------------------------
    createTransaction({ id: 'h-2025-08-tfr-out', accountId: 'acc-checking', date: '2025-08-01', amount: usd('-300.00'), kind: 'transfer', transferId: 'tr-h-1', memo: 'Seed history transfer' }),
    createTransaction({ id: 'h-2025-08-tfr-in', accountId: 'acc-savings', date: '2025-08-01', amount: usd('300.00'), kind: 'transfer', transferId: 'tr-h-1', memo: 'Seed history transfer' }),
    createTransaction({ id: 'h-2025-08-refund', accountId: 'acc-checking', date: '2025-08-05', amount: usd('25.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history refund' }),
    // ---- 2025-09: salary + groceries + a split expense + a credit charge ----
    createTransaction({ id: 'h-2025-09-salary', accountId: 'acc-checking', date: '2025-09-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2025-09-groceries', accountId: 'acc-checking', date: '2025-09-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2025-09-split', accountId: 'acc-checking', date: '2025-09-06', amount: usd('-100.00'), kind: 'expense', splits: [{ categoryId: 'groceries', amount: usd('-60.00') }, { categoryId: 'dining', amount: usd('-40.00') }], memo: 'Seed history split' }),
    createTransaction({ id: 'h-2025-09-cc', accountId: 'acc-cc', date: '2025-09-07', amount: usd('-80.00'), kind: 'expense', categoryId: 'dining', memo: 'Seed history cc dining' }),
    // ---- 2025-10: salary + groceries + a pending row ----------------------
    createTransaction({ id: 'h-2025-10-salary', accountId: 'acc-checking', date: '2025-10-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2025-10-groceries', accountId: 'acc-checking', date: '2025-10-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2025-10-pending', accountId: 'acc-checking', date: '2025-10-20', amount: usd('-50.00'), kind: 'expense', categoryId: 'groceries', status: 'pending', memo: 'Seed history pending' }),
    // ---- 2025-11: salary + groceries + a credit charge --------------------
    createTransaction({ id: 'h-2025-11-salary', accountId: 'acc-checking', date: '2025-11-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2025-11-groceries', accountId: 'acc-checking', date: '2025-11-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2025-11-cc', accountId: 'acc-cc', date: '2025-11-07', amount: usd('-90.00'), kind: 'expense', categoryId: 'dining', memo: 'Seed history cc dining' }),
    // ---- 2025-12: salary + groceries + credit-card payment transfer --------
    createTransaction({ id: 'h-2025-12-salary', accountId: 'acc-checking', date: '2025-12-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2025-12-groceries', accountId: 'acc-checking', date: '2025-12-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2025-12-ccpay-out', accountId: 'acc-checking', date: '2025-12-10', amount: usd('-400.00'), kind: 'transfer', transferId: 'tr-h-2', memo: 'Seed history cc payment' }),
    createTransaction({ id: 'h-2025-12-ccpay-in', accountId: 'acc-cc', date: '2025-12-10', amount: usd('400.00'), kind: 'transfer', transferId: 'tr-h-2', memo: 'Seed history cc payment' }),
    // ---- 2026-01..2026-07: recurring salary + groceries --------------------
    createTransaction({ id: 'h-2026-01-salary', accountId: 'acc-checking', date: '2026-01-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2026-01-groceries', accountId: 'acc-checking', date: '2026-01-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2026-02-salary', accountId: 'acc-checking', date: '2026-02-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2026-02-groceries', accountId: 'acc-checking', date: '2026-02-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2026-03-salary', accountId: 'acc-checking', date: '2026-03-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2026-03-groceries', accountId: 'acc-checking', date: '2026-03-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2026-04-salary', accountId: 'acc-checking', date: '2026-04-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2026-04-groceries', accountId: 'acc-checking', date: '2026-04-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2026-05-salary', accountId: 'acc-checking', date: '2026-05-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2026-05-groceries', accountId: 'acc-checking', date: '2026-05-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2026-06-salary', accountId: 'acc-checking', date: '2026-06-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2026-06-groceries', accountId: 'acc-checking', date: '2026-06-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2026-07-salary', accountId: 'acc-checking', date: '2026-07-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2026-07-groceries', accountId: 'acc-checking', date: '2026-07-05', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    // ---- 2026-08 (selected month): salary + groceries + dining + transfer + credit + pending ----
    createTransaction({ id: 'h-2026-08-salary', accountId: 'acc-checking', date: '2026-08-01', amount: usd('3000.00'), kind: 'income', categoryId: 'salary', memo: 'Seed history salary' }),
    createTransaction({ id: 'h-2026-08-groceries', accountId: 'acc-checking', date: '2026-08-03', amount: usd('-200.00'), kind: 'expense', categoryId: 'groceries', memo: 'Seed history groceries' }),
    createTransaction({ id: 'h-2026-08-dining', accountId: 'acc-checking', date: '2026-08-05', amount: usd('-150.00'), kind: 'expense', categoryId: 'other', memo: 'Seed history dining' }),
    createTransaction({ id: 'h-2026-08-tfr-out', accountId: 'acc-checking', date: '2026-08-06', amount: usd('-500.00'), kind: 'transfer', transferId: 'tr-h-3', memo: 'Seed history transfer' }),
    createTransaction({ id: 'h-2026-08-tfr-in', accountId: 'acc-savings', date: '2026-08-06', amount: usd('500.00'), kind: 'transfer', transferId: 'tr-h-3', memo: 'Seed history transfer' }),
    createTransaction({ id: 'h-2026-08-cc', accountId: 'acc-cc', date: '2026-08-08', amount: usd('-300.00'), kind: 'expense', categoryId: 'dining', memo: 'Seed history cc dining' }),
    createTransaction({ id: 'h-2026-08-pending', accountId: 'acc-checking', date: '2026-08-10', amount: usd('-75.00'), kind: 'expense', categoryId: 'groceries', status: 'pending', memo: 'Seed history pending' }),
  ];
  await store.transactions.saveMany(rows);

  // Budget assignments so the budget/goal pulse is non-trivial in the selected month.
  await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'groceries', month: '2026-08', assigned: usd('200.00'), rollover: 'none' }));
  await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'dining', month: '2026-08', assigned: usd('250.00'), rollover: 'none' }));

  // A goal and one explicit contribution (planning metadata, never ledger history).
  await store.goals.create(createGoal({ id: 'g-car', name: 'Car fund', target: usd('5000.00') }));
  await store.goalContributions.create(createGoalContribution({ id: 'gc-car-1', goalId: 'g-car', date: '2026-08-02', amount: usd('500.00') }));

  // Archive the old account mid-run; its retained balance still counts toward net worth.
  await store.accounts.archive('acc-old');

  return rows.length;
}

// ---------------------------------------------------------------------------
// `?seed=large` — a deterministic ~10k-transaction corpus across 36 months for
// the browser performance smoke. Amounts come from a fixed-seed LCG so the
// corpus is reproducible (the E2E asserts only loose sanity bounds on time).
// ---------------------------------------------------------------------------
async function seedLarge(store: Store): Promise<number> {
  const { createAccount } = await import('../../domain/ledger/account');
  const { createTransaction } = await import('../../domain/ledger/transaction');
  const { Money } = await import('../../domain/money/money');
  type Tx = ReturnType<typeof createTransaction>;

  await store.backup.restore({
    formatVersion: 1,
    schemaVersion: store.schemaVersion,
    currency: 'USD',
    accounts: [],
    transactions: [],
    budgetAssignments: [],
  });

  const ACCOUNTS = [
    { id: 'acc-checking', name: 'Checking', type: 'checking' as const },
    { id: 'acc-savings', name: 'Savings', type: 'savings' as const },
    { id: 'acc-credit', name: 'Credit', type: 'credit' as const },
    { id: 'acc-investment', name: 'Investment', type: 'investment' as const },
  ] as const;
  for (const account of ACCOUNTS) {
    await store.accounts.create(createAccount({ id: account.id, name: account.name, type: account.type }));
  }

  const KINDS = ['expense', 'income', 'expense', 'expense', 'income', 'expense'] as const;
  const EXPENSE_CATS = ['groceries', 'dining', 'transport', 'entertainment', 'utilities', 'other'] as const;

  // Fixed-seed LCG (the standard Park–Miller constants) so every run is identical.
  let state = 0x5eed1e;
  const next = (): number => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };

  const rows: Tx[] = [];
  for (let mi = 0; mi < 36; mi++) {
    const year = 2023 + Math.floor(mi / 12);
    const monthNum = (mi % 12) + 1;
    const monthKey = `${year}-${pad2(monthNum)}`;
    const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
    for (let i = 0; i < 280; i++) {
      const account = ACCOUNTS[Math.floor(next() * ACCOUNTS.length)]!;
      const day = 1 + Math.floor(next() * daysInMonth);
      const kind = KINDS[Math.floor(next() * KINDS.length)]!;
      const baseCents = Math.floor(next() * 4_500_000) + 10_000; // $1 .. $45,000
      const income = kind === 'income';
      const cents = income || next() < 0.5 ? baseCents : -baseCents;
      const categoryId = income ? 'salary' : (EXPENSE_CATS[Math.floor(next() * EXPENSE_CATS.length)] ?? 'other');
      rows.push(createTransaction({
        id: `t-large-${monthKey}-${i}`,
        accountId: account.id,
        date: `${monthKey}-${pad2(day)}`,
        amount: Money.fromMinorUnits(BigInt(cents), 'USD'),
        kind,
        categoryId,
        memo: `Seed large ${monthKey} #${i}`,
      }));
    }
  }
  await store.transactions.saveMany(rows);
  return rows.length;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

// ---------------------------------------------------------------------------
// `?seed=reports` — the Stage 14 spending-report corpus (selected month 2026-08).
//
// Every row is chosen to exercise one report rule; the expected August 2026
// category mix (signed net spending, ordered) is:
//   Travel (archived) 275.00 · Groceries 274.00 · Dining 70.00 · Home 60.00 ·
//   Utilities 60.00 (tie → label order) · Uncategorized 42.10 ·
//   Electronics −49.99 (net refund)          → total 731.11
// Excluded from August: the opening balance, salary income, the pending
// groceries row, both transfer legs, 2026-07-31 dining and 2026-09-01 groceries.
// Monthly series (Sep 2025–Aug 2026): Mar 2026 10.01, Jul 2026 82.99,
// Aug 2026 731.11, every other month 0.00.
// ---------------------------------------------------------------------------
export async function seedReports(store: Store): Promise<number> {
  const { createAccount } = await import('../../domain/ledger/account');
  const { createTransaction } = await import('../../domain/ledger/transaction');
  const { createCategory } = await import('../../domain/categorization/category');
  const { Money } = await import('../../domain/money/money');
  type Tx = ReturnType<typeof createTransaction>;

  await store.backup.restore({
    formatVersion: 1,
    schemaVersion: store.schemaVersion,
    currency: 'USD',
    accounts: [],
    transactions: [],
    budgetAssignments: [],
  });

  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }));
  await store.accounts.create(createAccount({ id: 'acc-cc', name: 'Credit Card', type: 'credit' }));

  for (const [id, name, archived] of [
    ['groceries', 'Groceries', false],
    ['dining', 'Dining', false],
    ['home', 'Home', false],
    ['utilities', 'Utilities', false],
    ['travel', 'Travel', true],
    ['electronics', 'Electronics', false],
  ] as const) {
    await store.categories.create(createCategory({ id, name, archived }));
  }

  const usd = (s: string) => Money.fromDecimalString(s, 'USD');
  const expense = (id: string, date: string, amount: string, memo: string, extra: Partial<Parameters<typeof createTransaction>[0]> = {}): Tx =>
    createTransaction({ id, accountId: 'acc-checking', date, amount: usd(amount), kind: 'expense', memo: `Seed reports ${memo}`, ...extra });

  const rows: Tx[] = [
    expense('r-2026-03-groceries', '2026-03-10', '-10.01', 'march groceries', { categoryId: 'groceries' }),
    expense('r-2026-07-electronics', '2026-07-20', '-49.99', 'headphones', { categoryId: 'electronics' }),
    expense('r-2026-07-dining', '2026-07-31', '-33.00', 'july dinner', { categoryId: 'dining' }),
    createTransaction({ id: 'r-2026-08-open', accountId: 'acc-checking', date: '2026-08-01', amount: usd('5000.00'), kind: 'openingBalance', memo: 'Seed reports opening' }),
    createTransaction({ id: 'r-2026-08-salary', accountId: 'acc-checking', date: '2026-08-01', amount: usd('4000.00'), kind: 'income', memo: 'Seed reports salary' }),
    expense('r-2026-08-groceries', '2026-08-02', '-123.45', 'groceries', { categoryId: 'groceries' }),
    expense('r-2026-08-dining', '2026-08-03', '-80.00', 'dining', { categoryId: 'dining', accountId: 'acc-cc' }),
    expense('r-2026-08-split', '2026-08-04', '-200.00', 'warehouse split', {
      splits: [
        { categoryId: 'groceries', amount: usd('-150.00') },
        { categoryId: 'home', amount: usd('-60.00') },
        { categoryId: 'dining', amount: usd('10.00') },
      ],
    }),
    expense('r-2026-08-uncategorized', '2026-08-05', '-42.10', 'uncategorized'),
    expense('r-2026-08-utilities', '2026-08-06', '-60.00', 'utilities', { categoryId: 'utilities' }),
    expense('r-2026-08-travel', '2026-08-07', '-300.00', 'flight', { categoryId: 'travel' }),
    expense('r-2026-08-travel-refund', '2026-08-08', '25.00', 'flight refund', { categoryId: 'travel' }),
    expense('r-2026-08-pending', '2026-08-09', '-999.00', 'pending groceries', { categoryId: 'groceries', status: 'pending' }),
    createTransaction({ id: 'r-2026-08-tfr-out', accountId: 'acc-checking', date: '2026-08-10', amount: usd('-1000.00'), kind: 'transfer', transferId: 'tr-r-1', memo: 'Seed reports transfer' }),
    createTransaction({ id: 'r-2026-08-tfr-in', accountId: 'acc-savings', date: '2026-08-10', amount: usd('1000.00'), kind: 'transfer', transferId: 'tr-r-1', memo: 'Seed reports transfer' }),
    expense('r-2026-08-electronics-refund', '2026-08-12', '49.99', 'headphones return', { categoryId: 'electronics' }),
    expense('r-2026-08-groceries-last', '2026-08-31', '-0.55', 'month-end groceries', { categoryId: 'groceries' }),
    expense('r-2026-09-groceries', '2026-09-01', '-77.00', 'september groceries', { categoryId: 'groceries' }),
  ];
  await store.transactions.saveMany(rows);
  return rows.length;
}
