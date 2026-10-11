// Stage 10 slice B — renderer-neutral selectors/geometry, exact-money semantics.
import { describe, it, expect } from 'vitest';
import { Money } from '../../domain/money/money';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { toneOf, type MoneyTimeSeries, type MoneyTimeSeriesPoint, type MonthlyFlowSeries } from '../../viz/models';
import { lineChartGeometry, netWorthTable, monthlyFlowTable, stepPointIndex } from '../../viz/selectors';
import { exactSignedCellText, shortAxisMoneyLabel, MINUS_SIGN } from '../../viz/format';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

function point(id: string, date: string, value: string, change = '0.00'): MoneyTimeSeriesPoint {
  const m = usd(value);
  return {
    id,
    date: calendarDate(date),
    label: id,
    value: m,
    change: usd(change),
    sourcePeriod: { from: calendarDate(date), to: calendarDate(date) },
    tone: toneOf(m),
  };
}

function series(points: readonly MoneyTimeSeriesPoint[]): MoneyTimeSeries {
  return { id: 'nw', label: 'Net worth', unit: 'money', currency: 'USD', points };
}

function flowSeries(): MonthlyFlowSeries {
  const mk = (id: string, month: string, income: string, spending: string, net: string): MonthlyFlowSeries['periods'][0] => {
    const incomeM = usd(income);
    const spendingM = usd(spending);
    const netM = usd(net);
    return {
      id,
      month: month as MonthlyFlowSeries['periods'][0]['month'],
      label: month,
      income: incomeM,
      spending: spendingM,
      net: netM,
      sourcePeriod: { from: calendarDate(`${month}-01` as string), to: calendarDate(`${month}-28` as string) },
      netTone: toneOf(netM),
    };
  };
  return {
    id: 'flow',
    label: 'Ordinary monthly flow',
    unit: 'money',
    currency: 'USD',
    periods: [
      mk('2026-01', '2026-01', '4000.00', '2800.50', '1199.50'),
      mk('2026-02', '2026-02', '3800.25', '4200.00', '-399.75'),
    ],
  };
}

