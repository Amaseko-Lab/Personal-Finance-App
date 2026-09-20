// STAGE 10 REPAIR RE-VERIFICATION — independent adversarial tests (READ-ONLY audit).
// These tests are PRESERVED artifacts of the re-verification audit; they add
// evidence but never modify or weaken an existing shipped test.
import { describe, it, expect } from 'vitest';
import { Money } from '../../domain/money/money';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Ledger } from '../../domain/ledger/ledger';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { toneOf, type MoneyTimeSeries, type MoneyTimeSeriesPoint } from '../../viz/models';
import { netWorthTable } from '../../viz/selectors';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

// R1 adversarial: prove netWorthTable NEVER derives the change column.
// The supplied change is deliberately made to DISAGREE with a naive
// value.minus(previous) re-derivation, so if the viz layer recomputed it the
// rendered cell would differ. Object identity makes the proof airtight.
describe('audit R1 — netWorthTable maps change, never computes it', () => {
  const mk = (id: string, date: string, value: string, change: string): MoneyTimeSeriesPoint => {
    const m = usd(value);
    return {
      id,
      date: calendarDate(date),
      label: id,
      value: m,
      change: usd(change),
      sourcePeriod: { from: calendarDate(date), to: calendarDate(date) },
      tone: toneOf(m),
    };
  };

  it('renders the supplied change even where a minus-derivation would disagree', () => {
    // 1000 → 950.50: a naive derivation reads -49.50 on row 2, but the
    // authoritative application supplies +20.00 (an external baseline). The
    // table must render the application-supplied +20.00, not the -49.50 guess.
    const s: MoneyTimeSeries = {
      id: 'nw', label: 'Net worth', unit: 'money', currency: 'USD',
      points: [mk('a', '2026-01-01', '1000.00', '+20.00'), mk('b', '2026-02-01', '950.50', '-49.50')],
    };
    const table = netWorthTable(s);
    // Object identity — the exact supplied Money, never reconstructed.
    expect(table.rows[0]!.cells[2]!.money).toBe(s.points[0]!.change);
    expect(table.rows[1]!.cells[2]!.money).toBe(s.points[1]!.change);
    // …and the rendered value is the supplied one, not value.minus(previous).
    expect(table.rows[0]!.cells[2]!.money!.minorUnits).toBe(2000n);
    expect(table.rows[0]!.cells[2]!.text).toBe('+$20.00');
    expect(table.rows[1]!.cells[2]!.money!.minorUnits).toBe(-4950n);
    // No cell may render without exact money (the old em-dash first row is gone).
    for (const row of table.rows) {
      expect(row.cells[2]!.money).toBeDefined();
      expect(row.cells[2]!.money).not.toBeUndefined();
    }
  });
});

// R3 adversarial: the single-fold (fromValidated) path is byte-identical to the
// validating path across EVERY public query, not just one as-of date.
describe('audit R3 — fromValidated is byte-identical to from', () => {
  const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
  const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });
  const credit = createAccount({ id: 'acc-credit', name: 'Credit Card', type: 'credit' });

  const txs = [
    createTransaction({ id: 'ob-c', accountId: 'acc-checking', date: '2026-01-15', amount: usd('1000'), kind: 'openingBalance' }),
    createTransaction({ id: 'inc', accountId: 'acc-checking', date: '2026-02-15', amount: usd('500'), kind: 'income', categoryId: 'c' }),
    createTransaction({ id: 'exp', accountId: 'acc-checking', date: '2026-02-20', amount: usd('-100'), kind: 'expense', categoryId: 'c' }),
    createTransaction({ id: 'ob-s', accountId: 'acc-savings', date: '2026-03-10', amount: usd('300'), kind: 'openingBalance' }),
    createTransaction({ id: 'ob-x', accountId: 'acc-credit', date: '2026-04-05', amount: usd('-200'), kind: 'openingBalance' }),
    createTransaction({ id: 'pend', accountId: 'acc-checking', date: '2026-04-06', amount: usd('9999'), kind: 'income', categoryId: 'c', status: 'pending' }),
    createTransaction({ id: 'tr-out', accountId: 'acc-checking', date: '2026-05-01', amount: usd('-150'), kind: 'transfer', transferId: 't1' }),
    createTransaction({ id: 'tr-in', accountId: 'acc-savings', date: '2026-06-01', amount: usd('150'), kind: 'transfer', transferId: 't1' }),
  ] as ReturnType<typeof createTransaction>[];

  it('fromValidated matches from on asOf, asOfBefore, netWorthBefore, flow and delta at many dates', () => {
    const accounts = [checking, savings, credit];
    const ledger = Ledger.from(accounts, txs);
    const viaFrom = HistoricalBalances.from(accounts, txs);
    const viaValidated = HistoricalBalances.fromValidated(ledger, accounts, txs);

    const probeDates = [
      '2026-01-01', '2026-01-15', '2026-01-31', '2026-02-20', '2026-03-10',
      '2026-04-05', '2026-05-01', '2026-06-30', '2026-12-31',
    ];
    for (const d of probeDates) {
      const day = calendarDate(d);
      const a = viaFrom.asOf(day);
      const b = viaValidated.asOf(day);
      expect(b.netWorth.minorUnits).toBe(a.netWorth.minorUnits);
      expect(Object.fromEntries(b.balances)).toEqual(Object.fromEntries(a.balances));
      expect(Object.fromEntries(viaValidated.asOfBefore(day))).toEqual(Object.fromEntries(viaFrom.asOfBefore(day)));
      expect(viaValidated.netWorthBefore(day).minorUnits).toBe(viaFrom.netWorthBefore(day).minorUnits);
    }
    for (const d of probeDates.slice(0, -1)) {
      const from = calendarDate(d);
      const to = calendarDate('2026-12-31');
      expect(viaValidated.flow(from, to).income.minorUnits).toBe(viaFrom.flow(from, to).income.minorUnits);
      expect(viaValidated.flow(from, to).expense.minorUnits).toBe(viaFrom.flow(from, to).expense.minorUnits);
      expect(Object.fromEntries(viaValidated.delta(from, to))).toEqual(Object.fromEntries(viaFrom.delta(from, to)));
    }
    expect(viaValidated.clearedDates()).toEqual(viaFrom.clearedDates());
    expect(viaValidated.earliestDate()).toBe(viaFrom.earliestDate());
  });

  it('netWorthBefore is strictly-before: a transaction dated exactly `from` is excluded', () => {
    const accounts = [checking, savings];
    const t = [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-02-01', amount: usd('100'), kind: 'openingBalance' }),
    ] as ReturnType<typeof createTransaction>[];
    const h = HistoricalBalances.from(accounts, t);
    // A fact ON `from` (2026-02-01) must NOT appear in netWorthBefore(from)…
    expect(h.netWorthBefore(calendarDate('2026-02-01')).minorUnits).toBe(0n);
    // …but DOES appear as of the inclusive end of that same day.
    expect(h.asOf(calendarDate('2026-02-01')).netWorth.minorUnits).toBe(10000n);
    // The day before, neither.
    expect(h.netWorthBefore(calendarDate('2026-01-31')).minorUnits).toBe(0n);
  });
});