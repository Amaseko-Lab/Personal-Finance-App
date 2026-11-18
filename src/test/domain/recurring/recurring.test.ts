import { describe, expect, it } from 'vitest';
import { calendarDate } from '../../../domain/ledger/calendar-date';
import { Money } from '../../../domain/money/money';
import {
  InvalidRecurringItemError,
  advance,
  createRecurringItem,
  dueDatesThrough,
  followingDate,
  scheduleDay,
  upcomingBills,
  type CreateRecurringItemInput,
  type RecurringItem,
} from '../../../domain/recurring';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const base: CreateRecurringItemInput = {
  id: 'r1', accountId: 'chk', payee: 'Rent', amount: usd('-1500'), frequency: 'monthly', nextDate: '2026-01-31',
};
const item = (over: Partial<CreateRecurringItemInput> = {}): RecurringItem => createRecurringItem({ ...base, ...over });

/** The next `count` dates, starting with `nextDate`. */
function schedule(start: RecurringItem, count: number): string[] {
  const out: string[] = [];
  let current = start;
  for (let i = 0; i < count; i++) { out.push(current.nextDate); current = advance(current); }
  return out;
}

describe('createRecurringItem', () => {
  it('builds a bill and defaults the day to the next date', () => {
    const rent = item({ payee: '  Rent ', categoryId: 'housing' });
    expect(rent).toEqual({ id: 'r1', accountId: 'chk', payee: 'Rent', amount: usd('-1500'), categoryId: 'housing', frequency: 'monthly', nextDate: '2026-01-31', dayOfMonth: 31 });
    expect(Object.keys(item({ categoryId: '' }))).not.toContain('categoryId');
  });

  it('rejects anything that is not a valid bill', () => {
    expect(() => item({ id: '' })).toThrow(InvalidRecurringItemError);
    expect(() => item({ payee: '  ' })).toThrow(/payee/);
    expect(() => item({ amount: usd('0') })).toThrow(/money going out/);
    expect(() => item({ amount: usd('25') })).toThrow(/money going out/);
    expect(() => item({ frequency: 'daily' as never })).toThrow(/frequency/);
    expect(() => item({ nextDate: '2026-02-30' })).toThrow(/invalid calendar date/);
    expect(() => item({ dayOfMonth: 32 })).toThrow(/day of month/);
    expect(() => item({ nextDate: '2026-04-15', dayOfMonth: 20 })).toThrow(/does not fall on day 20/);
    // A short month's last day stands in for a later day.
    expect(item({ nextDate: '2026-04-30', dayOfMonth: 31 }).dayOfMonth).toBe(31);
    // Weekly items do not use the day.
    expect(item({ frequency: 'weekly', nextDate: '2026-04-15', dayOfMonth: 20 }).nextDate).toBe('2026-04-15');
  });
});

describe('schedules', () => {
  it('monthly keeps its day through shorter months', () => {
    expect(schedule(item(), 5)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
    expect(schedule(item({ nextDate: '2027-12-15' }), 2)).toEqual(['2027-12-15', '2028-01-15']);
    expect(schedule(item({ nextDate: '2028-01-30' }), 3)).toEqual(['2028-01-30', '2028-02-29', '2028-03-30']);
  });

  it('yearly moves 29 Feb to 28 Feb and back in leap years', () => {
    expect(schedule(item({ frequency: 'yearly', nextDate: '2028-02-29' }), 5)).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  });

  it('weekly and fortnightly step over month and year ends', () => {
    expect(schedule(item({ frequency: 'weekly', nextDate: '2026-12-24' }), 3)).toEqual(['2026-12-24', '2026-12-31', '2027-01-07']);
    expect(schedule(item({ frequency: 'fortnightly', nextDate: '2028-02-20' }), 3)).toEqual(['2028-02-20', '2028-03-05', '2028-03-19']);
    expect(advance(item({ frequency: 'weekly', nextDate: '2026-01-31' })).dayOfMonth).toBe(7);
  });

  it('followingDate does not change the item', () => {
    const rent = item();
    expect(followingDate(rent)).toBe('2026-02-28');
    expect(rent.nextDate).toBe('2026-01-31');
  });

  it('scheduleDay keeps the old day only while the new date falls on it', () => {
    expect(scheduleDay(calendarDate('2026-04-30'), 31)).toBe(31);
    expect(scheduleDay(calendarDate('2026-04-30'), 15)).toBe(30);
    expect(scheduleDay(calendarDate('2026-04-12'))).toBe(12);
  });

  it('dueDatesThrough lists missed and coming dates up to the end date', () => {
    const gym = item({ frequency: 'weekly', nextDate: '2026-10-27', amount: usd('-10') });
    expect(dueDatesThrough(gym, calendarDate('2026-11-30'))).toEqual(['2026-10-27', '2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24']);
    expect(dueDatesThrough(gym, calendarDate('2026-10-26'))).toEqual([]);
  });
});

describe('upcomingBills', () => {
  it('lists this month\'s bills soonest first with the exact total still to pay', () => {
    const rent = item({ id: 'rent', nextDate: '2026-11-01' });
    const gym = item({ id: 'gym', payee: 'Gym', frequency: 'weekly', nextDate: '2026-11-04', amount: usd('-10.33') });
    const phone = item({ id: 'phone', payee: 'Phone', nextDate: '2026-10-20', amount: usd('-45.10') });
    const insurance = item({ id: 'ins', payee: 'Insurance', frequency: 'yearly', nextDate: '2027-03-01', amount: usd('-600') });
    const result = upcomingBills([rent, gym, insurance, phone], calendarDate('2026-11-03'), 'USD');
    expect(result.bills.map((b) => [b.item.id, b.dates.length, b.isDue, b.toPay.toDecimalString()])).toEqual([
      ['phone', 2, true, '90.20'],
      ['rent', 1, true, '1500.00'],
      ['gym', 4, false, '41.32'],
    ]);
    expect(result.later.map((i) => i.id)).toEqual(['ins']);
    expect(result.stillToPay.toDecimalString()).toBe('1631.52');
    expect(result.stillToPay.currency).toBe('USD');
  });

  it('is empty with a zero total when nothing repeats', () => {
    const result = upcomingBills([], calendarDate('2026-11-03'), 'USD');
    expect(result.bills).toEqual([]);
    expect(result.stillToPay.isZero()).toBe(true);
  });
});
