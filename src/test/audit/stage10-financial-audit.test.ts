// Stage 10 READ-ONLY audit adversarial test.
// Independently constructed, seeded-random fact sets that push `HistoricalBalances`
// against the authoritative `Ledger` and an independent hand reference fold.
// Added by the independent audit, NOT by the builder. Random generation mirrors
// `src/test/store/large-fixture.ts` (mulberry32 with a LOCAL seed), so this is a
// deterministic fuzz across many scenarios. It proves:
//   - asOf(caps).netWorth reconciles exactly with Ledger.netWorth() (at/after every fact);
//   - every per-account asOf balance reconciles with ledger.clearedBalance(id);
//   - asOf/asOfBefore/delta at and around the boundary day are inclusive/timezone-free;
//   - flow(from,to) is inclusive at BOTH ends and matches an independent signed fold;
//   - mixed-sign refunds, archived/credit/investment/liability, pending, opening
//     balances, same-date and cross-date transfers, split parents, accounts whose
//     first fact is mid-range, and equal-date/different-id facts all survive.
import { describe, it, expect } from 'vitest';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { Ledger } from '../../domain/ledger/ledger';
import { createAccount, type Account } from '../../domain/ledger/account';
import {
  createTransaction,
  type CreateTransactionInput,
  type Transaction,
} from '../../domain/ledger/transaction';
import { calendarDate, type CalendarDate } from '../../domain/ledger/calendar-date';
import { Money } from '../../domain/money/money';
import { mulberry32 } from '../store/large-fixture';

const USD = 'USD';
const cents = (units: number): Money => Money.fromMinorUnits(BigInt(units), USD);
const day = (d: string): CalendarDate => calendarDate(d);

// ---- Independent reference fold: does NOT use any HistoricalBalances code. ----
function referenceBalances(txs: Transaction[], asOf: CalendarDate): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const tx of txs) {
    if (tx.status !== 'cleared') continue;
    if (tx.date > asOf) continue;
    out.set(tx.accountId, (out.get(tx.accountId) ?? 0n) + tx.amount.minorUnits);
  }
  return out;
}
/** Ordinary income/expense signed sums over [from,to], independent hand fold. */
function referenceFlow(txs: Transaction[], from: CalendarDate, to: CalendarDate): { income: bigint; expense: bigint } {
  let income = 0n;
  let expense = 0n;
  for (const tx of txs) {
    if (tx.status !== 'cleared' || tx.date < from || tx.date > to) continue;
    if (tx.kind === 'income') income += tx.amount.minorUnits;
    else if (tx.kind === 'expense') expense += tx.amount.minorUnits;
  }
  return { income, expense };
}

const ACCOUNT_DEFS: ReadonlyArray<{ id: string; name: string; type: Account['type']; archived?: boolean }> = [
  { id: 'a-checking', name: 'Checking', type: 'checking' },
  { id: 'a-savings', name: 'Savings', type: 'savings' },
  { id: 'a-cash', name: 'Cash', type: 'cash' },
  { id: 'a-credit', name: 'Credit', type: 'credit' },
  { id: 'a-invest', name: 'Invest', type: 'investment' },
  { id: 'a-loan', name: 'Loan', type: 'liability' },
  { id: 'a-old', name: 'Old', type: 'savings', archived: true },
];

/** Random dates across 2025-06..2026-03 (bounded, for window probing). */
function randDate(rng: () => number, ids: string[]): string {
  return pick(['2025-06-15', '2025-08-01', '2025-08-02', '2025-12-31', '2026-01-01', '2026-01-31', '2026-02-28', '2026-03-01', '2026-03-15'], rng, ids);
}

