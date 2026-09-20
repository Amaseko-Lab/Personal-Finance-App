import { describe, it, expect } from 'vitest';
import { HistoricalBalances } from '../../../domain/ledger/historical';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { calendarDate, type CalendarDate } from '../../../domain/ledger/calendar-date';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const usd = (s: string): Money => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });
const credit = createAccount({ id: 'acc-credit', name: 'Credit Card', type: 'credit' });
const cash = createAccount({ id: 'acc-cash', name: 'Cash', type: 'cash' });

const day = (d: string): CalendarDate => calendarDate(d);

/** Build a set of accounts/transactions plus the authoritative Ledger to reconcile against. */
function build(accounts: ReturnType<typeof createAccount>[], transactions: ReturnType<typeof createTransaction>[]) {
  const ledger = Ledger.from(accounts, transactions);
  const historical = HistoricalBalances.from(accounts, transactions);
  return { ledger, historical };
}

/** The inclusive snapshot taken after every fact (its date must be >= all fact dates). */
function reconcileAsOf(historical: HistoricalBalances, ledger: Ledger, caps: CalendarDate) {
  const snapshot = historical.asOf(caps);
  expect(snapshot.netWorth.minorUnits).toBe(ledger.netWorth().minorUnits);
  // Every account the ledger knows about must reconcile against its cleared balance.
  for (const [accountId, balance] of snapshot.balances) {
    expect(balance.minorUnits).toBe(ledger.clearedBalance(accountId).minorUnits);
  }
  return snapshot;
}

describe('HistoricalBalances — net worth across account universes', () => {
  it('assets-only produces a positive net worth', () => {
    const { ledger, historical } = build([checking, savings], [
      createTransaction({ id: 'ob-c', accountId: 'acc-checking', date: '2026-01-01', amount: usd('5000'), kind: 'openingBalance' }),
      createTransaction({ id: 'inc', accountId: 'acc-checking', date: '2026-01-10', amount: usd('2000'), kind: 'income', categoryId: 'c' }),
      createTransaction({ id: 'ob-s', accountId: 'acc-savings', date: '2026-01-02', amount: usd('3000'), kind: 'openingBalance' }),
    ]);
    const snap = reconcileAsOf(historical, ledger, day('2026-12-31'));
    expect(snap.netWorth.minorUnits).toBe(1000000n); // 5000 + 3000 + 2000
  });

  it('liabilities-only produces a negative net worth', () => {
    const { ledger, historical } = build([credit, cash], [
      createTransaction({ id: 'ob-x', accountId: 'acc-credit', date: '2026-01-01', amount: usd('-1500'), kind: 'openingBalance' }),
      createTransaction({ id: 'ob-y', accountId: 'acc-cash', date: '2026-01-01', amount: usd('-80'), kind: 'openingBalance' }),
    ]);
    const snap = reconcileAsOf(historical, ledger, day('2026-12-31'));
    expect(snap.netWorth.minorUnits).toBe(-158000n);
  });

  it('mixed assets and liabilities sums to the signed net worth', () => {
    const { ledger, historical } = build([checking, credit], [
      createTransaction({ id: 'ob-c', accountId: 'acc-checking', date: '2026-01-01', amount: usd('4000'), kind: 'openingBalance' }),
      createTransaction({ id: 'ob-x', accountId: 'acc-credit', date: '2026-01-01', amount: usd('-1200'), kind: 'openingBalance' }),
    ]);
    const snap = reconcileAsOf(historical, ledger, day('2026-12-31'));
    expect(snap.netWorth.minorUnits).toBe(280000n);
  });

  it('zero net worth when no account carries a fact', () => {
    const { ledger, historical } = build([checking, savings], []);
    const snap = reconcileAsOf(historical, ledger, day('2026-12-31'));
    expect(snap.netWorth.minorUnits).toBe(0n);
  });

  it('an archived account stays in the net-worth universe at its signed value', () => {
    const archived = createAccount({ id: 'acc-old', name: 'Old Cash', type: 'cash', archived: true });
    const ledger = Ledger.from([archived], [
      createTransaction({ id: 'ob-a', accountId: 'acc-old', date: '2026-01-01', amount: usd('999'), kind: 'openingBalance' }),
    ]);
    const historical = HistoricalBalances.from([archived], [
      createTransaction({ id: 'ob-a', accountId: 'acc-old', date: '2026-01-01', amount: usd('999'), kind: 'openingBalance' }),
    ]);
    expect(reconcileAsOf(historical, ledger, day('2026-12-31')).netWorth.minorUnits).toBe(99900n);
  });

  it('an account created mid-history reads as zero before its first fact and counts after', () => {
    const { ledger, historical } = build([checking, cash], [
      createTransaction({ id: 'ob-c', accountId: 'acc-checking', date: '2026-01-01', amount: usd('100'), kind: 'openingBalance' }),
      createTransaction({ id: 'ob-k', accountId: 'acc-cash', date: '2026-06-15', amount: usd('50'), kind: 'openingBalance' }),
      createTransaction({ id: 'k-inc', accountId: 'acc-cash', date: '2026-06-16', amount: usd('20'), kind: 'income', categoryId: 'c' }),
    ]);
    // Before the cash account existed it has no fact: zero and not part of net worth.
    expect(historical.asOf(day('2026-06-14')).balances.get('acc-cash')?.minorUnits).toBe(0n);
    expect(historical.asOf(day('2026-06-14')).netWorth.minorUnits).toBe(10000n);
    // As of its first fact the account joins the net-worth universe.
    expect(historical.asOf(day('2026-06-15')).balances.get('acc-cash')?.minorUnits).toBe(5000n);
    expect(historical.asOf(day('2026-06-15')).netWorth.minorUnits).toBe(15000n);
    reconcileAsOf(historical, ledger, day('2026-12-31'));
  });

  it('credit and investment balances are included at their signed values', () => {
    const investment = createAccount({ id: 'acc-inv', name: 'Investments', type: 'investment' });
    const ledger = Ledger.from([credit, investment], [
      createTransaction({ id: 'ob-x', accountId: 'acc-credit', date: '2026-01-01', amount: usd('-400'), kind: 'openingBalance' }),
      createTransaction({ id: 'ob-i', accountId: 'acc-inv', date: '2026-01-01', amount: usd('7000'), kind: 'openingBalance' }),
    ]);
    const historical = HistoricalBalances.from([credit, investment], [
      createTransaction({ id: 'ob-x', accountId: 'acc-credit', date: '2026-01-01', amount: usd('-400'), kind: 'openingBalance' }),
      createTransaction({ id: 'ob-i', accountId: 'acc-inv', date: '2026-01-01', amount: usd('7000'), kind: 'openingBalance' }),
    ]);
    expect(reconcileAsOf(historical, ledger, day('2026-12-31')).netWorth.minorUnits).toBe(660000n);
  });
});

