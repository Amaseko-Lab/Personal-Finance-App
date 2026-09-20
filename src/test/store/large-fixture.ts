import { createAccount, type Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import { createCategory } from '../../domain/categorization/category';
import {
  createTransaction,
  type Transaction,
  type TransactionSplit,
} from '../../domain/ledger/transaction';
import { createBudgetAssignment, type BudgetAssignment } from '../../domain/budget/assignment';
import { month as parseMonth } from '../../domain/budget/month';
import { calendarDate } from '../../domain/ledger/calendar-date';
import {
  createGoal,
  createGoalContribution,
  type Goal,
  type GoalContribution,
} from '../../domain/goals';
import { Money } from '../../domain/money/money';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import type { Month } from '../../domain/budget/month';

const USD = 'USD';

/** Minor-unit Money from an integer number of cents (kept local to this fixture). */
const cents = (units: number): Money => Money.fromMinorUnits(BigInt(units), USD);

/**
 * A deterministic, tiny PRNG (mulberry32). All corpus variation flows through
 * this one generator with a fixed seed, so two calls produce byte-identical
 * facts — the corpus is a reusable fixture, never a random sample.
 */
export function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) & 0xffffffff;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A deterministic pick from `arr` (length >= 1). */
function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

/** A weighted pick: `weights[i]` is the weight of `arr[i]`, weights length-matched. */
function pickWeighted<T>(arr: readonly T[], weights: readonly number[], rng: () => number): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < arr.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return arr[i]!;
  }
  return arr[arr.length - 1]!;
}

/** Days in a Gregorian month, leap-aware (used to generate only valid dates). */
function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}

export const INCOME_CATEGORY_IDS: readonly string[] = ['cat-salary', 'cat-side-hustle'];
export const EXPENSE_CATEGORY_IDS: readonly string[] = [
  'cat-groceries', 'cat-dining', 'cat-entertainment', 'cat-transport',
  'cat-utilities', 'cat-housing', 'cat-health', 'cat-shopping',
  'cat-travel', 'cat-subscriptions',
];

/**
 * The accounts the corpus spans. `acc-archived` is archived AND has its first
 * fact partway through the range (May 2024 of a 2023-01…2025-12 span), so the
 * history sample sees an account with no pre-history — the honest-zero case.
 */
const ACCOUNTS: readonly Account[] = [
  createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }),
  createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }),
  createAccount({ id: 'acc-cash', name: 'Cash', type: 'cash' }),
  createAccount({ id: 'acc-credit', name: 'Credit Card', type: 'credit' }),
  createAccount({ id: 'acc-invest', name: 'Brokerage', type: 'investment' }),
  createAccount({ id: 'acc-loan', name: 'Auto Loan', type: 'liability' }),
  createAccount({ id: 'acc-archived', name: 'Old Savings', type: 'savings', archived: true }),
];

const TRANSFER_ROUTES: readonly (readonly [string, string])[] = [
  ['acc-checking', 'acc-savings'],
  ['acc-checking', 'acc-cash'],
  ['acc-checking', 'acc-invest'],
  ['acc-checking', 'acc-credit'],
  ['acc-savings', 'acc-cash'],
];

/** Which account an ordinary expense row lands on (weights = realism mix). */
const EXPENSE_ACCOUNT_IDS: readonly string[] = ['acc-checking', 'acc-cash', 'acc-credit', 'acc-loan', 'acc-checking'];
const EXPENSE_ACCOUNT_WEIGHTS: readonly number[] = [4, 1, 2, 1, 3];

export interface LargeFixtureCounts {
  /** How many transaction rows were generated (the corpus size). */
  readonly transactions: number;
  /** How many transaction rows carry split children. */
  readonly splitParents: number;
  /** How many reconciled transfer pairs (transferIds) exist. */
  readonly transfers: number;
}

export interface LargeFixture {
  readonly seed: number;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly transactions: readonly Transaction[];
  readonly assignments: readonly BudgetAssignment[];
  readonly goals: readonly Goal[];
  readonly contributions: readonly GoalContribution[];
  /** The selected Overview month — the last month of the 36-month span. */
  readonly selectedMonth: Month;
  /** A calendar date no earlier than every fact — the "as of" guard date. */
  readonly asOfBoundary: CalendarDate;
  /** Drill-window dates spanning a full calendar year partway through the corpus. */
  readonly fromDate: CalendarDate;
  readonly toDate: CalendarDate;
  readonly counts: LargeFixtureCounts;
}

/**
 * Build the deterministic ~10,000-record corpus (Stage 10 measurement fixture).
 *
 * The span is 36 months, 2023-01…2025-12, sampled at calendar-month density. It
 * deliberately packs every shape the Overview/NetWorth paths must survive —
 * opening balances, income, expenses, refunds (positive-sign expenses), split
 * expenses, pending rows, same-date and cross-date transfers (including a
 * month-year-rollover pair straddling 2023-12-31→2024-01-02 and a month
 * rollover 2025-11-30→2025-12-01), a leap day (2024-02-29), both dense and
 * sparse months, and an archived account whose first fact lands partway
 * through the range. Everything is driven by {@link mulberry32} with a fixed
 * seed, so the corpus is identical across runs.
 */
