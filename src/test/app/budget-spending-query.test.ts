import { describe, expect, it } from 'vitest';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { createAccount } from '../../domain/ledger/account';
import { Ledger } from '../../domain/ledger/ledger';
import { Money } from '../../domain/money/money';
import { Budget } from '../../domain/budget/budget';
import { month as budgetMonth } from '../../domain/budget/month';
import {
  categorySpendingTransactions,
  uncategorizedSpendingTransactions,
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
  return Budget.from([], ledger).categoryForMonth(categoryId, budgetMonth(month)).spent;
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
    // Charges are positive spending; refunds offset them exactly.
    expect(authoritativeSpent(txs, 'food', MONTH).minorUnits).toBe(700n);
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
    // fun recorded total = +10 + (−5) = +5 → spent −5.00 (net refund).
    expect(authoritativeSpent(txs, 'fun', MONTH).minorUnits).toBe(-500n);
    const contributions = categorySpendingTransactions(txs, 'fun', MONTH);
    expect(contributions.find((c) => c.transaction.id === 's')!.amount.minorUnits).toBe(1000n);
    expect(contributions.find((c) => c.transaction.id === 'u')!.amount.minorUnits).toBe(-500n);
    expect(spentFrom(sum(contributions)).minorUnits).toBe(-500n);
  });

  it.each(['0.00', '3.00', '60.00', '10.01'])('reconciles charge and %s refund including exact zero', (refund) => {
    const txs = [expense('charge', `${MONTH}-01`, '-10.01', 'food'), expense('refund', `${MONTH}-31`, refund, 'food')];
    const contributions = categorySpendingTransactions(txs, 'food', MONTH);
    expect(contributions).toHaveLength(2);
    expect(spentFrom(sum(contributions)).equals(authoritativeSpent(txs, 'food', MONTH))).toBe(true);
    const displayedTotal = contributions.reduce((total, item) => total.plus(item.netSpending), Money.zero('USD'));
    expect(displayedTotal.equals(authoritativeSpent(txs, 'food', MONTH))).toBe(true);
    expect(contributions.every((item) => item.netSpending.equals(item.amount.negated()))).toBe(true);
  });
});

function sum(items: readonly CategorySpendingContribution[]): Money {
  let total = Money.zero('USD');
  for (const item of items) total = total.plus(item.amount);
  return total;
}

/** Signed net spending is the negation of the recorded total. */
function spentFrom(money: Money): Money {
  return money.negated();
}

describe('uncategorizedSpendingTransactions (Stage 14)', () => {
  const ledgerOf = (txs: readonly Transaction[]) =>
    Ledger.from([createAccount({ id: 'checking', name: 'Checking', type: 'checking' })], txs);

  it('lists only cleared un-split expenses with no category in the month, newest first', () => {
    const txs = [
      expense('u1', `${MONTH}-05`, '-42.10'),
      expense('u2', `${MONTH}-20`, '2.00'),
      expense('c', `${MONTH}-06`, '-5.00', 'food'),
      expense('s', `${MONTH}-07`, '-10.00', undefined, [{ categoryId: 'food', amount: '-10.00' }]),
      expense('p', `${MONTH}-08`, '-99.00', undefined, undefined, 'pending'),
      expense('prev', '2026-02-28', '-1.00'),
      expense('next', '2026-04-01', '-1.00'),
    ];
    const contributions = uncategorizedSpendingTransactions(txs, MONTH);
    expect(contributions.map((c) => c.transaction.id)).toEqual(['u2', 'u1']);
    expect(contributions.map((c) => c.amount.minorUnits)).toEqual([200n, -4210n]);
    // The negated signed sum reconciles to the ledger's uncategorized net spending.
    expect(sum(contributions).negated().minorUnits).toBe(ledgerOf(txs).uncategorizedNetSpendingForMonth(MONTH).minorUnits);
    expect(sum(contributions).negated().minorUnits).toBe(4010n);
  });

  it('ignores income, transfers and opening balances without a category', () => {
    const txs = [
      createTransaction({ id: 'inc', accountId: 'checking', date: `${MONTH}-01`, amount: Money.fromDecimalString('100.00', 'USD'), kind: 'income' }),
      createTransaction({ id: 'ob', accountId: 'checking', date: `${MONTH}-01`, amount: Money.fromDecimalString('100.00', 'USD'), kind: 'openingBalance' }),
    ];
    expect(uncategorizedSpendingTransactions(txs, MONTH)).toEqual([]);
  });

  it('reconciles every category drill to the signed net spending of the ledger', () => {
    const txs = [
      expense('s', `${MONTH}-10`, '-15.00', undefined, [
        { categoryId: 'fun', amount: '+10.00' },
        { categoryId: 'food', amount: '-25.00' },
      ]),
      expense('u', `${MONTH}-11`, '-5.00', 'fun'),
      expense('r', `${MONTH}-12`, '7.00', 'fun'),
    ];
    const ledger = ledgerOf(txs);
    for (const [categoryId, net] of ledger.categoryNetSpendingForMonth(MONTH)) {
      expect(sum(categorySpendingTransactions(txs, categoryId, MONTH)).negated().minorUnits).toBe(net.minorUnits);
    }
    expect(ledger.categoryNetSpendingForMonth(MONTH).get('fun')!.minorUnits).toBe(-1200n);
  });
});