describe('HistoricalBalances — pending vs cleared and opening balances', () => {
  it('pending transactions move current balance but never cleared/net worth/as-of', () => {
    const { ledger, historical } = build([checking], [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-01-01', amount: usd('100'), kind: 'openingBalance' }),
      createTransaction({ id: 'pending', accountId: 'acc-checking', date: '2026-01-20', amount: usd('500'), kind: 'income', categoryId: 'c', status: 'pending' }),
    ]);
    // Current balance includes the pending leg; cleared/net worth/as-of must not.
    expect(ledger.accountBalance('acc-checking').minorUnits).toBe(60000n);
    expect(ledger.clearedBalance('acc-checking').minorUnits).toBe(10000n);
    expect(historical.asOf(day('2026-12-31')).netWorth.minorUnits).toBe(10000n);
    // The pending income is not ordinary income either.
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
    reconcileAsOf(historical, ledger, day('2026-12-31'));
  });

  it('opening balances count toward balances and net worth but never as flow', () => {
    const { ledger, historical } = build([checking], [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-01-01', amount: usd('900'), kind: 'openingBalance' }),
    ]);
    const flow = historical.flow(day('2026-01-01'), day('2026-12-31'));
    expect(flow.income.minorUnits).toBe(0n);
    expect(flow.expense.minorUnits).toBe(0n);
    expect(ledger.ordinaryIncome().minorUnits).toBe(0n);
    expect(ledger.ordinarySpending().minorUnits).toBe(0n);
    expect(historical.asOf(day('2026-12-31')).netWorth.minorUnits).toBe(90000n);
  });
});

