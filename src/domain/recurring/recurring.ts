/**
 * Repeating bills (issue #130): rent, a subscription, a loan payment.
 *
 * A repeating item is a schedule, never a ledger fact. Nothing reaches the
 * ledger until the person confirms a due date, which adds an ordinary expense
 * and moves `nextDate` on one step; skipping moves it on without adding
 * anything. Amounts are exact `Money` and always money going out (negative);
 * dates are timezone-free `YYYY-MM-DD`.
 *
 * Monthly and yearly items fall on `dayOfMonth`, or on the month's last day
 * when the month is shorter (31 → 30 Apr → 31 May; 29 Feb → 28 Feb in other
 * years). The day is kept apart from `nextDate` so one short month does not
 * pull every later date back.
 */

import { month, monthEndDate } from '../budget/month';
import { calendarDate, type CalendarDate } from '../ledger/calendar-date';
import { Money } from '../money/money';

export class InvalidRecurringItemError extends Error {
  readonly code = 'invalid_recurring_item';
  constructor(message: string) {
    super(message);
    this.name = 'InvalidRecurringItemError';
  }
}

export type RecurringFrequency = 'weekly' | 'fortnightly' | 'monthly' | 'yearly';
export const RECURRING_FREQUENCIES: readonly RecurringFrequency[] = ['weekly', 'fortnightly', 'monthly', 'yearly'];

export interface RecurringItem {
  readonly id: string;
  readonly accountId: string;
  /** Who is paid; becomes the confirmed transaction's memo. */
  readonly payee: string;
  /** Money going out each time: always negative, in the account's currency. */
  readonly amount: Money;
  readonly categoryId?: string;
  readonly frequency: RecurringFrequency;
  /** The earliest date not yet confirmed or skipped. */
  readonly nextDate: CalendarDate;
  /** Monthly and yearly: the day it falls on, 1–31 (the month's last day when shorter). */
  readonly dayOfMonth: number;
}

export interface CreateRecurringItemInput {
  readonly id: string;
  readonly accountId: string;
  readonly payee: string;
  readonly amount: Money;
  readonly categoryId?: string | undefined;
  readonly frequency: RecurringFrequency;
  readonly nextDate: string | CalendarDate;
  /** Defaults to the day of `nextDate`. */
  readonly dayOfMonth?: number | undefined;
}

