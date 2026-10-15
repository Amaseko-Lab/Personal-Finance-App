import { describe, expect, it } from 'vitest';
import { Money } from '../../domain/money/money';
import { month } from '../../domain/budget/month';
import { calendarDate } from '../../domain/ledger/calendar-date';
import {
  spendingDirectionOf,
  type CategorySeries,
  type CategorySeriesItem,
  type MonthlySpendingSeries,
} from '../../viz/models';
import {
  barGeometry,
  categorySeriesTable,
  monthlySpendingTable,
  spendingDirectionText,
} from '../../viz/selectors';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

function item(id: string, label: string, value: string, archived = false): CategorySeriesItem {
  const money = usd(value);
  return {
    id: `category:${id}`,
    categoryId: id,
    label,
    archived,
    value: money,
    direction: spendingDirectionOf(money),
  };
}

describe('spendingDirectionOf', () => {
  it('classifies by exact sign', () => {
    expect(spendingDirectionOf(usd('0.01'))).toBe('charge');
    expect(spendingDirectionOf(usd('-0.01'))).toBe('net-refund');
    expect(spendingDirectionOf(usd('0.00'))).toBe('zero');
    expect(spendingDirectionText('charge')).toBe('Spending');
    expect(spendingDirectionText('net-refund')).toBe('Refund');
  });
});

describe('barGeometry', () => {
  it('draws charges from an explicit zero baseline and carries the exact values', () => {
    const a = usd('275.00');
    const b = usd('55.00');
    const geometry = barGeometry([{ id: 'a', value: a }, { id: 'b', value: b }]);
    expect(geometry.zero).toBe(0);
    expect(geometry.hasNegative).toBe(false);
    expect(geometry.bars[0]).toMatchObject({ id: 'a', start: 0, end: 1 });
    expect(geometry.bars[0]!.value).toBe(a);
    expect(geometry.bars[1]!.end).toBeCloseTo(0.2, 10);
  });

  it('extends a net refund to the other side of the baseline, never hiding it', () => {
    const geometry = barGeometry([
      { id: 'charge', value: usd('300.00') },
      { id: 'refund', value: usd('-100.00') },
    ]);
    expect(geometry.hasNegative).toBe(true);
    expect(geometry.zero).toBeCloseTo(0.25, 10);
    expect(geometry.bars[0]).toMatchObject({ start: 0.25, end: 1 });
    expect(geometry.bars[1]).toMatchObject({ start: 0, end: 0.25 });
  });

  it('returns zero-length bars for empty and all-zero input', () => {
    expect(barGeometry([])).toEqual({ bars: [], zero: 0, hasNegative: false });
    const zero = barGeometry([{ id: 'z', value: usd('0.00') }]);
    expect(zero.bars[0]).toMatchObject({ start: 0, end: 0 });
  });

  it('stays finite for signed-64-bit scale values', () => {
    const huge = Money.fromMinorUnits(2n ** 63n - 1n, 'USD');
    const geometry = barGeometry([{ id: 'h', value: huge }, { id: 'n', value: usd('-1.00') }]);
    for (const bar of geometry.bars) {
      expect(Number.isFinite(bar.start)).toBe(true);
      expect(Number.isFinite(bar.end)).toBe(true);
    }
    expect(geometry.bars[0]!.value).toBe(huge);
  });
});

describe('categorySeriesTable', () => {
  const series: CategorySeries = {
    id: 'category-mix-2026-08',
    label: 'Spending by category',
    unit: 'money',
    currency: 'USD',
    month: month('2026-08'),
    period: { from: calendarDate('2026-08-01'), to: calendarDate('2026-08-31') },
    items: [item('travel', 'Travel', '275.00', true), item('electronics', 'Electronics', '-49.99')],
    // Deliberately NOT the sum of the items: the table must not compute a total.
    total: usd('1.00'),
  };

  it('maps each item verbatim (identity pass-through, no derived money)', () => {
    const table = categorySeriesTable(series);
    expect(table.caption).toBe('Net spending by category, 2026-08-01 to 2026-08-31 (USD)');
    expect(table.rows.map((row) => row.cells.map((cell) => cell.text))).toEqual([
      ['Travel (archived)', '$275.00', 'Spending'],
      ['Electronics', '−$49.99', 'Refund'],
    ]);
    expect(table.rows[0]!.cells[1]!.money).toBe(series.items[0]!.value);
    expect(table.rows[1]!.cells[1]!.money).toBe(series.items[1]!.value);
    expect(table.rows).toHaveLength(2);
  });

  it('is honestly empty for a month with no cleared expenses', () => {
    const table = categorySeriesTable({ ...series, items: [], total: usd('0.00') });
    expect(table.rows).toEqual([]);
    expect(table.emptyMessage).toBe('No cleared expenses in this month.');
  });
});

describe('monthlySpendingTable', () => {
  it('maps every period verbatim, including honest zero months', () => {
    const aug = usd('731.11');
    const series: MonthlySpendingSeries = {
      id: 'monthly-spending',
      label: 'Net spending by month',
      unit: 'money',
      currency: 'USD',
      periods: [
        { id: 'spend-2026-07', month: month('2026-07'), label: 'Jul 2026', netSpending: usd('0.00'), direction: 'zero', sourcePeriod: { from: calendarDate('2026-07-01'), to: calendarDate('2026-07-31') } },
        { id: 'spend-2026-08', month: month('2026-08'), label: 'Aug 2026', netSpending: aug, direction: 'charge', sourcePeriod: { from: calendarDate('2026-08-01'), to: calendarDate('2026-08-31') } },
      ],
    };
    const table = monthlySpendingTable(series);
    expect(table.caption).toBe('Net spending by month, 2026-07 to 2026-08 (USD)');
    expect(table.rows.map((row) => row.cells.map((cell) => cell.text))).toEqual([
      ['Jul 2026', '$0.00', 'No net spending'],
      ['Aug 2026', '$731.11', 'Spending'],
    ]);
    expect(table.rows[1]!.cells[1]!.money).toBe(aug);
  });
});
