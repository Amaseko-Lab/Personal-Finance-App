/**
 * One month's spending in detail, for the assistant: the biggest single
 * spends and the shops the money went to, worked out on this device.
 *
 * The built-in assistant shows these as a list under "Where did my money
 * go?". With an AI provider the same figures go into the data slice
 * (`data-slice.ts`), which the person agrees to and can preview first. Each
 * spend carries a short reference (`t1`, `t2`, ...) so the model can name
 * one when it proposes a change; the transaction id itself never leaves the
 * device. Account names, notes and receipt photos are never part of it.
 *
 * Only cleared ordinary spending counts, as for every other figure the
 * assistant gives: transfers between the person's own accounts, opening
 * balances, money in and refunds are left out.
 */

import { monthEndDate, monthStartDate, type Month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';

/** How many of the month's largest spends are listed (and sent, with consent). */
export const MAX_BIGGEST_SPENDS = 20;
/** How many shops are listed. */
export const MAX_TOP_SHOPS = 10;

export interface MonthSpend {
  /** Short reference used in the data slice and in proposals (`t1` is the largest). */
  readonly ref: string;
  readonly transactionId: string;
  readonly date: string;
  /** The description as recorded, or "No description". */
  readonly shop: string;
  /** What was spent, as a positive amount. */
  readonly amount: Money;
  /** The category's name, "Split" for a split purchase, or "Uncategorized". */
  readonly category: string;
}

export interface ShopTotal {
  readonly shop: string;
  readonly count: number;
  /** Positive amount spent at this shop in the month. */
  readonly total: Money;
}

export interface MonthDetail {
  readonly month: Month;
  readonly currency: string;
  /** Largest first, at most {@link MAX_BIGGEST_SPENDS}. */
  readonly biggest: readonly MonthSpend[];
  /** Most spent first, at most {@link MAX_TOP_SHOPS}. */
  readonly shops: readonly ShopTotal[];
  /** How many cleared spends the month has in all (the lists may show fewer). */
  readonly spendCount: number;
}

export const NO_DESCRIPTION = 'No description';

/** The key two descriptions share when they name the same shop: case, spacing and edge punctuation ignored. */
export function shopKey(description: string): string {
  return description.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The cleared ordinary spends of a month (money out, not transfers or opening balances). */
export function isMonthSpend(t: Transaction, from: string, to: string): boolean {
  return t.kind === 'expense' && t.status === 'cleared' && t.transferId === undefined && t.amount.isNegative() && String(t.date) >= from && String(t.date) <= to;
}

function compareSpends(a: Transaction, b: Transaction): number {
  // Larger spends (more negative amounts) first; then newest; then id, so the order never wobbles.
  const diff = a.amount.minorUnits - b.amount.minorUnits;
  if (diff !== 0n) return diff < 0n ? -1 : 1;
  if (a.date !== b.date) return a.date > b.date ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function buildMonthDetail(
  transactions: readonly Transaction[],
  categories: readonly Pick<Category, 'id' | 'name'>[],
  month: Month,
  currency: string,
): MonthDetail {
  const from = String(monthStartDate(month));
  const to = String(monthEndDate(month));
  const names = new Map(categories.map((c) => [c.id, c.name] as const));
  const spends = transactions.filter((t) => t.amount.currency === currency && isMonthSpend(t, from, to)).sort(compareSpends);

  const biggest = spends.slice(0, MAX_BIGGEST_SPENDS).map((t, index): MonthSpend => ({
    ref: `t${index + 1}`,
    transactionId: t.id,
    date: String(t.date),
    shop: t.memo === undefined || t.memo.trim() === '' ? NO_DESCRIPTION : t.memo.trim(),
    amount: t.amount.negated(),
    category: t.splits.length > 0 ? 'Split' : t.categoryId === undefined ? 'Uncategorized' : (names.get(t.categoryId) ?? 'Uncategorized'),
  }));

  const shops = new Map<string, { shop: string; count: number; total: Money }>();
  for (const t of spends) {
    if (t.memo === undefined || t.memo.trim() === '') continue;
    const key = shopKey(t.memo);
    const prev = shops.get(key);
    if (prev === undefined) shops.set(key, { shop: t.memo.trim().replace(/\s+/g, ' '), count: 1, total: t.amount.negated() });
    else shops.set(key, { shop: prev.shop, count: prev.count + 1, total: prev.total.plus(t.amount.negated()) });
  }
  const topShops = [...shops.values()]
    .sort((a, b) => {
      const diff = b.total.minorUnits - a.total.minorUnits;
      if (diff !== 0n) return diff > 0n ? 1 : -1;
      return a.shop < b.shop ? -1 : a.shop > b.shop ? 1 : 0;
    })
    .slice(0, MAX_TOP_SHOPS);

  return { month, currency, biggest, shops: topShops, spendCount: spends.length };
}

/** An empty detail, for a month with nothing to show. */
export function emptyMonthDetail(month: Month, currency: string): MonthDetail {
  return { month, currency, biggest: [], shops: [], spendCount: 0 };
}

