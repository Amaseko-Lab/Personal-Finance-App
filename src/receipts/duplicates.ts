/**
 * Duplicate checks for a scanned receipt.
 *
 * A receipt is dated the day of the purchase; the same purchase can already be
 * in the ledger from a statement import (posted a day or more later) or typed
 * by hand. So a possible duplicate is a transaction on the same account with
 * the exact same amount, dated within {@link NEAR_DATE_MATCH_DAYS} days of the
 * receipt, the same window statement imports use for typed and scanned
 * transactions.
 */

import { daysBetween, type CalendarDate } from '../domain/ledger/calendar-date';
import type { Transaction } from '../domain/ledger/transaction';
import type { Money } from '../domain/money';
import { NEAR_DATE_MATCH_DAYS } from '../import/review';

export interface ReceiptMatchTarget {
  readonly accountId: string;
  readonly date: CalendarDate;
  /** The signed amount that would be saved. */
  readonly amount: Money;
}

/** Possible duplicates, closest date first (then earlier date, then id). */
export function findReceiptDuplicates(
  existing: readonly Transaction[],
  target: ReceiptMatchTarget,
  days: number = NEAR_DATE_MATCH_DAYS,
): Transaction[] {
  return existing
    .filter((tx) =>
      tx.accountId === target.accountId &&
      tx.amount.equals(target.amount) &&
      Math.abs(daysBetween(tx.date, target.date)) <= days)
    .map((tx) => ({ tx, distance: Math.abs(daysBetween(tx.date, target.date)) }))
    .sort((a, b) => a.distance - b.distance || (a.tx.date < b.tx.date ? -1 : a.tx.date > b.tx.date ? 1 : a.tx.id < b.tx.id ? -1 : 1))
    .map(({ tx }) => tx);
}

export interface ReceiptDetails {
  readonly memo?: string;
  readonly categoryId?: string;
}

/**
 * The existing transaction with the receipt's memo and category copied into
 * fields that are empty; nothing is ever overwritten. A category is only
 * given to an unsplit income or expense transaction (the only kinds that can
 * carry one), and a transfer leg is left alone because its memo is shared
 * with its pair. Returns `undefined` when there is nothing to fill.
 */
export function fillMissingDetails(existing: Transaction, details: ReceiptDetails): Transaction | undefined {
  if (existing.transferId !== undefined || existing.kind === 'transfer') return undefined;
  const memo = existing.memo === undefined || existing.memo.trim() === '' ? details.memo?.trim() : undefined;
  const categorizable = existing.splits.length === 0 && (existing.kind === 'income' || existing.kind === 'expense');
  const categoryId = categorizable && existing.categoryId === undefined ? details.categoryId : undefined;
  const fillMemo = memo !== undefined && memo !== '';
  const fillCategory = categoryId !== undefined && categoryId !== '';
  if (!fillMemo && !fillCategory) return undefined;
  return {
    ...existing,
    ...(fillMemo ? { memo } : {}),
    ...(fillCategory ? { categoryId } : {}),
  };
}
