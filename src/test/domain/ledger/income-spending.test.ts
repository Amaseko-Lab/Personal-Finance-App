import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });

describe('Ledger — ordinary income', () => {
  it('counts cleared income', () => {
    const tx = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('5000.00'), kind: 'income', categoryId: 'c' });
    expect(Ledger.from([checking], [tx]).ordinaryIncome().minorUnits).toBe(500000n);
  });

  it('sums multiple income transactions', () => {
    const txs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('2000.00'), kind: 'income', categoryId: 'c' }),
      createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-08-15', amount: money('2500.00'), kind: 'income', categoryId: 'c' }),
    ];
    expect(Ledger.from([checking], txs).ordinaryIncome().minorUnits).toBe(450000n);
  });
});

describe('Ledger — ordinary spending', () => {
  it('counts cleared expense magnitude', () => {
    const tx = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-150.00'), kind: 'expense', categoryId: 'c' });
    expect(Ledger.from([checking], [tx]).ordinarySpending().minorUnits).toBe(15000n);
  });

  it('sums expenses and reports a non-negative magnitude', () => {
    const txs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-100.00'), kind: 'expense', categoryId: 'c' }),
      createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-08-02', amount: money('-50.00'), kind: 'expense', categoryId: 'c' }),
    ];
    expect(Ledger.from([checking], txs).ordinarySpending().minorUnits).toBe(15000n);
  });

  it('counts an un-split expense exactly once', () => {
    const tx = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-75.50'), kind: 'expense', categoryId: 'groceries' });
    expect(Ledger.from([checking], [tx]).ordinarySpending().minorUnits).toBe(7550n);
  });
});

describe('Ledger — transfers are excluded from income and spending', () => {
  function transferLedger() {
    const out = createTransaction({ id: 't-out', accountId: 'acc-checking', date: '2026-08-01', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1' });
    const into = createTransaction({ id: 't-in', accountId: 'acc-savings', date: '2026-08-01', amount: money('1000.00'), kind: 'transfer', transferId: 'tr-1' });
    const salary = createTransaction({ id: 't-salary', accountId: 'acc-checking', date: '2026-08-02', amount: money('5000.00'), kind: 'income', categoryId: 'c' });
    const groceries = createTransaction({ id: 't-gro', accountId: 'acc-checking', date: '2026-08-03', amount: money('-150.00'), kind: 'expense', categoryId: 'groceries' });
    const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });
    return Ledger.from([checking, savings], [out, into, salary, groceries]);
  }

  it('does not add transfer legs to income or spending', () => {
    const ledger = transferLedger();
    expect(ledger.ordinaryIncome().minorUnits).toBe(500000n); // transfer's +1000 NOT counted
    expect(ledger.ordinarySpending().minorUnits).toBe(15000n); // transfer's -1000 NOT counted
  });

  it('reports transfer inflow/outflow separately', () => {
    const ledger = transferLedger();
    expect(ledger.transferInflow().minorUnits).toBe(100000n);
    expect(ledger.transferOutflow().minorUnits).toBe(100000n);
  });

  it('reports zero transfer flow when there are no transfers', () => {
    const tx = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-10.00'), kind: 'expense', categoryId: 'c' });
    const ledger = Ledger.from([checking], [tx]);
    expect(ledger.transferInflow().minorUnits).toBe(0n);
    expect(ledger.transferOutflow().minorUnits).toBe(0n);
  });
});

describe('Ledger — split classification', () => {
  it('does not double count the split parent in ordinary spending', () => {
    const split = createTransaction({
      id: 't-split',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('-100.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'dining', amount: money('-60.00') },
        { categoryId: 'entertainment', amount: money('-40.00') },
      ],
    });
    const ledger = Ledger.from([checking], [split]);
    // Parent counts once in ordinary spending: 100 (not 60+40+100=200).
    expect(ledger.ordinarySpending().minorUnits).toBe(10000n);
  });

  it('attributes category spending to the split children, never the parent category', () => {
    const split = createTransaction({
      id: 't-split',
      accountId: 'acc-checking',
      date: '2026-08-01',
      amount: money('-100.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'dining', amount: money('-60.00') },
        { categoryId: 'entertainment', amount: money('-40.00') },
      ],
    });
    const ledger = Ledger.from([checking], [split]);
    expect(ledger.categorySpending('dining').minorUnits).toBe(6000n);
    expect(ledger.categorySpending('entertainment').minorUnits).toBe(4000n);
  });

  it('mixes un-split transactions and splits into a running category total', () => {
    const plainGrocery = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('-30.00'), kind: 'expense', categoryId: 'groceries' });
    const split = createTransaction({
      id: 'b',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: money('-100.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'groceries', amount: money('-40.00') },
        { categoryId: 'dining', amount: money('-60.00') },
      ],
    });
    const ledger = Ledger.from([checking], [plainGrocery, split]);
    expect(ledger.categorySpending('groceries').minorUnits).toBe(7000n); // 30 + 40
    expect(ledger.categorySpending('dining').minorUnits).toBe(6000n);
  });

  it('exposes category spending totals as an exact map', () => {
    const split = createTransaction({
      id: 'b',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: money('-100.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'dining', amount: money('-60.00') },
        { categoryId: 'entertainment', amount: money('-40.00') },
      ],
    });
    const totals = Ledger.from([checking], [split]).categorySpendingTotals();
    expect(totals.get('dining')!.minorUnits).toBe(6000n);
    expect(totals.get('entertainment')!.minorUnits).toBe(4000n);
    expect(totals.get('nonexistent')).toBeUndefined();
  });
});