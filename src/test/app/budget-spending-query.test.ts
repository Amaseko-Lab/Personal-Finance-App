import { describe, expect, it } from 'vitest';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { createAccount } from '../../domain/ledger/account';
import { Ledger } from '../../domain/ledger/ledger';
import { Money } from '../../domain/money/money';
import {
  categorySpendingTransactions,
  type CategorySpendingContribution,
} from '../../app/budget/spending-query';

function expense(
  id: string,
  date: string,
  amount: string,
  categoryId?: string,
  splits?: { categoryId: string; amount: string }[],
  status: 'cleared' | 'pending' = 'cleared',
): Transaction {
  return createTransaction({
    id,
    accountId: 'checking',
    date,
    amount: Money.fromDecimalString(amount, 'USD'),
    kind: 'expense',
    status,
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...(splits !== undefined
      ? { splits: splits.map((s) => ({ categoryId: s.categoryId, amount: Money.fromDecimalString(s.amount, 'USD') })) }
      : {}),
  });
}

const MONTH = '2026-03';

/** The authoritative ledger fold for one category+month (backs `Budget.spent`). */
function authoritativeSpent(
  transactions: readonly Transaction[],
  categoryId: string,
  month: string,
): Money {
  const ledger = Ledger.from(
    [createAccount({ id: 'checking', name: 'Checking', type: 'checking' })],
    transactions,
  );
  return ledger.categorySpendingByMonth(categoryId, month);
}

describe('categorySpendingTransactions', () => {
  it('lists cleared expenses matching an unsplit category in the month', () => {
    const txs = [
      expense('a', `${MONTH}-05`, '-10.00', 'food'),
      expense('b', `${MONTH}-01`, '-5.00', 'other'),
      expense('c', '2026-02-20', '-20.00', 'food'),
    ];
    const result = categorySpendingTransactions(txs, 'food', '2026-03');
    expect(result).toHaveLength(1);
    expect(result[0]!.transaction.id).toBe('a');
    expect(result[0]!.amount.minorUnits).toBe(-1000n);
    expect(result[0]!.pending).toBe(false);
  });

  it('excludes pending transactions from the contribution set', () => {
    const cleared = expense('c', `${MONTH}-10`, '-12.00', 'food');
    const pending = expense('p', `${MONTH}-11`, '-10.00', 'food', undefined, 'pending');
    const result = categorySpendingTransactions([cleared, pending], 'food', MONTH);
    expect(result).toHaveLength(1);
    expect(result[0]!.transaction.id).toBe('c');
    expect(result[0]!.amount.minorUnits).toBe(-1200n);
  });

  it('contributes split-child amounts without double counting the parent', () => {
    const split = expense('s', `${MONTH}-10`, '-30.00', undefined, [
      { categoryId: 'food', amount: '-20.00' },
      { categoryId: 'fun', amount: '-10.00' },
    ]);
    const result = categorySpendingTransactions([split], 'food', MONTH);
    expect(result).toHaveLength(1);
    expect(result[0]!.amount.minorUnits).toBe(-2000n);
    expect(result[0]!.pending).toBe(false);
  });

  it('reconciles its total to the budget shown spent for the same category and month', () => {
    const txs = [
      expense('a', `${MONTH}-02`, '-10.00', 'food'),
      expense('s', `${MONTH}-05`, '-30.00', undefined, [
        { categoryId: 'food', amount: '-20.00' },
        { categoryId: 'fun', amount: '-10.00' },
      ]),
      expense('pending', `${MONTH}-06`, '-99.00', 'food', undefined, 'pending'),
    ];
    const contributions = categorySpendingTransactions(txs, 'food', MONTH);
    expect(spentFrom(sum(contributions)).minorUnits).toBe(3000n);
  });

  it('reconciles mixed-sign contributions (refund offsets a charge) to the authoritative spent', () => {
    const txs = [
      expense('a', `${MONTH}-05`, '-10.00', 'food'),
      expense('b', `${MONTH}-06`, '+3.00', 'food'), // refund as a positive-magnitude expense
    ];
    // Authoritative fold nets the signed sum per category-month, then takes magnitude.
    expect(authoritativeSpent(txs, 'food', MONTH).minorUnits).toBe(700n); // |−10 + 3|
    const contributions = categorySpendingTransactions(txs, 'food', MONTH);
    // Signs are retained so the audit trail shows the refund offsetting the charge.
    expect(contributions.find((c) => c.transaction.id === 'a')!.amount.minorUnits).toBe(-1000n);
    expect(contributions.find((c) => c.transaction.id === 'b')!.amount.minorUnits).toBe(300n);
    expect(spentFrom(sum(contributions)).minorUnits).toBe(700n);
  });

  it('reconciles a mixed-sign split child against an un-split charge to the authoritative spent', () => {
    const txs = [
      expense('s', `${MONTH}-10`, '-15.00', undefined, [
        { categoryId: 'fun', amount: '+10.00' }, // opposite-sign split child
        { categoryId: 'food', amount: '-25.00' }, // children sum to the −15 parent exactly
      ]),
      expense('u', `${MONTH}-11`, '-5.00', 'fun'), // un-split charge on the same category
    ];
    // fun month signed total = +10 + (−5) = +5 → spent 5.00.
    expect(authoritativeSpent(txs, 'fun', MONTH).minorUnits).toBe(500n);
    const contributions = categorySpendingTransactions(txs, 'fun', MONTH);
    expect(contributions.find((c) => c.transaction.id === 's')!.amount.minorUnits).toBe(1000n);
    expect(contributions.find((c) => c.transaction.id === 'u')!.amount.minorUnits).toBe(-500n);
    expect(spentFrom(sum(contributions)).minorUnits).toBe(500n);
  });
});

function sum(items: readonly CategorySpendingContribution[]): Money {
  let total = Money.zero('USD');
  for (const item of items) total = total.plus(item.amount);
  return total;
}

/** The magnitude of a signed total — the reconciliation rule shared with the ledger fold. */
function spentFrom(money: Money): Money {
  return money.isNegative() ? money.negated() : money;
}