function parts(date: CalendarDate): [number, number, number] {
  return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

function daysInMonth(year: number, monthNumber: number): number {
  if (monthNumber === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(monthNumber) ? 30 : 31;
}

/** `day` of the given month, or its last day when the month is shorter. */
function onDay(year: number, monthNumber: number, day: number): CalendarDate {
  const d = Math.min(day, daysInMonth(year, monthNumber));
  return calendarDate(`${String(year).padStart(4, '0')}-${String(monthNumber).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
}

function addDays(date: CalendarDate, days: number): CalendarDate {
  const [y, m, d] = parts(date);
  // setUTCFullYear, unlike Date.UTC, does not read years 0–99 as 1900–1999.
  const at = new Date(0);
  at.setUTCFullYear(y, m - 1, d + days);
  return onDay(at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate());
}

/**
 * Builds a validated {@link RecurringItem}: non-empty ids and payee, money
 * going out, a known frequency, a real next date and, for monthly and yearly
 * items, a next date that falls on `dayOfMonth`.
 */
export function createRecurringItem(input: CreateRecurringItemInput): RecurringItem {
  if (!input.id || !input.accountId) {
    throw new InvalidRecurringItemError('a repeating item requires a non-empty id and accountId');
  }
  const payee = input.payee.trim();
  if (payee === '') throw new InvalidRecurringItemError('a repeating item requires a payee');
  if (!input.amount.isNegative()) {
    throw new InvalidRecurringItemError('a repeating bill must be money going out (a negative amount)');
  }
  if (!RECURRING_FREQUENCIES.includes(input.frequency)) {
    throw new InvalidRecurringItemError(`invalid frequency '${String(input.frequency)}'`);
  }
  const nextDate = calendarDate(String(input.nextDate));
  const [y, m, d] = parts(nextDate);
  const dayOfMonth = input.dayOfMonth ?? d;
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
    throw new InvalidRecurringItemError(`invalid day of month ${String(dayOfMonth)}`);
  }
  if ((input.frequency === 'monthly' || input.frequency === 'yearly') && onDay(y, m, dayOfMonth) !== nextDate) {
    throw new InvalidRecurringItemError(`next date ${nextDate} does not fall on day ${dayOfMonth} of its month`);
  }
  return {
    id: input.id,
    accountId: input.accountId,
    payee,
    amount: input.amount,
    ...(input.categoryId !== undefined && input.categoryId !== '' ? { categoryId: input.categoryId } : {}),
    frequency: input.frequency,
    nextDate,
    dayOfMonth,
  };
}

/**
 * The day of month to keep when the next date is set to `nextDate`: the
 * previous day while `nextDate` still falls on it (so the 31st survives a
 * 30 April next date), otherwise `nextDate`'s own day.
 */
export function scheduleDay(nextDate: CalendarDate, previousDay?: number): number {
  const [y, m, d] = parts(nextDate);
  return previousDay !== undefined && onDay(y, m, previousDay) === nextDate ? previousDay : d;
}

/** The date after `item.nextDate` on the item's schedule. */
export function followingDate(item: Pick<RecurringItem, 'frequency' | 'nextDate' | 'dayOfMonth'>): CalendarDate {
  const [y, m] = parts(item.nextDate);
  switch (item.frequency) {
    case 'weekly': return addDays(item.nextDate, 7);
    case 'fortnightly': return addDays(item.nextDate, 14);
    case 'monthly': return m === 12 ? onDay(y + 1, 1, item.dayOfMonth) : onDay(y, m + 1, item.dayOfMonth);
    case 'yearly': return onDay(y + 1, m, item.dayOfMonth);
  }
}

/** The item moved on one step: what confirming or skipping its next date leaves. */
export function advance(item: RecurringItem): RecurringItem {
  const nextDate = followingDate(item);
  const weekly = item.frequency === 'weekly' || item.frequency === 'fortnightly';
  return { ...item, nextDate, dayOfMonth: weekly ? parts(nextDate)[2] : item.dayOfMonth };
}

/** Every unconfirmed date from `item.nextDate` up to and including `end`. */
export function dueDatesThrough(item: RecurringItem, end: CalendarDate): CalendarDate[] {
  const dates: CalendarDate[] = [];
  for (let current = item; current.nextDate <= end; current = advance(current)) dates.push(current.nextDate);
  return dates;
}

export interface UpcomingBill {
  readonly item: RecurringItem;
  /** Unconfirmed dates through the end of the month, earliest first (missed ones included). */
  readonly dates: readonly CalendarDate[];
  /** The next date is today or earlier, so it can be confirmed or skipped. */
  readonly isDue: boolean;
  /** What these dates add up to, as a positive amount to pay. */
  readonly toPay: Money;
}

export interface UpcomingBills {
  /** Items with a date on or before the month's end, soonest first. */
  readonly bills: readonly UpcomingBill[];
  /** Items with nothing left this month, soonest first. */
  readonly later: readonly RecurringItem[];
  /** Every listed date's amount: what is still to pay this month. */
  readonly stillToPay: Money;
}

const bySchedule = (a: RecurringItem, b: RecurringItem): number =>
  a.nextDate !== b.nextDate ? (a.nextDate < b.nextDate ? -1 : 1) : a.payee !== b.payee ? (a.payee < b.payee ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** The bills still to pay in `today`'s month (missed earlier dates included), in `currency`. */
export function upcomingBills(items: readonly RecurringItem[], today: CalendarDate, currency: string): UpcomingBills {
  const end = monthEndDate(month(today.slice(0, 7)));
  const bills: UpcomingBill[] = [];
  const later: RecurringItem[] = [];
  let stillToPay = Money.zero(currency);
  for (const item of [...items].sort(bySchedule)) {
    const dates = dueDatesThrough(item, end);
    if (dates.length === 0) {
      later.push(item);
      continue;
    }
    let toPay = Money.zero(currency);
    for (let i = 0; i < dates.length; i++) toPay = toPay.minus(item.amount);
    stillToPay = stillToPay.plus(toPay);
    bills.push({ item, dates, isDue: item.nextDate <= today, toPay });
  }
  return { bills, later, stillToPay };
}
