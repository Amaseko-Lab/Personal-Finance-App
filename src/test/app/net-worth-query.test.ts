import { afterEach, describe, it, expect } from 'vitest';
import { loadNetWorth } from '../../app/net-worth/query';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { monthEndDate, month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let store: Store | undefined;
afterEach(async () => { await store?.close(); store = undefined; });

/** checking(1400 by Jan) + savings(300 by Feb) + credit(-200 by Mar). */
async function seedBalanced(store: Store): Promise<void> {
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'credit', name: 'Credit Card', type: 'credit' }));
  await store.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings' }));
  await store.transactions.saveMany([
    createTransaction({ id: 'ob-c', accountId: 'checking', date: '2026-01-15', amount: usd('1000'), kind: 'openingBalance' }),
    createTransaction({ id: 'inc', accountId: 'checking', date: '2026-01-20', amount: usd('500'), kind: 'income', categoryId: 'c' }),
    createTransaction({ id: 'exp', accountId: 'checking', date: '2026-01-25', amount: usd('-100'), kind: 'expense', categoryId: 'c' }),
    createTransaction({ id: 'pending-inc', accountId: 'checking', date: '2026-01-26', amount: usd('9999'), kind: 'income', categoryId: 'c', status: 'pending' }),
    createTransaction({ id: 'ob-s', accountId: 'savings', date: '2026-02-10', amount: usd('300'), kind: 'openingBalance' }),
    createTransaction({ id: 'ob-x', accountId: 'credit', date: '2026-03-05', amount: usd('-200'), kind: 'openingBalance' }),
  ]);
}

