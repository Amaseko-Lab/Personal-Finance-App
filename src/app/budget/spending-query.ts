import type { Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { compareTransactions } from '../transactions/query';

/** One transaction that contributed to a category's `spent` for a month, with its signed contribution. */
export interface CategorySpendingContribution {
  readonly transaction: Transaction;
  /**
   * The signed amount as recorded: a charge is negative, a refund positive.
   * Negating the sum gives the category's authoritative `spent`.
   */
  readonly amount: Money;
  /** Contribution to Budget/Reports spending: charge positive, refund negative. */
  readonly netSpending: Money;
  /** True when the transaction is `pending` (excluded from all authoritative budget spending). */
  readonly pending: boolean;
}

/**
 * Deterministically answers "which transactions produced `spent` for category
 * `categoryId` in calendar month `month` (YYYY-MM)?", reusing the ledger fold's
 * exact classification rule: a cleared expense whose date is in the month and
 * whose category is the target (un-split `categoryId`, or any split child's
 * `categoryId`). Split children contribute their signed amount; an un-split
 * expense contributes its parent amount. Pending transactions and anything that
 * is not a cleared expense are excluded, mirroring `Budget.spent`. Because each
 * contribution keeps its sign, the sum of `netSpending` reconciles to the
 * authoritative `spent` even when a category-month mixes a refund and a charge.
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
          amount = (amount ?? Money.zero(tx.amount.currency)).plus(split.amount);
        }
      }
    } else if (tx.categoryId === categoryId) {
      amount = tx.amount;
    }
    if (amount === undefined) continue;
    contributions.push({ transaction: tx, amount, netSpending: amount.negated(), pending: false });
  }
  contributions.sort((a, b) => compareTransactions(a.transaction, b.transaction));
  return contributions;
}

/**
 * The uncategorized counterpart of {@link categorySpendingTransactions}: the
 * cleared, un-split expenses in calendar month `month` (YYYY-MM) that carry no
 * category — exactly the rows the ledger fold places in its uncategorized
 * bucket (split children always carry a category, so a split never appears
 * here). Each contribution is the parent's signed amount, so the negated sum
 * equals `Ledger.uncategorizedNetSpendingForMonth(month)`.
 */
export function uncategorizedSpendingTransactions(
  transactions: readonly Transaction[],
  month: string,
): readonly CategorySpendingContribution[] {
  const contributions: CategorySpendingContribution[] = [];
  for (const tx of transactions) {
    if (tx.status !== 'cleared' || tx.kind !== 'expense') continue;
    if (tx.date.slice(0, 7) !== month) continue;
    if (tx.splits.length > 0 || tx.categoryId !== undefined) continue;
    contributions.push({ transaction: tx, amount: tx.amount, netSpending: tx.amount.negated(), pending: false });
  }
  contributions.sort((a, b) => compareTransactions(a.transaction, b.transaction));
  return contributions;
}
