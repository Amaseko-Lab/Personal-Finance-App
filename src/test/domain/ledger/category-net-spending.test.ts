import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { HistoricalBalances } from '../../../domain/ledger/historical';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction, type Transaction } from '../../../domain/ledger/transaction';
import { calendarDate } from '../../../domain/ledger/calendar-date';
import { monthEndDate, monthStartDate, month } from '../../../domain/budget/month';
import { Money } from '../../../domain/money/money';
import { INT64_MAX } from '../../../persistence';

/**
 * Stage 14 — signed per-month category/uncategorized net spending.
 *
 * Net spending is the negation of the signed cleared-expense sum: a charge is
 * positive, a net refund is negative. These accessors must reuse the Ledger's
 * single classification fold, reconcile exactly to the month's ordinary flow,
 * and leave every pre-existing magnitude output byte-identical.
 */

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });

let seq = 0;
function expense(date: string, amount: string, categoryId?: string, extra: Partial<Parameters<typeof createTransaction>[0]> = {}): Transaction {
  seq += 1;
  return createTransaction({
    id: `t-${seq}`,
    accountId: 'acc-checking',
    date,
    amount: usd(amount),
    kind: 'expense',
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...extra,
  });
}

function netMap(ledger: Ledger, m: string): Record<string, bigint> {
  return Object.fromEntries([...ledger.categoryNetSpendingForMonth(m)].map(([id, v]) => [id, v.minorUnits]));
}

/** The month's ordinary-flow net spending from the independent historical fold. */
function flowNet(transactions: readonly Transaction[], m: string): bigint {
  const historical = HistoricalBalances.from([checking, savings], transactions);
  const mm = month(m);
  return -historical.flow(monthStartDate(mm), monthEndDate(mm)).expense.minorUnits;
}

function reconcile(ledger: Ledger, transactions: readonly Transaction[], m: string): void {
  let sum = ledger.uncategorizedNetSpendingForMonth(m).minorUnits;
  for (const value of ledger.categoryNetSpendingForMonth(m).values()) sum += value.minorUnits;
  expect(sum).toBe(flowNet(transactions, m));
}

