import type { Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { compareTransactions } from '../transactions/query';

/** One transaction that contributed to a category's `spent` for a month, with its signed contribution. */
export interface CategorySpendingContribution {
  readonly transaction: Transaction;
  /**
   * This transaction's **signed** contribution to the category's month spending
   * (mirrors the ledger's signed accumulation: a refund/positive-magnitude
   * expense contributes positively, an ordinary expense negatively). The
   * magnitude of the **sum** of contributions equals the category's
   * authoritative `spent` for that month — i.e. the drill reconciles to the
   * budget row exactly as `Ledger.categorySpendingByMonth` aggregates.
   */
  readonly amount: Money;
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
 * contribution keeps its sign, the magnitude of their sum reconciles to the
 * authoritative `spent` even when a category-month mixes a refund and a charge
 * (`Ledger.categorySpendingByMonth` nets the signed sum, then takes magnitude).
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
    contributions.push({ transaction: tx, amount, pending: false });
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
    contributions.push({ transaction: tx, amount: tx.amount, pending: false });
  }
  contributions.sort((a, b) => compareTransactions(a.transaction, b.transaction));
  return contributions;
}
