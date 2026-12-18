/**
 * Money owed: who owes the person, and whom they owe.
 *
 * An owed item is a note, never a ledger fact: it changes no balance, budget or
 * net worth. When the money moves, the person marks the item settled, and may
 * link it to the transaction that carried the money (Money in for money owed to
 * them, a payment for money they owe). Amounts are exact positive `Money`; the
 * direction says which way it goes. Dates are timezone-free `YYYY-MM-DD`; a
 * reminder is a local wall-clock time `YYYY-MM-DDTHH:MM`, read in the phone's
 * own time zone when it is scheduled.
 */

import { calendarDate, type CalendarDate } from '../ledger/calendar-date';
import type { Money } from '../money/money';

export class InvalidOwedItemError extends Error {
  readonly code = 'invalid_owed_item';
  constructor(message: string) {
    super(message);
    this.name = 'InvalidOwedItemError';
  }
}

/** `owed_to_me`: the person is owed this money. `i_owe`: they owe it. */
export type OwedDirection = 'owed_to_me' | 'i_owe';
export const OWED_DIRECTIONS: readonly OwedDirection[] = ['owed_to_me', 'i_owe'];

export const OWED_PERSON_MAX = 80;
export const OWED_NOTE_MAX = 200;

/** A local reminder time, `YYYY-MM-DDTHH:MM` (24-hour clock). */
export type ReminderTime = string & { readonly __reminderTime: true };

const REMINDER_RE = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

/** Validate a reminder time: a real date and a 24-hour time to the minute. */
export function reminderTime(input: string): ReminderTime {
  const match = REMINDER_RE.exec(input);
  if (match === null) throw new InvalidOwedItemError(`invalid reminder time '${input}'`);
  try {
    calendarDate(match[1] ?? '');
  } catch {
    throw new InvalidOwedItemError(`invalid reminder date in '${input}'`);
  }
  return input as ReminderTime;
}

export interface OwedItem {
  readonly id: string;
  /** Who owes the money, or who is owed it. */
  readonly person: string;
  readonly direction: OwedDirection;
  /** Always positive; `direction` says which way it goes. */
  readonly amount: Money;
  readonly note?: string;
  /** The day the item was added. */
  readonly createdOn: CalendarDate;
  /** When to remind the person, if at all. */
  readonly remindAt?: ReminderTime;
  /** The day it was marked settled; absent while still open. */
  readonly settledOn?: CalendarDate;
  /** The transaction that carried the money, when the person linked one. Only with `settledOn`. */
  readonly settledTransactionId?: string;
}

export interface CreateOwedItemInput {
  readonly id: string;
  readonly person: string;
  readonly direction: OwedDirection;
  readonly amount: Money;
  readonly note?: string | null | undefined;
  readonly createdOn: string | CalendarDate;
  readonly remindAt?: string | null | undefined;
  readonly settledOn?: string | null | undefined;
  readonly settledTransactionId?: string | null | undefined;
}

const present = (value: string | null | undefined): value is string => value !== undefined && value !== null && value !== '';

/** Builds a validated {@link OwedItem}. Person and note are trimmed; an empty note is dropped. */
export function createOwedItem(input: CreateOwedItemInput): OwedItem {
  if (!input.id) throw new InvalidOwedItemError('an owed item requires a non-empty id');
  const person = input.person.trim();
  if (person === '') throw new InvalidOwedItemError('an owed item requires a person');
  if (person.length > OWED_PERSON_MAX) throw new InvalidOwedItemError(`a name can be at most ${OWED_PERSON_MAX} characters`);
  if (!OWED_DIRECTIONS.includes(input.direction)) throw new InvalidOwedItemError(`invalid direction '${String(input.direction)}'`);
  if (!input.amount.isPositive()) throw new InvalidOwedItemError('an owed amount must be more than zero');
  const note = (input.note ?? '').trim();
  if (note.length > OWED_NOTE_MAX) throw new InvalidOwedItemError(`a note can be at most ${OWED_NOTE_MAX} characters`);
  const createdOn = calendarDate(String(input.createdOn));
  const remindAt = present(input.remindAt) ? reminderTime(input.remindAt) : undefined;
  const settledOn = present(input.settledOn) ? calendarDate(input.settledOn) : undefined;
  if (present(input.settledTransactionId) && settledOn === undefined) {
    throw new InvalidOwedItemError('only a settled item can be linked to a transaction');
  }
  return {
    id: input.id,
    person,
    direction: input.direction,
    amount: input.amount,
    ...(note !== '' ? { note } : {}),
    createdOn,
    ...(remindAt !== undefined ? { remindAt } : {}),
    ...(settledOn !== undefined ? { settledOn } : {}),
    ...(present(input.settledTransactionId) ? { settledTransactionId: input.settledTransactionId } : {}),
  };
}

/** The item marked settled on `date`, linked to `transactionId` when given. */
export function settle(item: OwedItem, date: string, transactionId?: string): OwedItem {
  return createOwedItem({ ...item, settledOn: date, settledTransactionId: transactionId ?? null });
}

/** The item open again (Undo, or "Mark as not settled"). */
export function reopen(item: OwedItem): OwedItem {
  return createOwedItem({ ...item, settledOn: null, settledTransactionId: null });
}

/** Open first by reminder (soonest, none last), then by when added; settled newest first. */
export function compareOwed(a: OwedItem, b: OwedItem): number {
  const as = a.settledOn ?? '';
  const bs = b.settledOn ?? '';
  if ((as === '') !== (bs === '')) return as === '' ? -1 : 1;
  if (as !== bs) return as < bs ? 1 : -1;
  const ar = a.remindAt ?? '\uffff';
  const br = b.remindAt ?? '\uffff';
  if (ar !== br) return ar < br ? -1 : 1;
  if (a.createdOn !== b.createdOn) return a.createdOn < b.createdOn ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