function pick<T>(arr: readonly T[], rng: () => number, _ids: unknown[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

describe('AUDIT Stage10 — HistoricalBalances vs Ledger + hand reference fold (adversarial fuzz)', () => {
  it('reconciles asOf/netWorth, per-account balances, deltas and flow for many seeded fact sets', () => {
    for (let seed = 2000; seed < 2120; seed++) void runSeed(seed);
  });
});

function runSeed(seed: number): void {
  const rng = mulberry32(seed);
  const accounts = ACCOUNT_DEFS.map((d) => createAccount({ ...d }));
  const txs: Transaction[] = [];
  let n = 0;
  const tx = (input: Omit<CreateTransactionInput, 'id'> & { readonly id?: string }): Transaction => {
    const t = createTransaction({ ...input, id: input.id ?? `tx-${seed}-${n++}` });
    txs.push(t);
    return t;
  };

  // Opening balances (some accounts start mid-range: delay some accounts).
  // Give only the first four an early opening; liabilities/investment/archived
  // enter the range later (mid-range first-fact case).
  const openStart = ['2025-06-01', '2025-06-15', '2025-06-20', '2025-07-01', '2025-10-05', '2026-01-10', '2026-02-01'];
  for (const a of accounts) {
    if (Math.floor(rng() * 3) !== 0) continue; // some accounts have no opening at all
    tx({ accountId: a.id, date: pick(openStart, rng, []), amount: cents(Math.floor(rng() * 900000 - 200000)), kind: 'openingBalance' });
  }

  // Ordinary income/expense, some pending, some refunds (positive expense).
  for (let k = 0; k < 14; k++) {
    const account = pick(accounts, rng, []);
    const date = randDate(rng, []);
    const pending = rng() < 0.12;
    const status = pending ? 'pending' : 'cleared';
    const roll = rng();
    if (roll < 0.35) {
      tx({ accountId: account.id, date, amount: cents(Math.floor(rng() * 600000 + 50000)), kind: 'income', categoryId: 'salary', status });
    } else if (roll < 0.8) {
      const magnitude = Math.floor(rng() * 500000 + 10000);
      const amount = rng() < 0.7 ? -magnitude : magnitude; // negative spend OR refund
      // Split parents every so often.
      if (rng() < 0.3) {
        const c1 = -Math.floor(rng() * (magnitude - 1) + 1);
        tx({
          accountId: account.id, date, amount: cents(-magnitude),
          kind: 'expense', splits: [{ categoryId: 'food', amount: cents(c1) }, { categoryId: 'other', amount: cents(-magnitude - c1) }], status,
        });
      } else {
        tx({ accountId: account.id, date, amount: cents(amount), kind: 'expense', categoryId: 'food', status });
      }
    } else {
      // Transfer pair; some same-date, some cross-date.
      const other = pick(accounts.filter((x) => x.id !== account.id), rng, []);
      const date2 = randDate(rng, []);
      const pairId = `tr-${seed}-${k}`;
      const signed = Math.floor(rng() * 300000 + 10000);
      tx({ accountId: account.id, date, amount: cents(-signed), kind: 'transfer', transferId: pairId, status: 'cleared' });
      tx({ accountId: other.id, date: rng() < 0.5 ? date : date2, amount: cents(signed), kind: 'transfer', transferId: pairId, status: 'cleared' });
    }
  }

  // Equal-date, different-id facts on the same account (ordering anchor).
  tx({ accountId: 'a-checking', date: '2026-03-01', amount: cents(11111), kind: 'income', categoryId: 'salary' });
  tx({ accountId: 'a-checking', date: '2026-03-01', amount: cents(-22222), kind: 'expense', categoryId: 'food' });

  const ledger = Ledger.from(accounts, txs);
  const historical = HistoricalBalances.from(accounts, txs);
  const caps = day('2026-12-31'); // after every fact

  // 1) Capac: exact reconciliation with the authoritative Ledger.
  const snap = historical.asOf(caps);
  expect(snap.netWorth.minorUnits).toBe(ledger.netWorth().minorUnits);
  for (const a of accounts) {
    expect(snap.balances.get(a.id)!.minorUnits).toBe(ledger.clearedBalance(a.id).minorUnits);
  }

  // 2) Many as-of points (on/off fact days), vs the independent hand fold.
  const probeDates = ['2025-06-01', '2025-06-14', '2025-06-15', '2025-08-01', '2025-08-02', '2025-12-31', '2026-01-01', '2026-02-28', '2026-03-01', '2026-03-15', '2026-12-31'];
  for (const d of probeDates) {
    const asOf = day(d);
    const ref = referenceBalances(txs, asOf);
    let refNW = 0n;
    for (const a of accounts) refNW += ref.get(a.id) ?? 0n;
    const s = historical.asOf(asOf);
    expect(s.netWorth.minorUnits).toBe(refNW);
    for (const a of accounts) {
      expect(s.balances.get(a.id)!.minorUnits).toBe(ref.get(a.id) ?? 0n);
    }
    // asOfBefore must be the strictly-before state (open exclusion of `asOf` day).
    const beforeRef = referenceBalances(txs, previousDay(asOf));
    const before = historical.asOfBefore(asOf);
    for (const a of accounts) {
      expect(before.get(a.id)!.minorUnits).toBe(beforeRef.get(a.id) ?? 0n);
    }
  }

  // 3) flow() inclusive at BOTH ends, vs the independent signed fold.
  const windows: ReadonlyArray<[string, string]> = [
    ['2025-06-01', '2026-12-31'],
    ['2026-03-01', '2026-03-01'], // single day with the equal-date anchor facts
    ['2025-08-01', '2025-08-02'], // a transfer day range
    ['2026-01-31', '2026-02-28'],
  ];
  for (const [from, to] of windows) {
    const ref = referenceFlow(txs, day(from), day(to));
    const f = historical.flow(day(from), day(to));
    expect(f.income.minorUnits).toBe(ref.income);
    expect(f.expense.minorUnits).toBe(ref.expense);
  }

  // 4) delta() is exactly closing - opening for each account on a boundary month.
  const from = day('2026-03-01');
  const to = day('2026-03-31');
  const opening = referenceBalances(txs, previousDay(from));
  const closing = referenceBalances(txs, to);
  const delta = historical.delta(from, to);
  for (const a of accounts) {
    expect(delta.get(a.id)!.minorUnits).toBe((closing.get(a.id) ?? 0n) - (opening.get(a.id) ?? 0n));
  }
}

function previousDay(d: CalendarDate): CalendarDate {
  return calendarDate(shift(d));
}
function shift(d: string): string {
  const parts = d.split('-').map((x) => Number(x));
  const year = parts[0]!;
  const monthIndex = parts[1]!;
  const dayOfMonth = parts[2]!;
  const date = new Date(Date.UTC(year, monthIndex - 1, dayOfMonth - 1));
  const yy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const ddd = String(date.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${ddd}`;
}