describe('netWorthTable — exact values (BigInt hand-checked)', () => {
  // The series carries the application-supplied exact change per point; the
  // visualization layer maps it and never derives it (see the pass-through test).
  const table = netWorthTable(
    series([
      point('a', '2026-01-01', '1000.00', '0.00'),
      point('b', '2026-02-01', '950.50', '-49.50'),
      point('c', '2026-03-01', '1200.75', '250.25'),
    ]),
  );

  it('names the exact range and currency in the caption', () => {
    expect(table.caption).toBe('Net worth from 2026-01-01 to 2026-03-01 (USD)');
    expect(table.columns.map((c) => ({ id: c.id, numeric: c.numeric }))).toEqual([
      { id: 'date', numeric: false },
      { id: 'net-worth', numeric: true },
      { id: 'change', numeric: true },
    ]);
  });

  it('keeps the exact point value and the supplied change in each cell', () => {
    expect(table.rows).toHaveLength(3);
    expect(table.rows[0]!.cells[1]!.money!.minorUnits).toBe(100000n);
    // A zero change is shown as an exact $0.00 value — never an em dash, which
    // would be an implicit claim that the movement is unknown.
    expect(table.rows[0]!.cells[2]!.money!.minorUnits).toBe(0n);
    // Row 1 — the supplied exact change (950.50 - 1000.00 = -49.50).
    expect(table.rows[1]!.cells[1]!.money!.minorUnits).toBe(95050n);
    expect(table.rows[1]!.cells[2]!.money!.minorUnits).toBe(-4950n);
    expect(table.rows[1]!.cells[2]!.text).toBe(`${MINUS_SIGN}$49.50`);
    // Row 2 — the supplied exact change (1200.75 - 950.50 = +250.25).
    expect(table.rows[2]!.cells[2]!.money!.minorUnits).toBe(25025n);
    expect(table.rows[2]!.cells[2]!.text).toBe('+$250.25');
  });

  it('never derives the change column — the application-supplied exact value passes through untouched', () => {
    const first = point('a', '2026-01-01', '1000.00', '123.45');
    const second = point('b', '2026-02-01', '950.50', '-49.50');
    const passthrough = netWorthTable(series([first, second]));
    // Object identity, not merely equality: the viz layer may neither recompute
    // nor reconstruct the value. A 950.50 - 1000.00 derivation would read
    // -49.50 on the second row and have nothing at all for the first.
    expect(passthrough.rows[0]!.cells[2]!.money).toBe(first.change);
    expect(passthrough.rows[1]!.cells[2]!.money).toBe(second.change);
    expect(passthrough.rows[0]!.cells[2]!.money!.minorUnits).toBe(12345n);
    expect(passthrough.rows[0]!.cells[2]!.text).toBe('+$123.45');
  });

  it('drives row id and tone from the point', () => {
    expect(table.rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    // Point b is 950.50 (>0) so its row tone is positive; the negative sign
    // lives in the *change* column, not the point tone.
    expect(table.rows[1]!.tone).toBe('positive');
  });
});

describe('monthlyFlowTable — exact values', () => {
  const table = monthlyFlowTable(flowSeries());

  it('carries the exact Money in every money cell', () => {
    expect(table.caption).toBe('Ordinary monthly flow from 2026-01 to 2026-02 (USD)');
    const income = table.rows[0]!.cells[1]!.money!;
    const spending = table.rows[0]!.cells[2]!.money!;
    const net = table.rows[0]!.cells[3]!.money!;
    expect(income.minorUnits).toBe(400000n);
    expect(spending.minorUnits).toBe(280050n);
    expect(net.minorUnits).toBe(119950n);
    // The signed net of the second month renders the explicit minus glyph.
    expect(table.rows[1]!.cells[3]!.text).toBe(`${MINUS_SIGN}$399.75`);
  });

  it('marks all three money columns numeric', () => {
    expect(table.columns.map((c) => c.numeric)).toEqual([false, true, true, true]);
  });
});

describe('empty series — honest, no fabricated zero rows', () => {
  it('netWorthTable returns rows [] with a truthful emptyMessage', () => {
    const t = netWorthTable(series([]));
    expect(t.rows).toEqual([]);
    expect(t.emptyMessage.length).toBeGreaterThan(0);
  });

  it('monthlyFlowTable returns rows [] for an empty flow', () => {
    const t = monthlyFlowTable({ id: 'f', label: 'f', unit: 'money', currency: 'USD', periods: [] });
    expect(t.rows).toEqual([]);
    expect(t.emptyMessage.length).toBeGreaterThan(0);
  });
});

describe('lineChartGeometry — ordering, scale and zero baseline', () => {
  const g = lineChartGeometry(series([point('a', '2026-01-01', '-50.00'), point('b', '2026-02-01', '100.00'), point('c', '2026-03-01', '300.00')]), {
    width: 200,
    height: 120,
    padding: 20,
  });

  it('orders points left-to-right monotonically', () => {
    expect(g.points.map((p) => p.x)).toEqual([20, 100, 180]);
    expect(g.points[0]!.x).toBeLessThan(g.points[1]!.x);
    expect(g.points[1]!.x).toBeLessThan(g.points[2]!.x);
  });

  it('maps higher exact values to smaller y (SVG y grows downward)', () => {
    expect(g.points[0]!.y).toBeGreaterThan(g.points[1]!.y);
    expect(g.points[1]!.y).toBeGreaterThan(g.points[2]!.y);
  });

  it('flags negatives and sits the zero baseline between min and max', () => {
    expect(g.hasNegative).toBe(true);
    expect(g.hasPositive).toBe(true);
    expect(g.minValue.minorUnits).toBe(-5000n);
    expect(g.maxValue.minorUnits).toBe(30000n);
    expect(g.minValue.isLessThan(Money.zero('USD'))).toBe(true);
    expect(g.zeroY).toBeGreaterThan(g.points[2]!.y); // above the max point
    expect(g.zeroY).toBeLessThan(g.points[0]!.y); // below the min (negative) point
  });

  it('builds a real path with leading Move command', () => {
    expect(g.path).toMatch(/^M/);
    expect(g.path).toContain('L');
  });
});

describe('lineChartGeometry — never mutates the exact values it receives', () => {
  const src = series([point('a', '2026-01-01', '12345678.90'), point('b', '2026-02-01', '-42.18')]);
  const g = lineChartGeometry(src);

  it('carries back the identical Money objects', () => {
    expect(g.points[0]!.value).toBe(src.points[0]!.value);
    expect(g.points[1]!.value).toBe(src.points[1]!.value);
    expect(g.points[0]!.value.minorUnits).toBe(1234567890n);
    expect(g.points[1]!.value.minorUnits).toBe(-4218n);
  });
});

describe('lineChartGeometry — degenerate series', () => {
  it('handles an empty series without a fake flat line', () => {
    const g = lineChartGeometry(series([]));
    expect(g.points).toEqual([]);
    expect(g.path).toBe('');
    expect(g.hasNegative).toBe(false);
    expect(g.hasPositive).toBe(false);
  });

  it('single point: no polyline, one centered point', () => {
    const g = lineChartGeometry(series([point('a', '2026-01-01', '5.00')]), { width: 200, height: 100 });
    expect(g.points).toHaveLength(1);
    expect(g.points[0]!.x).toBeCloseTo(100, 6);
    expect(g.path).toBe('');
  });

  it('all-zero series: has neither sign, zero baseline present', () => {
    const g = lineChartGeometry(series([point('a', '2026-01-01', '0.00'), point('b', '2026-02-01', '0.00')]), { width: 200, height: 100 });
    expect(g.hasNegative).toBe(false);
    expect(g.hasPositive).toBe(false);
    expect(g.minValue.isZero()).toBe(true);
    for (const p of g.points) {
      expect(p.y).toBeCloseTo(g.zeroY, 6);
    }
  });
});

describe('stepPointIndex — keyboard stepping with clamping', () => {
  it('steps forward and backward and clamps at both ends', () => {
    expect(stepPointIndex(5, 0, 1)).toBe(1);
    expect(stepPointIndex(5, 4, 1)).toBe(4); // clamped at last
    expect(stepPointIndex(5, 4, -1)).toBe(3);
    expect(stepPointIndex(5, 0, -1)).toBe(0); // clamped at first
  });

  it('Home/End via a large delta land on the extremes', () => {
    expect(stepPointIndex(5, 2, -5)).toBe(0);
    expect(stepPointIndex(5, 2, 5)).toBe(4);
  });

  it('moving right with no prior selection selects the first point', () => {
    expect(stepPointIndex(5, -1, 1)).toBe(0);
  });

  it('returns -1 for an empty series', () => {
    expect(stepPointIndex(0, 0, 1)).toBe(-1);
  });
});

describe('format — display labels', () => {
  it('exactSignedCellText renders the explicit minus glyph and optional plus', () => {
    expect(exactSignedCellText(usd('-42.18'))).toBe(`${MINUS_SIGN}$42.18`);
    expect(exactSignedCellText(usd('12.00'))).toBe('$12.00');
    expect(exactSignedCellText(usd('12.00'), { showPlus: true })).toBe('+$12.00');
  });

  it('short axis labels are display-only and never replace the exact value', () => {
    expect(shortAxisMoneyLabel(usd('1250000.00'))).toMatch(/M/);
    expect(shortAxisMoneyLabel(usd('-2300.00')).startsWith(MINUS_SIGN)).toBe(true);
    // The exact decimal is still available independently.
    expect(usd('1250000.00').toDecimalString()).toBe('1250000.00');
  });

  it('short axis labels use the ledger currency symbol', () => {
    const m = (v: string, c: 'USD' | 'EUR' | 'GBP') => Money.fromDecimalString(v, c);
    expect(shortAxisMoneyLabel(m('1200.00', 'USD'))).toBe('$1.2K');
    expect(shortAxisMoneyLabel(m('1200.00', 'EUR'))).toBe('€1.2K');
    expect(shortAxisMoneyLabel(m('1200.00', 'GBP'))).toBe('£1.2K');
    expect(shortAxisMoneyLabel(m('-2500000.00', 'EUR'))).toBe(`${MINUS_SIGN}€2.5M`);
    expect(shortAxisMoneyLabel(m('-350000.00', 'GBP'))).toBe(`${MINUS_SIGN}£350K`);
    // Below one thousand the exact text is kept, in the right currency.
    expect(shortAxisMoneyLabel(m('42.50', 'GBP'))).toBe('£42.50');
  });
});