export function largeFixture(seed = 20260920): LargeFixture {
  const rng = mulberry32(seed);
  const transactions: Transaction[] = [];
  const push = (input: Parameters<typeof createTransaction>[0]): void => {
    transactions.push(createTransaction(input));
  };

  // Unique id counter shared by every explicit and generated row.
  let n = 0;
  const nextId = (): string => `tx-${seed}-${n++}`;

  // --- Explicit boundary / opening / archive facts (deterministic anchors) ---
  // Opening balances give each live account a nonzero starting truth.
  push({ id: nextId(), accountId: 'acc-checking', date: '2023-01-01', amount: cents(200_000), kind: 'openingBalance' });
  push({ id: nextId(), accountId: 'acc-savings', date: '2023-01-01', amount: cents(500_000), kind: 'openingBalance' });
  push({ id: nextId(), accountId: 'acc-cash', date: '2023-01-02', amount: cents(50_000), kind: 'openingBalance' });
  push({ id: nextId(), accountId: 'acc-credit', date: '2023-01-02', amount: cents(-120_000), kind: 'openingBalance' });
  push({ id: nextId(), accountId: 'acc-loan', date: '2023-01-05', amount: cents(-1_500_000), kind: 'openingBalance' });
  push({ id: nextId(), accountId: 'acc-invest', date: '2023-03-10', amount: cents(1_000_000), kind: 'openingBalance' });
  // The archived account enters partway through the span: its first fact is
  // 2024-05-12, so history before that month shows a zero balance for it.
  push({ id: nextId(), accountId: 'acc-archived', date: '2024-05-12', amount: cents(100_000), kind: 'openingBalance' });

  // Month->year rollover cross-date transfer: out leg 2023-12-31, in leg 2024-01-02.
  push({ id: nextId(), accountId: 'acc-checking', date: '2023-12-31', amount: cents(-250_000), kind: 'transfer', transferId: 'tr-boundary-year' });
  push({ id: nextId(), accountId: 'acc-savings', date: '2024-01-02', amount: cents(250_000), kind: 'transfer', transferId: 'tr-boundary-year' });
  // Month rollover transfer: out leg 2025-11-30, in leg 2025-12-01.
  push({ id: nextId(), accountId: 'acc-checking', date: '2025-11-30', amount: cents(-30_000), kind: 'transfer', transferId: 'tr-boundary-month' });
  push({ id: nextId(), accountId: 'acc-cash', date: '2025-12-01', amount: cents(30_000), kind: 'transfer', transferId: 'tr-boundary-month' });

  // Leap day fact (2024 is a leap year) on the investment account.
  push({ id: nextId(), accountId: 'acc-invest', date: '2024-02-29', amount: cents(120_000), kind: 'income', categoryId: 'cat-side-hustle' });

  // A few more facts on the archived account, all within 2024.
  push({ id: nextId(), accountId: 'acc-archived', date: '2024-06-03', amount: cents(-8_000), kind: 'expense', categoryId: 'cat-shopping' });
  push({ id: nextId(), accountId: 'acc-archived', date: '2024-07-11', amount: cents(-2_500), kind: 'expense', categoryId: 'cat-dining' });
  push({ id: nextId(), accountId: 'acc-archived', date: '2024-08-20', amount: cents(-12_000), kind: 'expense', categoryId: 'cat-entertainment' });

  // --- Month-by-month ordinary volume (dense vs sparse months) ---
  let transferPairs = 2; // the two explicit boundary pairs above
  let splitParents = 0;

  for (let mi = 0; mi < 36; mi++) {
    const year = 2023 + Math.floor(mi / 12);
    const month = (mi % 12) + 1;
    const monthStr = `${year}-${String(month).padStart(2, '0')}`;
    const days = daysInMonth(year, month);
    // Dense months (mi % 6 < 4) carry the bulk of the load; the others fill a
    // little, so the fold sees both saturated and barely-populated months.
    const dense = mi % 6 < 4;
    const target = dense ? 350 : 110;

    // Same-date transfer pairs within the month.
    const count = 3 + Math.floor(rng() * 4); // 3..6 per month
    for (let t = 0; t < count; t++) {
      const [outId, inId] = pick(TRANSFER_ROUTES, rng);
      const amountCents = 3_000 + Math.floor(rng() * 270_000); // $30..$2700
      const day = 1 + Math.floor(rng() * days);
      const date = `${monthStr}-${String(day).padStart(2, '0')}`;
      const pairId = `tr-mm-${mi}-${t}`;
      push({ id: nextId(), accountId: outId, date, amount: cents(-amountCents), kind: 'transfer', transferId: pairId });
      push({ id: nextId(), accountId: inId, date, amount: cents(amountCents), kind: 'transfer', transferId: pairId });
      transferPairs += 1;
    }

    // Ordinary income / expense rows.
    for (let k = 0; k < target; k++) {
      const day = 1 + Math.floor(rng() * days);
      const date = `${monthStr}-${String(day).padStart(2, '0')}`;
      const status = rng() < 0.02 ? 'pending' : 'cleared';

      if (rng() < 0.07) {
        const amount = cents((500 + Math.floor(rng() * 4_500)) * 100); // $50..$5000
        push({ id: nextId(), accountId: 'acc-checking', date, amount, kind: 'income', categoryId: 'cat-side-hustle', status });
        continue;
      }

      // Refund = a positive-sign ordinary expense (money returning to a category).
      const refund = rng() < 0.03;
      const isSplit = !refund && rng() < 0.06;
      const magnitude = 200 + Math.floor(rng() * 80_000); // $2..$800

      if (isSplit) {
        // Parent amount moves the balance once; children only classify.
        const totalCents = -magnitude;
        const c1 = -(1 + Math.floor(rng() * (magnitude - 2)));
        const c2 = totalCents - c1;
        const cat1 = pick(EXPENSE_CATEGORY_IDS, rng);
        let cat2 = pick(EXPENSE_CATEGORY_IDS, rng);
        while (cat2 === cat1) cat2 = pick(EXPENSE_CATEGORY_IDS, rng);
        const splits: readonly TransactionSplit[] = [
          { categoryId: cat1, amount: cents(c1) },
          { categoryId: cat2, amount: cents(c2) },
        ];
        push({
          id: nextId(), accountId: pickWeighted(EXPENSE_ACCOUNT_IDS, EXPENSE_ACCOUNT_WEIGHTS, rng),
          date, amount: cents(totalCents), kind: 'expense', status, splits,
        });
        splitParents += 1;
      } else {
        push({
          id: nextId(), accountId: pickWeighted(EXPENSE_ACCOUNT_IDS, EXPENSE_ACCOUNT_WEIGHTS, rng),
          date, amount: cents(refund ? magnitude : -magnitude), kind: 'expense',
          categoryId: pick(EXPENSE_CATEGORY_IDS, rng), status,
        });
      }
    }
  }

  // --- Budget assignments: every expense category, last six months. ---
  const assignments: BudgetAssignment[] = [];
  const rollovers: readonly ('none' | 'surplus_only' | 'full')[] = ['none', 'surplus_only', 'full'];
  for (const categoryId of EXPENSE_CATEGORY_IDS) {
    for (let m = 7; m <= 12; m++) {
      const assigned = cents((100 + Math.floor(rng() * 700)) * 100);
      assignments.push(createBudgetAssignment({
        categoryId, month: `2025-${String(m).padStart(2, '0')}`,
        assigned, rollover: pick(rollovers, rng),
      }));
    }
  }

  // --- Goals and their contributions. ---
  const goals: Goal[] = [
    createGoal({ id: 'g-emergency', name: 'Emergency Fund', target: cents(1_000_000), targetMonth: '2026-06' }),
    createGoal({ id: 'g-vacation', name: 'Vacation', target: cents(500_000), targetMonth: '2026-08' }),
    createGoal({ id: 'g-car', name: 'New Car', target: cents(2_500_000), targetMonth: '2027-01' }),
    createGoal({ id: 'g-house', name: 'House Down Payment', target: cents(5_000_000), targetMonth: '2028-12' }),
    createGoal({ id: 'g-education', name: 'Education', target: cents(1_500_000), targetMonth: '2026-10' }),
  ];
  const contributions: GoalContribution[] = [];
  let cn = 0;
  for (const goal of goals) {
    const count = 2 + Math.floor(rng() * 5);
    for (let c = 0; c < count; c++) {
      const year = 2023 + Math.floor(rng() * 3);
      const month = 1 + Math.floor(rng() * 12);
      const day = 1 + Math.floor(rng() * daysInMonth(year, month));
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const amount = Math.floor(rng() * 2) === 0 ? -200_00 : (100_00 + Math.floor(rng() * 300_00));
      contributions.push(createGoalContribution({
        id: `gc-${seed}-${cn++}`, goalId: goal.id, date, amount: cents(amount),
      }));
    }
  }

  const categories: Category[] = [
    ...INCOME_CATEGORY_IDS.map((id) => createCategory({ id, name: id.replace('cat-', '') })),
    ...EXPENSE_CATEGORY_IDS.map((id) => createCategory({ id, name: id.replace('cat-', '') })),
  ];

  return {
    seed,
    accounts: ACCOUNTS,
    categories,
    transactions,
    assignments,
    goals,
    contributions,
    selectedMonth: parseMonth('2025-12'),
    asOfBoundary: calendarDate('2025-12-31'),
    fromDate: calendarDate('2025-01-01'),
    toDate: calendarDate('2025-12-31'),
    counts: {
      transactions: transactions.length,
      splitParents,
      transfers: transferPairs,
    },
  };
}