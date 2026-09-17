import type { Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { compareTransactions } from '../transactions/query';

/** One transaction that contributed to a category's `spent` for a month, with its exact contribution. */
export interface CategorySpendingContribution {
  readonly transaction: Transaction;
  /** The non-negative magnitude this transaction contributed to the category's spending. */
  readonly amount: Money;
  /** True when the transaction is `pending` (excluded from all authoritative budget spending). */
  readonly pending: boolean;
}

/**
 * Deterministically answers "which transactions produced `spent` for category
 * `categoryId` in calendar month `month` (YYYY-MM)?", reusing the ledger fold's
 * exact classification rule: a cleared expense whose date is in the month and
 * whose category is the target (un-split `categoryId`, or any split child's
 * `categoryId`). Split children contribute their own magnitude; an un-split
 * expense contributes its parent amount. Pending transactions and anything that
 * is not a cleared expense are excluded, mirroring `Budget.spent`.
 */
export function categorySpendingTransactions(
  transactions: readonly Transaction[],
  categoryId: string,
  month: string,
): readonly CategorySpendingContribution[] {
  const contributions: CategorySpendingContribution[] = [];
  for (const tx of transactions) {
    if (tx.status !== 'cleared' || tx.kind !== 'expense') continue;
    if (tx.date.slice(0, 7) !== month) continue;
    let amount: Money | undefined;
    if (tx.splits.length > 0) {
      for (const split of tx.splits) {
        if (split.categoryId === categoryId) {
          amount = (amount ?? Money.zero(tx.amount.currency)).plus(magnitude(split.amount));
        }
      }
    } else if (tx.categoryId === categoryId) {
      amount = magnitude(tx.amount);
    }
    if (amount === undefined) continue;
    contributions.push({ transaction: tx, amount, pending: false });
  }
  contributions.sort((a, b) => compareTransactions(a.transaction, b.transaction));
  return contributions;
}

function magnitude(money: Money): Money {
  return money.isNegative() ? money.negated() : money;
}