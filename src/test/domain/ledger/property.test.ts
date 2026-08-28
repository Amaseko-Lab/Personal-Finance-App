import { describe, it, expect } from 'vitest';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Money } from '../../../domain/money/money';

const USD = 'USD';
const money = (s: string) => Money.fromDecimalString(s, USD);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });

/**
 * Property-style invariants over representative value grids, per §19 of the
 * brief. No property-testing package — plain loops over representative values,
 * as the brief permits.
 */
describe('Ledger — property-style invariants', () => {
  const AMOUNTS = ['1.00', '0.01', '10.99', '100.00', '123.45', '999.99', '1000.00', '2500.00'];

  it('for every valid transfer: netWorth(with transfer) === netWorth(without transfer)', () => {
    for (const amount of AMOUNTS) {
      const income = createTransaction({ id: 'i', accountId: 'acc-checking', date: '2026-08-01', amount: money('5000.00'), kind: 'income', categoryId: 'x' });
      const out = createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-02', amount: money(`-${amount}`), kind: 'transfer', transferId: 'tr-1' });
      const into = createTransaction({ id: 'b', accountId: 'acc-savings', date: '2026-08-02', amount: money(amount), kind: 'transfer', transferId: 'tr-1' });

      const withTransfer = Ledger.from([checking, savings], [income, out, into]);
      const withoutTransfer = Ledger.from([checking, savings], [income]);
      expect(withTransfer.netWorth().equals(withoutTransfer.netWorth())).toBe(true);
      // And the transfer never leaks into income/spending at any magnitude.
      expect(withTransfer.ordinaryIncome().equals(withoutTransfer.ordinaryIncome())).toBe(true);
      expect(withTransfer.ordinarySpending().equals(withoutTransfer.ordinarySpending())).toBe(true);
    }
  });

  it('for every valid split: sum(split amounts) === parent amount', () => {
    const totals = ['100.00', '0.03', '10.00', '77.77'];
    const combos: Array<Array<string>> = [
      ['1.00', '0.00'],
      ['0.01', '0.01', '0.01'],
      ['33.33', '33.33', '33.34'],
      ['10.00', '20.00', '30.00', '40.00'],
      ['0.00', '0.00', '0.00'],
    ];
    for (const total of totals) {
      for (const combo of combos) {
        // Only test combos whose sum matches the total.
        const sum = combo.reduce((acc, v) => acc.plus(money(v)), Money.zero(USD));
        if (!sum.equals(money(total))) continue;
        const tx = createTransaction({
          id: 't',
          accountId: 'acc-checking',
          date: '2026-08-01',
          amount: money(`-${total}`),
          kind: 'expense',
          splits: combo.map((v, i) => ({ categoryId: `cat-${i}`, amount: money(`-${v}`) })),
        });
        const childSum = tx.splits.reduce((acc, s) => acc.plus(s.amount), Money.zero(USD));
        expect(childSum.minorUnits).toBe(tx.amount.minorUnits);
      }
    }
  });

  it('removing a transaction then recomputing equals the ledger of the remaining set', () => {
    const base = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('100.00'), kind: 'income', categoryId: 'c' }),
      createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-08-02', amount: money('-40.00'), kind: 'expense', categoryId: 'c' }),
      createTransaction({ id: 'c', accountId: 'acc-checking', date: '2026-08-03', amount: money('-10.00'), kind: 'expense', categoryId: 'c' }),
      createTransaction({ id: 'd', accountId: 'acc-savings', date: '2026-08-04', amount: money('300.00'), kind: 'income', categoryId: 'c' }),
    ];
    for (const id of ['a', 'b', 'c', 'd']) {
      const remaining = base.filter((t) => t.id !== id);
      const removed = Ledger.from([checking, savings], remaining);
      // Recomputation from the remaining authoritative set gives balances equal
      // to a direct fold of those remaining amounts — the invariant the brief
      // demands for deletion determinism.
      const checkingTotal = remaining
        .filter((t) => t.accountId === 'acc-checking')
        .reduce((acc, t) => acc.plus(t.amount), Money.zero(USD));
      const overallTotal = remaining.reduce((acc, t) => acc.plus(t.amount), Money.zero(USD));
      expect(removed.accountBalance('acc-checking').minorUnits).toBe(checkingTotal.minorUnits);
      expect(removed.netWorth().minorUnits).toBe(overallTotal.minorUnits);
    }
  });

  it('balance derivation is a fold, not stored — income/spending/category/transfer reconcile to the fold', () => {
    const txs = [
      createTransaction({ id: 'a', accountId: 'acc-checking', date: '2026-08-01', amount: money('1000.00'), kind: 'income', categoryId: 'other' }),
      createTransaction({ id: 'b', accountId: 'acc-checking', date: '2026-08-02', amount: money('-200.00'), kind: 'expense', categoryId: 'a' }),
      createTransaction({ id: 'c', accountId: 'acc-checking', date: '2026-08-03', amount: money('-300.00'), kind: 'expense', splits: [
        { categoryId: 'a', amount: money('-150.00') },
        { categoryId: 'b', amount: money('-150.00') },
      ] }),
      createTransaction({ id: 'd', accountId: 'acc-checking', date: '2026-08-04', amount: money('-100.00'), kind: 'transfer', transferId: 't' }),
      createTransaction({ id: 'e', accountId: 'acc-savings', date: '2026-08-04', amount: money('100.00'), kind: 'transfer', transferId: 't' }),
    ];
    const ledger = Ledger.from([checking, savings], txs);
    // Ordinary spending = 200 + 300 (parent), never double-counting the split.
    expect(ledger.ordinarySpending().minorUnits).toBe(50000n);
    // Category 'a' = 200 (unsplit) + 150 (split child) = 350; 'b' = 150.
    expect(ledger.categorySpending('a').minorUnits).toBe(35000n);
    expect(ledger.categorySpending('b').minorUnits).toBe(15000n);
  });
});