describe('loadNetWorth — one authoritative fact snapshot', () => {
  it('builds the month series, points, deltas and account deltas from cleared facts', async () => {
    store = await createMemoryStore();
    await seedBalanced(store);
    const model = await loadNetWorth(store, '2026-03', { historyMonths: 3 });

    expect(model.month).toBe('2026-03');
    expect(model.currency).toBe('USD');
    expect(model.asOfDate).toBe('2026-03-31');
    expect(model.netWorth.minorUnits).toBe(150000n); // 1400 + 300 - 200
    expect(model.range).toEqual({ from: '2026-01', to: '2026-03', months: 3 });
    expect(model.earliestFactDate).toBe('2026-01-15');
    expect(model.hasAnyTransaction).toBe(true);

    // History series.
    expect(model.history.id).toBe('net-worth-history');
    expect(model.history.label).toBe('Net worth');
    expect(model.history.unit).toBe('money');
    expect(model.history.points.map((p) => p.value.minorUnits)).toEqual([140000n, 170000n, 150000n]);
    expect(model.history.points.map((p) => p.tone)).toEqual(['positive', 'positive', 'positive']);
    expect(model.history.points[0]?.sourcePeriod).toEqual({ from: '2026-01-01', to: '2026-01-31' });

    // Each point is the same object the history carries.
    expect(model.points.map((p) => p.point.id)).toEqual(['nw-2026-01', 'nw-2026-02', 'nw-2026-03']);
    for (let i = 0; i < model.points.length; i++) {
      expect(model.points[i]!.point).toBe(model.history.points[i]);
    }
    // Point deltas (first is from before the first period; later are point-to-point).
    expect(model.points.map((p) => p.delta.minorUnits)).toEqual([140000n, 30000n, -20000n]);

    // Account period deltas, deterministic (name asc, then id asc): Checking, Credit Card, Savings.
    const names = model.points[0]!.accountDeltas.map((d) => d.account.name);
    expect(names).toEqual(['Checking', 'Credit Card', 'Savings']);
    const janChecking = model.points[0]!.accountDeltas[0]!;
    expect(janChecking.opening.minorUnits).toBe(0n);
    expect(janChecking.closing.minorUnits).toBe(140000n);
    expect(janChecking.delta.minorUnits).toBe(140000n);

    const julSavings = model.points[1]!.accountDeltas[2]!;
    expect(julSavings.opening.minorUnits).toBe(0n);
    expect(julSavings.closing.minorUnits).toBe(30000n);
    expect(julSavings.delta.minorUnits).toBe(30000n);

    const marCredit = model.points[2]!.accountDeltas[1]!;
    expect(marCredit.opening.minorUnits).toBe(0n);
    expect(marCredit.closing.minorUnits).toBe(-20000n);
    expect(marCredit.delta.minorUnits).toBe(-20000n);

    // Monthly flow: January income 500, spending 100, net 400; Feb/Mar empty.
    expect(model.monthlyFlow.periods.map((p) => p.id)).toEqual(['flow-2026-01', 'flow-2026-02', 'flow-2026-03']);
    expect(model.monthlyFlow.periods[0]!.income.minorUnits).toBe(50000n);
    expect(model.monthlyFlow.periods[0]!.spending.minorUnits).toBe(10000n);
    expect(model.monthlyFlow.periods[0]!.net.minorUnits).toBe(40000n);
    expect(model.monthlyFlow.periods[0]!.netTone).toBe('positive');
    expect(model.monthlyFlow.periods[1]!.income.minorUnits).toBe(0n);
    expect(model.monthlyFlow.periods[1]!.spending.minorUnits).toBe(0n);
    expect(model.monthlyFlow.periods[1]!.net.minorUnits).toBe(0n);
    expect(model.monthlyFlow.periods[2]!.sourcePeriod).toEqual({ from: '2026-03-01', to: '2026-03-31' });

    // Pending income never entered any fact.
    expect(model.netWorth.toDecimalString()).toBe('1500.00');
  });

  it('retains empty and sparse months as honest samples, never dropping them', async () => {
    store = await createMemoryStore();
    await seedBalanced(store);
    const model = await loadNetWorth(store, '2026-05', { historyMonths: 5 });
    expect(model.history.points.map((p) => p.id)).toEqual([
      'nw-2026-01', 'nw-2026-02', 'nw-2026-03', 'nw-2026-04', 'nw-2026-05',
    ]);
    // No facts in April or May: net worth is unchanged (honest repeated value), delta zero.
    expect(model.history.points[3]!.value.minorUnits).toBe(150000n);
    expect(model.history.points[4]!.value.minorUnits).toBe(150000n);
    expect(model.points[3]!.delta.minorUnits).toBe(0n);
    expect(model.points[4]!.delta.minorUnits).toBe(0n);
    // Their account deltas are all zero (no movement in an empty month).
    expect(model.points[4]!.accountDeltas.every((d) => d.delta.minorUnits === 0n)).toBe(true);
  });

  it('empty ledger yields an all-zero series with a truthful range', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'empty', name: 'Empty', type: 'checking' }));
    const model = await loadNetWorth(store, '2026-06', { historyMonths: 4 });
    expect(model.netWorth.minorUnits).toBe(0n);
    expect(model.hasAnyTransaction).toBe(false);
    expect(model.earliestFactDate).toBeUndefined();
    expect(model.history.points).toHaveLength(4);
    expect(model.history.points.every((p) => p.value.minorUnits === 0n)).toBe(true);
    expect(model.history.points.every((p) => p.tone === 'neutral')).toBe(true);
  });

  it('honours current vs prior month selection', async () => {
    store = await createMemoryStore();
    await seedBalanced(store);
    const current = await loadNetWorth(store, '2026-03', { historyMonths: 2 });
    const prior = await loadNetWorth(store, '2026-02', { historyMonths: 2 });
    expect(current.month).toBe('2026-03');
    expect(current.asOfDate).toBe('2026-03-31');
    expect(current.netWorth.minorUnits).toBe(150000n);
    expect(prior.month).toBe('2026-02');
    expect(prior.asOfDate).toBe('2026-02-28');
    // Top-level net worth is the live (all-facts) ledger net worth.
    expect(prior.netWorth.minorUnits).toBe(150000n);
    // The as-of history for the prior month excludes the not-yet-existing credit leg.
    expect(prior.history.points[1]!.value.minorUnits).toBe(170000n);
    expect(prior.history.points.map((p) => p.id)).toEqual(['nw-2026-01', 'nw-2026-02']);
  });

  it('handles the leap-day boundary with exact month-end dates', async () => {
    expect(monthEndDate(month('2026-02'))).toBe('2026-02-28');
    expect(monthEndDate(month('2028-02'))).toBe('2028-02-29');
    expect(monthEndDate(month('2028-12'))).toBe('2028-12-31');
    expect(monthEndDate(month('2028-01'))).toBe('2028-01-31');
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.transactions.create(
      createTransaction({ id: 'leap', accountId: 'checking', date: '2028-02-29', amount: usd('100'), kind: 'openingBalance' }),
    );
    const model = await loadNetWorth(store, '2028-02', { historyMonths: 1 });
    expect(model.asOfDate).toBe('2028-02-29');
    expect(model.history.points[0]!.date).toBe('2028-02-29');
    expect(model.history.points[0]!.value.minorUnits).toBe(10000n);
  });

  it('rolls over year boundaries in the month sequence', async () => {
    store = await createMemoryStore();
    const model = await loadNetWorth(store, '2027-01', { historyMonths: 3 });
    expect(model.history.points.map((p) => p.id)).toEqual(['nw-2026-11', 'nw-2026-12', 'nw-2027-01']);
    expect(model.history.points[0]!.sourcePeriod).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(model.history.points[1]!.sourcePeriod).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(model.history.points[2]!.sourcePeriod).toEqual({ from: '2027-01-01', to: '2027-01-31' });
  });

  it('is deterministic on repeat execution', async () => {
    store = await createMemoryStore();
    await seedBalanced(store);
    const first = await loadNetWorth(store, '2026-03', { historyMonths: 3 });
    const second = await loadNetWorth(store, '2026-03', { historyMonths: 3 });
    expect(second).toEqual(first);
  });
});