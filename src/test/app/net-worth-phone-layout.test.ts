import { afterEach, describe, it, expect } from 'vitest';
import { loadNetWorth, netWorthComposition, netWorthRange } from '../../app/net-worth/query';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let store: Store | undefined;
afterEach(async () => { await store?.close(); store = undefined; });

/** checking(1400 by Jan) + savings(300 by Feb) + credit(-200 by Mar) + brokerage(2000 in Mar). */
async function seed(target: Store): Promise<void> {
  await target.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await target.accounts.create(createAccount({ id: 'credit', name: 'Credit Card', type: 'credit' }));
  await target.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings' }));
  await target.accounts.create(createAccount({ id: 'broker', name: 'Brokerage', type: 'investment' }));
  await target.transactions.saveMany([
    createTransaction({ id: 'ob-c', accountId: 'checking', date: '2024-01-15', amount: usd('1000'), kind: 'openingBalance' }),
    createTransaction({ id: 'inc', accountId: 'checking', date: '2026-01-20', amount: usd('400'), kind: 'income', categoryId: 'c' }),
    createTransaction({ id: 'ob-s', accountId: 'savings', date: '2026-02-10', amount: usd('300'), kind: 'openingBalance' }),
    createTransaction({ id: 'ob-x', accountId: 'credit', date: '2026-03-05', amount: usd('-200'), kind: 'openingBalance' }),
    createTransaction({ id: 'ob-b', accountId: 'broker', date: '2026-03-06', amount: usd('2000'), kind: 'openingBalance' }),
  ]);
}

describe('net worth phone layout helpers', () => {
  it('slices each range to month-ends and gives its exact change, highest and lowest', async () => {
    store = await createMemoryStore();
    await seed(store);
    const model = await loadNetWorth(store, '2026-03', { historyMonths: 24 });
    const month = netWorthRange(model.history, '1M');
    expect(month.series.points.map((p) => p.id)).toEqual(['nw-2026-02', 'nw-2026-03']);
    expect(month.change.equals(usd('1800'))).toBe(true); // 1700 -> 3500
    expect(month.highest?.id).toBe('nw-2026-03');
    expect(month.lowest?.id).toBe('nw-2026-02');
    expect(netWorthRange(model.history, '6M').series.points).toHaveLength(7);
    expect(netWorthRange(model.history, '1Y').series.points).toHaveLength(13);
    const all = netWorthRange(model.history, 'All');
    expect(all.series.points).toHaveLength(24);
    // 1000 -> 3500 is +250.00%.
    expect(all.change.equals(usd('2500'))).toBe(true);
    expect(all.changeBp).toBe(25000n);
  });

  it('has no change or percentage with a single point or a zero start', () => {
    const empty = netWorthRange({ id: 'x', label: 'x', unit: 'money', currency: 'USD', points: [] }, '1Y');
    expect(empty.change.isZero()).toBe(true);
    expect(empty.changeBp).toBeNull();
    expect(empty.highest).toBeUndefined();
  });

  it('loads All from the month of the first record', async () => {
    store = await createMemoryStore();
    await seed(store);
    const model = await loadNetWorth(store, '2026-03', { sinceFirstRecord: true });
    expect(model.range).toEqual({ from: '2024-01', to: '2026-03', months: 27 });
    expect(model.history.points[0]!.id).toBe('nw-2024-01');
  });

  it('groups what net worth is made of: portfolio, bank accounts, then credit cards and debts', async () => {
    store = await createMemoryStore();
    await seed(store);
    const model = await loadNetWorth(store, '2026-03', { historyMonths: 3 });
    const groups = netWorthComposition(model.points.at(-1)!, model.currency);
    expect(groups.map((g) => [g.id, g.total.toDecimalString(), g.count])).toEqual([
      ['portfolio', '2000.00', 1],
      ['bank', '1700.00', 2],
      ['credit', '-200.00', 1],
    ]);
  });
});