describe('HistoricalBalances — transfers', () => {
  it('same-date transfer legs both land on that date and net worth is transfer-neutral', () => {
    const { ledger, historical } = build([checking, savings], [
      createTransaction({ id: 'ob-c', accountId: 'acc-checking', date: '2026-01-01', amount: usd('1000'), kind: 'openingBalance' }),
      createTransaction({ id: 'tr-out', accountId: 'acc-checking', date: '2026-02-01', amount: usd('-300'), kind: 'transfer', transferId: 'tr-1' }),
      createTransaction({ id: 'tr-in', accountId: 'acc-savings', date: '2026-02-01', amount: usd('300'), kind: 'transfer', transferId: 'tr-1' }),
    ]);
    // Before the transfer neither leg has landed.
    expect(historical.asOf(day('2026-01-31')).netWorth.minorUnits).toBe(100000n);
    // On the transfer date both legs are respected.
    expect(historical.asOf(day('2026-02-01')).balances.get('acc-checking')?.minorUnits).toBe(70000n);
    expect(historical.asOf(day('2026-02-01')).balances.get('acc-savings')?.minorUnits).toBe(30000n);
    // Full-range net worth is unchanged by the internal transfer.
    expect(historical.asOf(day('2026-12-31')).netWorth.minorUnits).toBe(100000n);
    reconcileAsOf(historical, ledger, day('2026-12-31'));
  });

  it('cross-date transfer legs are each respected at their own recorded date', () => {
    const { ledger, historical } = build([checking, savings], [
      createTransaction({ id: 'ob-c', accountId: 'acc-checking', date: '2026-01-01', amount: usd('1000'), kind: 'openingBalance' }),
      createTransaction({ id: 'tr-out', accountId: 'acc-checking', date: '2026-02-01', amount: usd('-300'), kind: 'transfer', transferId: 'tr-2' }),
      createTransaction({ id: 'tr-in', accountId: 'acc-savings', date: '2026-03-01', amount: usd('300'), kind: 'transfer', transferId: 'tr-2' }),
    ]);
    // The outgoing leg lands alone on 2026-02-01: checking drops, savings unaffected.
    expect(historical.asOf(day('2026-02-28')).balances.get('acc-checking')?.minorUnits).toBe(70000n);
    expect(historical.asOf(day('2026-02-28')).balances.get('acc-savings')?.minorUnits).toBe(0n);
    // The incoming leg lands on 2026-03-01, after the outbound leg.
    expect(historical.asOf(day('2026-02-28')).netWorth.minorUnits).toBe(70000n);
    expect(historical.asOf(day('2026-03-01')).balances.get('acc-savings')?.minorUnits).toBe(30000n);
    // A mid-float snapshot (between the legs) shows the money momentarily absent.
    expect(historical.asOf(day('2026-02-15')).netWorth.minorUnits).toBe(70000n);
    // Full-range net worth stays transfer-neutral.
    expect(historical.asOf(day('2026-12-31')).netWorth.minorUnits).toBe(100000n);
    reconcileAsOf(historical, ledger, day('2026-12-31'));
  });
});

describe('HistoricalBalances — splits and refunds', () => {
  it('a split parent moves the account balance exactly once', () => {
    const { ledger, historical } = build([checking], [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-01-01', amount: usd('300'), kind: 'openingBalance' }),
      createTransaction({
        id: 'split', accountId: 'acc-checking', date: '2026-01-10', amount: usd('-80'), kind: 'expense',
        splits: [{ categoryId: 'a', amount: usd('-50') }, { categoryId: 'b', amount: usd('-30') }],
      }),
    ]);
    // Parent moved balance once (-80), not the sum of children (-80 once too, no double count).
    expect(historical.asOf(day('2026-01-10')).balances.get('acc-checking')?.minorUnits).toBe(22000n);
    expect(ledger.clearedBalance('acc-checking').minorUnits).toBe(22000n);
    // No parent/child double-counting: the balance dropped by exactly the parent.
    expect(historical.asOf(day('2026-01-09')).balances.get('acc-checking')?.minorUnits).toBe(30000n);
    // The parent's expense is classified once for spending.
    expect(historical.flow(day('2026-01-01'), day('2026-12-31')).expense.minorUnits).toBe(-8000n);
    expect(ledger.ordinarySpending().minorUnits).toBe(8000n);
    reconcileAsOf(historical, ledger, day('2026-12-31'));
  });

  it('refunds net into magnitude: ordinary spending is net-then-magnitude', () => {
    const { ledger, historical } = build([checking], [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-01-01', amount: usd('500'), kind: 'openingBalance' }),
      createTransaction({ id: 'buy', accountId: 'acc-checking', date: '2026-02-01', amount: usd('-100'), kind: 'expense', categoryId: 'c' }),
      createTransaction({ id: 'refund', accountId: 'acc-checking', date: '2026-02-05', amount: usd('30'), kind: 'expense', categoryId: 'c' }),
    ]);
    // Signed expense sum is -70; magnitude is 70.
    expect(historical.flow(day('2026-02-01'), day('2026-02-28')).expense.minorUnits).toBe(-7000n);
    expect(historical.flow(day('2026-02-01'), day('2026-02-28')).income.minorUnits).toBe(0n);
    expect(ledger.ordinarySpending().minorUnits).toBe(7000n);
    // The refund is netted, not reported as two opposing charges.
    expect(historical.asOf(day('2026-12-31')).netWorth.minorUnits).toBe(43000n);
    reconcileAsOf(historical, ledger, day('2026-12-31'));
  });
});