describe('Ledger — signed category net spending per month', () => {
  it('reports charges as positive net spending per category', () => {
    const txs = [expense('2026-08-02', '-123.45', 'groceries'), expense('2026-08-03', '-80.00', 'dining')];
    const ledger = Ledger.from([checking], txs);
    expect(netMap(ledger, '2026-08')).toEqual({ groceries: 12345n, dining: 8000n });
    expect(ledger.uncategorizedNetSpendingForMonth('2026-08').minorUnits).toBe(0n);
    reconcile(ledger, txs, '2026-08');
  });

  it('attributes split children to their own categories, including an opposite-sign child, with no parent double count', () => {
    const txs = [
      expense('2026-08-04', '-200.00', undefined, {
        splits: [
          { categoryId: 'groceries', amount: usd('-150.00') },
          { categoryId: 'home', amount: usd('-60.00') },
          { categoryId: 'dining', amount: usd('10.00') },
        ],
      }),
      expense('2026-08-05', '-80.00', 'dining'),
    ];
    const ledger = Ledger.from([checking], txs);
    expect(netMap(ledger, '2026-08')).toEqual({ groceries: 15000n, home: 6000n, dining: 7000n });
    reconcile(ledger, txs, '2026-08');
  });

  it('keeps a net-refund category negative (signed), unlike the magnitude-only budget view', () => {
    const txs = [
      expense('2026-08-01', '-10.00', 'fun'),
      expense('2026-08-02', '15.00', 'fun'),
      expense('2026-08-03', '-20.00', 'food'),
    ];
    const ledger = Ledger.from([checking], txs);
    expect(netMap(ledger, '2026-08')).toEqual({ fun: -500n, food: 2000n });
    // The pre-existing magnitude accessor is unchanged: |−5| = 5.
    expect(ledger.categorySpendingByMonth('fun', '2026-08').minorUnits).toBe(500n);
    reconcile(ledger, txs, '2026-08');
  });

  it('keeps a category whose charges and refunds net to exactly zero as an explicit zero entry', () => {
    const txs = [expense('2026-08-01', '-49.99', 'electronics'), expense('2026-08-20', '49.99', 'electronics')];
    const ledger = Ledger.from([checking], txs);
    expect(netMap(ledger, '2026-08')).toEqual({ electronics: 0n });
    reconcile(ledger, txs, '2026-08');
  });

  it('collects un-split expenses with no category into one uncategorized bucket', () => {
    const txs = [
      expense('2026-08-05', '-42.10'),
      expense('2026-08-06', '-7.90'),
      expense('2026-08-07', '2.00'),
      expense('2026-08-08', '-5.00', 'groceries'),
    ];
    const ledger = Ledger.from([checking], txs);
    expect(ledger.uncategorizedNetSpendingForMonth('2026-08').minorUnits).toBe(4800n);
    expect(netMap(ledger, '2026-08')).toEqual({ groceries: 500n });
    reconcile(ledger, txs, '2026-08');
  });

  it('excludes pending, income, transfers and opening balances', () => {
    const txs = [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-08-01', amount: usd('5000.00'), kind: 'openingBalance' }),
      createTransaction({ id: 'inc', accountId: 'acc-checking', date: '2026-08-01', amount: usd('4000.00'), kind: 'income', categoryId: 'groceries' }),
      createTransaction({ id: 'out', accountId: 'acc-checking', date: '2026-08-10', amount: usd('-1000.00'), kind: 'transfer', transferId: 'tr' }),
      createTransaction({ id: 'in', accountId: 'acc-savings', date: '2026-08-10', amount: usd('1000.00'), kind: 'transfer', transferId: 'tr' }),
      expense('2026-08-09', '-999.00', 'groceries', { status: 'pending' }),
      expense('2026-08-11', '-999.00', undefined, { status: 'pending' }),
      expense('2026-08-12', '-1.00', 'groceries'),
    ];
    const ledger = Ledger.from([checking, savings], txs);
    expect(netMap(ledger, '2026-08')).toEqual({ groceries: 100n });
    expect(ledger.uncategorizedNetSpendingForMonth('2026-08').minorUnits).toBe(0n);
    reconcile(ledger, txs, '2026-08');
  });

  it('respects adjacent calendar-month, year and leap-day boundaries', () => {
    const txs = [
      expense('2026-07-31', '-33.00', 'dining'),
      expense('2026-08-01', '-1.00', 'dining'),
      expense('2026-08-31', '-0.55', 'groceries'),
      expense('2026-09-01', '-77.00', 'groceries'),
      expense('2026-12-31', '-4.00'),
      expense('2027-01-01', '-6.00'),
      expense('2028-02-29', '-2.29', 'leap'),
      expense('2028-03-01', '-3.01', 'leap'),
    ];
    const ledger = Ledger.from([checking], txs);
    expect(netMap(ledger, '2026-07')).toEqual({ dining: 3300n });
    expect(netMap(ledger, '2026-08')).toEqual({ dining: 100n, groceries: 55n });
    expect(netMap(ledger, '2026-09')).toEqual({ groceries: 7700n });
    expect(ledger.uncategorizedNetSpendingForMonth('2026-12').minorUnits).toBe(400n);
    expect(ledger.uncategorizedNetSpendingForMonth('2027-01').minorUnits).toBe(600n);
    expect(netMap(ledger, '2028-02')).toEqual({ leap: 229n });
    expect(netMap(ledger, '2028-03')).toEqual({ leap: 301n });
    for (const m of ['2026-07', '2026-08', '2026-09', '2026-12', '2027-01', '2028-02', '2028-03']) reconcile(ledger, txs, m);
  });

  it('returns an empty map and zero for a month with no cleared expense', () => {
    const ledger = Ledger.from([checking], [expense('2026-08-01', '-1.00', 'a')]);
    expect(ledger.categoryNetSpendingForMonth('2026-05').size).toBe(0);
    expect(ledger.uncategorizedNetSpendingForMonth('2026-05').isZero()).toBe(true);
  });

  it('stays exact at signed-64-bit scale (no float anywhere)', () => {
    const big = Money.fromMinorUnits(INT64_MAX - 1n, 'USD');
    const txs = [
      createTransaction({ id: 'big', accountId: 'acc-checking', date: '2026-08-01', amount: big.negated(), kind: 'expense', categoryId: 'big' }),
      createTransaction({ id: 'cent', accountId: 'acc-checking', date: '2026-08-02', amount: usd('-0.01'), kind: 'expense', categoryId: 'big' }),
    ];
    const ledger = Ledger.from([checking], txs);
    expect(ledger.categoryNetSpendingForMonth('2026-08').get('big')!.minorUnits).toBe(INT64_MAX);
    reconcile(ledger, txs, '2026-08');
  });

  it('agrees with the magnitude accessors for every category-month (existing outputs unchanged)', () => {
    const txs = [
      expense('2026-08-01', '-10.00', 'fun'),
      expense('2026-08-02', '3.00', 'fun'),
      expense('2026-08-03', '-15.00', undefined, { splits: [{ categoryId: 'fun', amount: usd('10.00') }, { categoryId: 'food', amount: usd('-25.00') }] }),
      expense('2026-09-03', '-1.00', 'food'),
    ];
    const ledger = Ledger.from([checking], txs);
    for (const m of ['2026-08', '2026-09']) {
      const net = ledger.categoryNetSpendingForMonth(m);
      expect([...net.keys()].sort()).toEqual([...ledger.categoryIdsSpendingInMonth(m)].sort());
      for (const [categoryId, value] of net) {
        const magnitude = value.minorUnits < 0n ? -value.minorUnits : value.minorUnits;
        expect(magnitude).toBe(ledger.categorySpendingByMonth(categoryId, m).minorUnits);
      }
    }
    expect(calendarDate('2026-08-01')).toBe('2026-08-01');
  });
});
