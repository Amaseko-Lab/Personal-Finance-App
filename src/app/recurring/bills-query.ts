/**
 * The Upcoming bills page (approved board, Bills): every repeating bill due from today through the next
 * 30 days (missed dates included), grouped "This week", "Later in <month>" and by later month; what they
 * add up to; the bills already paid this month; and each bill's last few payments. Every amount is the
 * item's or the ledger's own exact `Money`.
 */

import { DEFAULT_CURRENCY, Money } from '../../domain/money';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import { dueDatesThrough, type RecurringItem } from '../../domain/recurring';
import type { Account } from '../../domain/ledger/account';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Store } from '../../store';

export const BILLS_AHEAD_DAYS = 30;

/** `date` moved by `days` calendar days, read in UTC so it never shifts. */
export function plusDays(date: string, days: number): CalendarDate {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10) as CalendarDate;
}

export interface BillEntry {
  readonly item: RecurringItem;
  readonly date: CalendarDate;
  /** The item's earliest unconfirmed date: the only one that can be marked as paid. */
  readonly payable: boolean;
  /** Days from today (negative when missed). */
  readonly inDays: number;
}

export interface BillGroup { readonly title: string; readonly entries: readonly BillEntry[] }

export interface PaidBill { readonly item: RecurringItem; readonly transaction: Transaction }

export interface BillsModel {
  readonly today: CalendarDate;
  readonly through: CalendarDate;
  readonly groups: readonly BillGroup[];
  readonly count: number;
  /** What the listed dates add up to, as a positive amount. */
  readonly total: Money;
  readonly paid: readonly PaidBill[];
  /** Each item's recorded payments, newest first. */
  readonly history: ReadonlyMap<string, readonly Transaction[]>;
  readonly accounts: readonly Account[];
  readonly categories: readonly { readonly id: string; readonly name: string; readonly archived: boolean }[];
  readonly items: readonly RecurringItem[];
}

const MONTH = (date: string): string => new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** A payment of `item`: an expense in its account whose memo is the payee, as marking it paid records it. */
export function isPaymentOf(item: RecurringItem, transaction: Transaction): boolean {
  return transaction.accountId === item.accountId && transaction.kind === 'expense' && transaction.memo === item.payee;
}

export function billsModel(input: {
  items: readonly RecurringItem[]; transactions: readonly Transaction[]; accounts: readonly Account[];
  categories: BillsModel['categories']; today: CalendarDate; currency: string;
}): BillsModel {
  const { items, transactions, accounts, categories, today, currency } = input;
  const through = plusDays(today, BILLS_AHEAD_DAYS);
  const weekEnd = plusDays(today, 6);
  const entries: BillEntry[] = [];
  for (const item of items) {
    for (const date of dueDatesThrough(item, through)) {
      entries.push({ item, date, payable: date === item.nextDate, inDays: daysBetween(today, date) });
    }
  }
  entries.sort((a, b) => a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.item.payee < b.item.payee ? -1 : a.item.payee > b.item.payee ? 1 : 0);
  const groups: BillGroup[] = [];
  const add = (title: string, entry: BillEntry): void => {
    const last = groups.at(-1);
    if (last?.title === title) (last.entries as BillEntry[]).push(entry);
    else groups.push({ title, entries: [entry] });
  };
  let total = Money.zero(currency);
  for (const entry of entries) {
    total = total.minus(entry.item.amount);
    if (entry.date <= weekEnd) add('This week', entry);
    else if (entry.date.slice(0, 7) === today.slice(0, 7)) add(`Later in ${MONTH(today)}`, entry);
    else add(MONTH(entry.date), entry);
  }
  const history = new Map<string, Transaction[]>();
  const paid: PaidBill[] = [];
  const newestFirst = [...transactions].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const item of items) {
    const payments = newestFirst.filter((transaction) => isPaymentOf(item, transaction));
    history.set(item.id, payments);
    for (const transaction of payments) if (transaction.date.slice(0, 7) === today.slice(0, 7)) paid.push({ item, transaction });
  }
  paid.sort((a, b) => (a.transaction.date < b.transaction.date ? 1 : a.transaction.date > b.transaction.date ? -1 : 0));
  return { today, through, groups, count: entries.length, total, paid, history, accounts, categories, items };
}

export async function loadBills(store: Store, today: CalendarDate): Promise<BillsModel> {
  const [items, accounts, categories] = await Promise.all([store.recurringItems.list(), store.accounts.list(), store.categories.list()]);
  const transactions = await store.transactions.list({ fromDate: plusDays(today, -120) });
  const currency = items[0]?.amount.currency ?? accounts[0]?.currency ?? DEFAULT_CURRENCY;
  return billsModel({ items, transactions, accounts, categories, today, currency });
}