describe('HistoricalBalances — dates and queries', () => {
  it('clearedDates and earliestDate reflect only cleared events, ascending and unique', () => {
    const { historical } = build([checking], [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-03-05', amount: usd('1'), kind: 'income', categoryId: 'c' }),
      createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-01-01', amount: usd('1'), kind: 'income', categoryId: 'c' }),
      createTransaction({ id: 'c', accountId: 'acc-checking', date: '2026-01-01', amount: usd('1'), kind: 'income', categoryId: 'c' }), // same date, different id
      createTransaction({ id: 'd', accountId: 'acc-checking', date: '2026-02-01', amount: usd('1'), kind: 'income', categoryId: 'c', status: 'pending' }),
    ]);
    expect(historical.earliestDate()).toBe(day('2026-01-01'));
    expect(historical.clearedDates()).toEqual([day('2026-01-01'), day('2026-03-05')]);
  });

  it('earliestDate is undefined for an empty history', () => {
    const { historical } = build([checking], []);
    expect(historical.earliestDate()).toBeUndefined();
    expect(historical.clearedDates()).toEqual([]);
  });

  it('asOfBefore and delta are exact on inclusive boundaries', () => {
    const { historical } = build([checking], [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-01-15', amount: usd('100'), kind: 'openingBalance' }),
      createTransaction({ id: 'inc', accountId: 'acc-checking', date: '2026-02-15', amount: usd('50'), kind: 'income', categoryId: 'c' }),
    ]);
    // asOfBefore(from) is the cleared state strictly before from (end of previous day).
    expect(historical.asOfBefore(day('2026-01-15')).get('acc-checking')?.minorUnits).toBe(0n);
    expect(historical.asOfBefore(day('2026-02-01')).get('acc-checking')?.minorUnits).toBe(10000n);
    // delta over February = closing(Feb) - opening(before Feb) = 50.
    expect(historical.delta(day('2026-02-01'), day('2026-02-28')).get('acc-checking')?.minorUnits).toBe(5000n);
    // flow over January only sees January's activity (no income in Jan).
    expect(historical.flow(day('2026-01-01'), day('2026-01-31')).income.minorUnits).toBe(0n);
    expect(historical.flow(day('2026-01-01'), day('2026-02-28')).income.minorUnits).toBe(5000n);
  });
});

describe('HistoricalBalances — netWorthBefore and single-fold construction', () => {
  it('netWorthBefore closes the period-movement identity the read models publish as `change`', () => {
    const { historical } = build([checking], [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-01-15', amount: usd('100'), kind: 'openingBalance' }),
      createTransaction({ id: 'inc', accountId: 'acc-checking', date: '2026-02-15', amount: usd('50'), kind: 'income', categoryId: 'c' }),
      createTransaction({ id: 'sp', accountId: 'acc-checking', date: '2026-02-20', amount: usd('25').negated(), kind: 'expense', categoryId: 'c' }),
    ]);

    const from = day('2026-02-01');
    const to = day('2026-02-28');

    // Strictly before `from` only January's opening balance exists.
    expect(historical.netWorthBefore(from).minorUnits).toBe(10000n);

    // Identical to summing the per-account strictly-before snapshot.
    let summed = 0n;
    for (const balance of historical.asOfBefore(from).values()) summed += balance.minorUnits;
    expect(historical.netWorthBefore(from).minorUnits).toBe(summed);

    // February movement = closing − strictly-before = +50 income − 25 expense.
    expect(historical.asOf(to).netWorth.minus(historical.netWorthBefore(from)).minorUnits).toBe(2500n);

    // …and it equals the summed per-account delta for the same period, so the
    // point's `change` and its account-delta table can never disagree.
    let deltaSum = 0n;
    for (const accountDelta of historical.delta(from, to).values()) deltaSum += accountDelta.minorUnits;
    expect(deltaSum).toBe(2500n);
  });

  it('fromValidated folds exactly the same facts as from when handed the same validated ledger', () => {
    const txs = [
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-01-15', amount: usd('100'), kind: 'openingBalance' }),
      createTransaction({ id: 'inc', accountId: 'acc-checking', date: '2026-02-15', amount: usd('50'), kind: 'income', categoryId: 'c' }),
    ];
    const ledger = Ledger.from([checking], txs);
    const viaFrom = HistoricalBalances.from([checking], txs);
    const viaLedger = HistoricalBalances.fromValidated(ledger, [checking], txs);

    const at = day('2026-12-31');
    expect(viaLedger.currency).toBe(ledger.currency);
    expect(viaLedger.asOf(at).netWorth.minorUnits).toBe(viaFrom.asOf(at).netWorth.minorUnits);
    // The single-fold path still reconciles with the authority it reused.
    expect(viaLedger.asOf(at).netWorth.minorUnits).toBe(ledger.netWorth().minorUnits);
  });
});