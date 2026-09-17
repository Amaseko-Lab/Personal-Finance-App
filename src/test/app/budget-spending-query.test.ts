import { describe, expect, it } from 'vitest';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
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
    expect(result[0]!.amount.minorUnits).toBe(1000n);
    expect(result[0]!.pending).toBe(false);
  });

  it('excludes pending transactions from the contribution set', () => {
    const cleared = expense('c', `${MONTH}-10`, '-12.00', 'food');
    const pending = expense('p', `${MONTH}-11`, '-10.00', 'food', undefined, 'pending');
    const result = categorySpendingTransactions([cleared, pending], 'food', MONTH);
    expect(result).toHaveLength(1);
    expect(result[0]!.transaction.id).toBe('c');
    expect(result[0]!.amount.minorUnits).toBe(1200n);
  });

  it('contributes split-child amounts without double counting the parent', () => {
    const split = expense('s', `${MONTH}-10`, '-30.00', undefined, [
      { categoryId: 'food', amount: '-20.00' },
      { categoryId: 'fun', amount: '-10.00' },
    ]);
    const result = categorySpendingTransactions([split], 'food', MONTH);
    expect(result).toHaveLength(1);
    expect(result[0]!.amount.minorUnits).toBe(2000n);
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
    const total = sum(contributions);
    expect(total.minorUnits).toBe(3000n);
  });
});

function sum(items: readonly CategorySpendingContribution[]): Money {
  let total = Money.zero('USD');
  for (const item of items) total = total.plus(item.amount);
  return total;
}