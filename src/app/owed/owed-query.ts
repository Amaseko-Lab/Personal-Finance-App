/**
 * The Money owed page: what is still owed each way, the open items (soonest
 * reminder first), the settled ones, and for each open item the transactions
 * that look like the money moving. An item is a note, so nothing here touches
 * a balance; every amount is the item's own exact `Money`.
 */

import { DEFAULT_CURRENCY, Money } from '../../domain/money';
import type { Transaction } from '../../domain/ledger/transaction';
import type { OwedItem } from '../../domain/owed';
import type { Store } from '../../store';
import { plusDays } from '../recurring/bills-query';

/** How far before an item was added a matching transaction may be (money sent a little early). */
export const MATCH_DAYS_BEFORE = 7;
/** At most this many suggested transactions per item. */
export const MATCH_LIMIT = 4;

export interface OwedModel {
  readonly currency: string;
  /** Open items, soonest reminder first. */
  readonly open: readonly OwedItem[];
  /** Settled items, newest first. */
  readonly settled: readonly OwedItem[];
  /** What open items owed to the person add up to. */
  readonly owedToMe: Money;
  /** What open items the person owes add up to. */
  readonly iOwe: Money;
  /** For each open item, transactions that could be the money moving. */
  readonly matches: ReadonlyMap<string, readonly Transaction[]>;
  /** Linked transactions by id, so a settled row can name its payment. */
  readonly linked: ReadonlyMap<string, Transaction>;
}

/** Money in for money owed to the person; money out for money they owe. Transfers between accounts never count. */
function movesTheRightWay(item: OwedItem, transaction: Transaction): boolean {
  if (item.direction === 'owed_to_me') return transaction.kind === 'income' && transaction.amount.isPositive();
  return transaction.kind === 'expense' && transaction.amount.minorUnits < 0n;
}

/**
 * Transactions that could settle `item`: the right direction, dated no more than a week before it was
 * added, not already linked to another item, and either the exact amount or naming the person.
 * Exact amounts come first, then the newest.
 */
export function matchesFor(item: OwedItem, transactions: readonly Transaction[], taken: ReadonlySet<string>): Transaction[] {
  const from = plusDays(item.createdOn, -MATCH_DAYS_BEFORE);
  const name = item.person.toLowerCase();
  const exact = (t: Transaction): boolean => t.amount.abs().equals(item.amount);
  return transactions
    .filter((t) => !taken.has(t.id) && t.date >= from && movesTheRightWay(item, t)
      && t.amount.currency === item.amount.currency
      && (exact(t) || (t.memo ?? '').toLowerCase().includes(name)))
    .sort((a, b) => (exact(a) !== exact(b) ? (exact(a) ? -1 : 1) : a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? -1 : 1))
    .slice(0, MATCH_LIMIT);
}

export function owedModel(items: readonly OwedItem[], transactions: readonly Transaction[], currency: string): OwedModel {
  const open = items.filter((i) => i.settledOn === undefined);
  const settled = items.filter((i) => i.settledOn !== undefined);
  const taken = new Set(settled.flatMap((i) => (i.settledTransactionId !== undefined ? [i.settledTransactionId] : [])));
  let owedToMe = Money.zero(currency);
  let iOwe = Money.zero(currency);
  const matches = new Map<string, readonly Transaction[]>();
  for (const item of open) {
    if (item.amount.currency === currency) {
      if (item.direction === 'owed_to_me') owedToMe = owedToMe.plus(item.amount);
      else iOwe = iOwe.plus(item.amount);
    }
    matches.set(item.id, matchesFor(item, transactions, taken));
  }
  const linked = new Map(transactions.filter((t) => taken.has(t.id)).map((t) => [t.id, t]));
  return { currency, open, settled, owedToMe, iOwe, matches, linked };
}

export async function loadOwed(store: Store): Promise<OwedModel> {
  const [items, accounts] = await Promise.all([store.owedItems.list(), store.accounts.list()]);
  const currency = accounts[0]?.currency ?? items[0]?.amount.currency ?? DEFAULT_CURRENCY;
  const earliest = items.reduce<string | undefined>((min, i) => (min === undefined || i.createdOn < min ? i.createdOn : min), undefined);
  const transactions = earliest === undefined ? [] : await store.transactions.list({ fromDate: plusDays(earliest, -MATCH_DAYS_BEFORE) });
  return owedModel(items, transactions, currency);
}
