/**
 * Renderer-neutral selectors: pure mappings from the frozen chart models to
 * presentation/table models, plus the geometry adapter.
 *
 * Rules honoured here:
 *
 *   - **No money recalculation.** These are pure *mappings*: the table models
 *     are built from the authoritative `MoneyTimeSeries` / `MonthlyFlowSeries`
 *     and every financial cell (`value`, `change`, `income`, `spending`, `net`)
 *     is the exact `Money` the application read model supplied. Nothing here
 *     adds, subtracts, rounds or otherwise derives a financial value.
 *   - **Exactness is preserved.** The geometry adapters (`lineChartGeometry`,
 *     `barGeometry`, `groupedBarGeometry`, `compositionGeometry` and
 *     `multiLineGeometry`) are the *only* places a `Money` becomes a `number`,
 *     and they do so purely for coordinates. The exact `Money` rides along in
 *     every point/bar (and as `minValue`/`maxValue`) so a renderer never has
 *     to recover a value from geometry.
 *   - **Honesty.** Empty series yield `rows: []` and a truthful `emptyMessage`
 *     — never a fabricated zero row — and a geometry with no path.
 *   - **Zero baseline always present.** Even all-positive series carry an
 *     exact zero baseline so negatives are never hidden.
 */
import { Money } from '../domain/money/money';
import {
  toneOf,
  type CategorySeries,
  type ChartTableModel,
  type ChartTableColumn,
  type ChartTableRow,
  type MoneyTimeSeries,
  type MonthlyFlowSeries,
  type MonthlySpendingSeries,
  type SeriesTone,
  type SpendingDirection,
} from './models';
import { exactSignedCellText } from './format';

/** One keyboard-focusable point, with its exact value and its geometry. */
export interface ChartPointGeometry {
  readonly id: string;
  readonly label: string;
  /** Exact authoritative value — never derived from the geometry numbers. */
  readonly value: Money;
  readonly tone: SeriesTone;
  readonly x: number;
  readonly y: number;
}

/** Renderer-only geometry. Numbers here are for SVG coordinates and nothing else. */
export interface LineChartGeometry {
  readonly width: number;
  readonly height: number;
  readonly points: readonly ChartPointGeometry[];
  /** SVG path `d` for the series polyline, or '' when there are no points. */
  readonly path: string;
  /** y coordinate of the exact zero baseline (always present, even for all-positive data). */
  readonly zeroY: number;
  /** Exact min/max of the series, for the axis labels. */
  readonly minValue: Money;
  readonly maxValue: Money;
  readonly hasNegative: boolean;
  readonly hasPositive: boolean;
}

export interface LineChartGeometryOptions {
  readonly width?: number;
  readonly height?: number;
  readonly padding?: number;
}

const DEFAULT_WIDTH = 640;
const DEFAULT_HEIGHT = 260;
const DEFAULT_PADDING = 24;

/** Snaps a coordinate to a small rounding grid so path text stays readable. */
function snap(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Builds SVG geometry from an exact series. One of the two geometry adapters
 * (with {@link barGeometry}) — the only places `Money` becomes a
 * `number` — and it does so for coordinates/scales only, never for
 * aggregation, comparison, rounding, or a displayed value.
 *
 * The vertical domain always spans zero (never lower/hides negatives), so
 * `zeroY` is a real baseline that separates negative from positive points.
 * For an all-zero series the domain is a symmetric `[-1, 1]` minor-unit window
 * purely so the single value renders centered on the plot.
 */
export function lineChartGeometry(
  series: MoneyTimeSeries,
  options?: LineChartGeometryOptions,
): LineChartGeometry {
  const width = options?.width ?? DEFAULT_WIDTH;
  const height = options?.height ?? DEFAULT_HEIGHT;
  const padding = options?.padding ?? DEFAULT_PADDING;
  const plotWidth = Math.max(1, width - 2 * padding);
  const plotHeight = Math.max(1, height - 2 * padding);
  const points = series.points;

  if (points.length === 0) {
    return {
      width,
      height,
      points: [],
      path: '',
      zeroY: padding + plotHeight,
      minValue: Money.zero(series.currency),
      maxValue: Money.zero(series.currency),
      hasNegative: false,
      hasPositive: false,
    };
  }

  // Exact min/max via integer comparison — never via floats.
  let minValue = points[0]!.value;
  let maxValue = points[0]!.value;
  for (const candidate of points) {
    if (candidate.value.minorUnits < minValue.minorUnits) minValue = candidate.value;
    if (candidate.value.minorUnits > maxValue.minorUnits) maxValue = candidate.value;
  }

  const allZero = minValue.isZero() && maxValue.isZero();
  // Domain always contains zero; for all-zero use a tiny symmetric window.
  const domainLow = allZero ? -1 : Math.min(0, Number(minValue.minorUnits));
  const domainHigh = allZero ? 1 : Math.max(0, Number(maxValue.minorUnits));
  const span = domainHigh - domainLow;
  const scale = span === 0 ? 1 : plotHeight / span;

  const yFor = (minorUnits: bigint): number => padding + (domainHigh - Number(minorUnits)) * scale;

  const geometryPoints = points.map((p, index) => {
    const x = points.length === 1 ? width / 2 : padding + (plotWidth * index) / (points.length - 1);
    return {
      id: p.id,
      label: p.label,
      value: p.value,
      tone: p.tone,
      x,
      y: yFor(p.value.minorUnits),
    };
  });

  const path = geometryPoints.length < 2
    ? ''
    : geometryPoints
      .map((gp, index) => `${index === 0 ? 'M' : 'L'}${snap(gp.x)},${snap(gp.y)}`)
      .join(' ');

  const hasNegative = points.some((p) => p.value.isNegative());
  const hasPositive = points.some((p) => p.value.isPositive());

  return {
    width,
    height,
    points: geometryPoints,
    path,
    zeroY: yFor(0n),
    minValue,
    maxValue,
    hasNegative,
    hasPositive,
  };
}

/** Caption for a time-series table naming the exact range and currency. */
function rangeCaption(kind: string, series: { readonly currency: string }, startDate: string | null, endDate: string | null): string {
  const currency = `(${series.currency})`;
  if (startDate === null || endDate === null) {
    return `${kind} ${currency}`;
  }
  return `${kind} from ${startDate} to ${endDate} ${currency}`;
}

const EMPTY_NET_WORTH = 'No net-worth data for this range yet.';
const EMPTY_FLOW = 'No monthly flow data for this range yet.';

const NET_WORTH_COLUMNS: readonly ChartTableColumn[] = [
  { id: 'date', label: 'Date', numeric: false },
  { id: 'net-worth', label: 'Net worth', numeric: true },
  { id: 'change', label: 'Change', numeric: true },
];

/**
 * The exact accessible table equivalent of the net-worth line chart.
 *
 * Column 2 is the net worth at each point (exact); column 3 is the point's own
 * `change` — the exact movement during that point's `sourcePeriod`, supplied by
 * the authoritative application read model. This layer performs **no** money
 * arithmetic: it maps the exact values it is given, so a displayed or announced
 * value can never be a re-derivation. Every numeric cell carries both `text`
 * (exact) and `money` (the exact `Money`) so a test can assert the table and the
 * chart hold the identical value.
 */
export function netWorthTable(series: MoneyTimeSeries): ChartTableModel {
  if (series.points.length === 0) {
    return {
      caption: rangeCaption('Net worth', series, null, null),
      columns: NET_WORTH_COLUMNS,
      rows: [],
      emptyMessage: EMPTY_NET_WORTH,
    };
  }

  const rows: readonly ChartTableRow[] = series.points.map((point) => ({
    id: point.id,
    label: point.label,
    tone: point.tone,
    cells: [
      { text: point.label },
      { text: exactSignedCellText(point.value), money: point.value, tone: point.tone },
      {
        text: exactSignedCellText(point.change, { showPlus: true }),
        money: point.change,
        tone: toneOf(point.change),
      },
    ],
  }));

  return {
    caption: rangeCaption('Net worth', series, series.points[0]!.date, series.points[series.points.length - 1]!.date),
    columns: NET_WORTH_COLUMNS,
    rows,
    emptyMessage: EMPTY_NET_WORTH,
  };
}

const FLOW_COLUMNS: readonly ChartTableColumn[] = [
  { id: 'month', label: 'Month', numeric: false },
  { id: 'income', label: 'Income', numeric: true },
  { id: 'spending', label: 'Spending', numeric: true },
  { id: 'net', label: 'Net', numeric: true },
];

/**
 * The exact accessible table equivalent of the monthly ordinary-flow series.
 * Uses the model's own `income`, `spending` and signed `net` directly — no
 * derived totals are invented here.
 */
export function monthlyFlowTable(series: MonthlyFlowSeries): ChartTableModel {
  if (series.periods.length === 0) {
    return {
      caption: rangeCaption('Ordinary monthly flow', series, null, null),
      columns: FLOW_COLUMNS,
      rows: [],
      emptyMessage: EMPTY_FLOW,
    };
  }

  const rows: readonly ChartTableRow[] = series.periods.map((period) => ({
    id: period.id,
    label: period.label,
    tone: period.netTone,
    cells: [
      { text: period.label },
      { text: exactSignedCellText(period.income), money: period.income, tone: toneOf(period.income) },
      { text: exactSignedCellText(period.spending), money: period.spending, tone: toneOf(period.spending) },
      { text: exactSignedCellText(period.net, { showPlus: true }), money: period.net, tone: period.netTone },
    ],
  }));

  return {
    caption: rangeCaption(
      'Ordinary monthly flow',
      series,
      series.periods[0]!.month,
      series.periods[series.periods.length - 1]!.month,
    ),
    columns: FLOW_COLUMNS,
    rows,
    emptyMessage: EMPTY_FLOW,
  };
}

/**
 * Index of the point nearest a keyboard step, clamped into range; -1 for an
 * empty series. Handling `current = -1` (nothing yet selected) as "before the
 * first point" means a first Right/Home press selects point 0 naturally.
 */
export function stepPointIndex(count: number, current: number, delta: number): number {
  if (count <= 0) {
    return -1;
  }
  const next = current + delta;
  return next < 0 ? 0 : next > count - 1 ? count - 1 : next;
}

// --- Stage 14: spending reports ------------------------------------------------

/** One bar's geometry. `start`/`end` are fractions of the plot (0..1), coordinates only. */
export interface BarGeometryItem {
  readonly id: string;
  /** Exact authoritative value — never derived from the geometry numbers. */
  readonly value: Money;
  /** Plot fraction where the bar begins (the lower of the zero line and the value). */
  readonly start: number;
  /** Plot fraction where the bar ends (the higher of the zero line and the value). */
  readonly end: number;
}

export interface BarGeometry {
  readonly bars: readonly BarGeometryItem[];
  /** Plot fraction of the exact zero baseline (always present). */
  readonly zero: number;
  readonly hasNegative: boolean;
}

/**
 * Bar geometry for exact values. With {@link lineChartGeometry}, one of the
 * only two places a `Money` becomes a `number` — purely for bar positions,
 * never for aggregation, comparison or display. The domain always spans zero, so
 * negative values (net refunds) extend to the opposite side of an explicit
 * baseline and are never clipped or hidden. Empty or all-zero input yields
 * zero-length bars on a baseline at 0; never a fabricated magnitude.
 */
export function barGeometry(
  items: readonly { readonly id: string; readonly value: Money }[],
): BarGeometry {
  let min = 0n;
  let max = 0n;
  for (const item of items) {
    if (item.value.minorUnits < min) min = item.value.minorUnits;
    if (item.value.minorUnits > max) max = item.value.minorUnits;
  }
  const hasNegative = min < 0n;
  if (min === 0n && max === 0n) {
    return {
      bars: items.map((item) => ({ id: item.id, value: item.value, start: 0, end: 0 })),
      zero: 0,
      hasNegative: false,
    };
  }
  const low = Number(min);
  const span = Number(max) - low;
  const at = (minorUnits: bigint): number => (Number(minorUnits) - low) / span;
  const zero = at(0n);
  return {
    bars: items.map((item) => {
      const position = at(item.value.minorUnits);
      return {
        id: item.id,
        value: item.value,
        start: Math.min(zero, position),
        end: Math.max(zero, position),
      };
    }),
    zero,
    hasNegative,
  };
}

/** Visible, non-colour word for a net-spending direction. */
export function spendingDirectionText(direction: SpendingDirection): string {
  return direction === 'charge' ? 'Charge' : direction === 'net-refund' ? 'Net refund' : 'No net spending';
}

const toneForDirection = (direction: SpendingDirection): SeriesTone =>
  direction === 'net-refund' ? 'positive' : 'neutral';

const CATEGORY_COLUMNS: readonly ChartTableColumn[] = [
  { id: 'category', label: 'Category', numeric: false },
  { id: 'net-spending', label: 'Net spending', numeric: true },
  { id: 'direction', label: 'Type', numeric: false },
];

/**
 * The exact table equivalent of a month's category mix. Pure mapping: each row
 * carries the item's own `Money`; no total or share is computed here.
 */
export function categorySeriesTable(series: CategorySeries): ChartTableModel {
  return {
    caption: `Net spending by category, ${series.period.from} to ${series.period.to} (${series.currency})`,
    columns: CATEGORY_COLUMNS,
    rows: series.items.map((item) => ({
      id: item.id,
      label: item.label,
      tone: toneForDirection(item.direction),
      cells: [
        { text: item.archived ? `${item.label} (archived)` : item.label },
        { text: exactSignedCellText(item.value), money: item.value, tone: toneForDirection(item.direction) },
        { text: spendingDirectionText(item.direction) },
      ],
    })),
    emptyMessage: 'No cleared expenses in this month.',
  };
}

const SPENDING_COLUMNS: readonly ChartTableColumn[] = [
  { id: 'month', label: 'Month', numeric: false },
  { id: 'net-spending', label: 'Net spending', numeric: true },
  { id: 'direction', label: 'Type', numeric: false },
];

/** The exact table equivalent of the monthly net-spending series. Pure mapping. */
export function monthlySpendingTable(series: MonthlySpendingSeries): ChartTableModel {
  const first = series.periods[0];
  const last = series.periods[series.periods.length - 1];
  return {
    caption: first === undefined || last === undefined
      ? `Net spending by month (${series.currency})`
      : `Net spending by month, ${first.month} to ${last.month} (${series.currency})`,
    columns: SPENDING_COLUMNS,
    rows: series.periods.map((period) => ({
      id: period.id,
      label: period.label,
      tone: toneForDirection(period.direction),
      cells: [
        { text: period.label },
        { text: exactSignedCellText(period.netSpending), money: period.netSpending, tone: toneForDirection(period.direction) },
        { text: spendingDirectionText(period.direction) },
      ],
    })),
    emptyMessage: 'No months in this range.',
  };
}

// --- Roadmap Stage 14: grouped columns and composition ------------------------

/** One column inside a group. `start`/`end` are plot fractions (0..1), coordinates only. */
export interface GroupedBarItem {
  readonly seriesIndex: number;
  /** Exact authoritative value — never derived from the geometry numbers. */
  readonly value: Money;
  readonly start: number;
  readonly end: number;
}

export interface GroupedBarGroup {
  readonly id: string;
  readonly bars: readonly GroupedBarItem[];
}

export interface GroupedBarGeometry {
  readonly groups: readonly GroupedBarGroup[];
  /** Plot fraction of the exact zero baseline. */
  readonly zero: number;
  /** Exact extremes of the shared scale (always spanning zero), for axis ticks. */
  readonly minValue: Money;
  readonly maxValue: Money;
}

/**
 * Geometry for grouped columns (e.g. income beside spending per month) on ONE
 * shared scale that always spans zero. Like {@link barGeometry}, a `Money`
 * becomes a `number` here only for positions; the exact value rides along.
 */
export function groupedBarGeometry(
  groups: readonly { readonly id: string; readonly values: readonly Money[] }[],
  currency: string,
): GroupedBarGeometry {
  let min = 0n;
  let max = 0n;
  for (const group of groups) {
    for (const value of group.values) {
      if (value.minorUnits < min) min = value.minorUnits;
      if (value.minorUnits > max) max = value.minorUnits;
    }
  }
  const minValue = Money.fromMinorUnits(min, currency);
  const maxValue = Money.fromMinorUnits(max, currency);
  if (min === 0n && max === 0n) {
    return {
      groups: groups.map((group) => ({
        id: group.id,
        bars: group.values.map((value, seriesIndex) => ({ seriesIndex, value, start: 0, end: 0 })),
      })),
      zero: 0,
      minValue,
      maxValue,
    };
  }
  const low = Number(min);
  const span = Number(max) - low;
  const at = (minorUnits: bigint): number => (Number(minorUnits) - low) / span;
  const zero = at(0n);
  return {
    groups: groups.map((group) => ({
      id: group.id,
      bars: group.values.map((value, seriesIndex) => {
        const position = at(value.minorUnits);
        return { seriesIndex, value, start: Math.min(zero, position), end: Math.max(zero, position) };
      }),
    })),
    zero,
    minValue,
    maxValue,
  };
}

/** One segment of a composition bar. `start`/`end` are fractions of the bar (0..1). */
export interface CompositionSegment {
  readonly id: string;
  readonly value: Money;
  readonly start: number;
  readonly end: number;
}

export interface CompositionGeometry {
  readonly segments: readonly CompositionSegment[];
  /** Items with a zero or negative value cannot be a share of a whole; they are listed here, never drawn. */
  readonly excluded: readonly string[];
}

/**
 * Geometry for a 100 % composition bar. Only strictly positive values can be a
 * share of a whole; zero and negative items (a net refund) are excluded from
 * the drawing and reported so the caller can say so in words. Coordinates only.
 */
export function compositionGeometry(
  items: readonly { readonly id: string; readonly value: Money }[],
): CompositionGeometry {
  const positive = items.filter((item) => item.value.isPositive());
  const excluded = items.filter((item) => !item.value.isPositive()).map((item) => item.id);
  let total = 0n;
  for (const item of positive) total += item.value.minorUnits;
  if (total === 0n) return { segments: [], excluded };
  const segments: CompositionSegment[] = [];
  let running = 0n;
  for (const item of positive) {
    const start = Number(running) / Number(total);
    running += item.value.minorUnits;
    segments.push({ id: item.id, value: item.value, start, end: Number(running) / Number(total) });
  }
  return { segments, excluded };
}

// --- Roadmap Stage 15: projection lines -----------------------------------------

export interface MultiLineGeometry {
  readonly width: number;
  readonly height: number;
  /** x coordinate of each sample, left to right. */
  readonly xs: readonly number[];
  /** One SVG path `d` per series ('' for an empty series). */
  readonly paths: readonly string[];
  /** y coordinates per series per sample, for markers and the focus readout. */
  readonly ys: readonly (readonly number[])[];
  /** A closed path between two series (the band), or '' when not requested. */
  readonly band: string;
  readonly zeroY: number;
  readonly minValue: Money;
  readonly maxValue: Money;
}

/**
 * Geometry for several exact money series sampled at the same x positions
 * (e.g. projected net worth, its today's-money value, and a low/high band) on
 * one shared scale that always includes zero. Coordinates only — the exact
 * values stay with the caller's model.
 */
export function multiLineGeometry(
  series: readonly (readonly Money[])[],
  currency: string,
  options?: LineChartGeometryOptions & { readonly band?: readonly [number, number] },
): MultiLineGeometry {
  const width = options?.width ?? DEFAULT_WIDTH;
  const height = options?.height ?? DEFAULT_HEIGHT;
  const padding = options?.padding ?? DEFAULT_PADDING;
  let min = 0n;
  let max = 0n;
  for (const values of series) {
    for (const value of values) {
      if (value.minorUnits < min) min = value.minorUnits;
      if (value.minorUnits > max) max = value.minorUnits;
    }
  }
  const count = Math.max(0, ...series.map((s) => s.length));
  const innerW = width - padding * 2;
  const innerH = height - padding * 2;
  const xs = Array.from({ length: count }, (_, i) => snap(padding + (count <= 1 ? innerW / 2 : (innerW * i) / (count - 1))));
  const span = max === min ? 1 : Number(max) - Number(min);
  const y = (minor: bigint): number => snap(padding + innerH - ((Number(minor) - Number(min)) / span) * innerH);
  const ys = series.map((values) => values.map((value) => y(value.minorUnits)));
  const paths = ys.map((coords) => coords.map((cy, i) => `${i === 0 ? 'M' : 'L'}${xs[i]} ${cy}`).join(' '));
  let band = '';
  if (options?.band !== undefined) {
    const [lowIndex, highIndex] = options.band;
    const high = ys[highIndex] ?? [];
    const low = ys[lowIndex] ?? [];
    if (high.length > 0 && low.length > 0) {
      band = `${high.map((cy, i) => `${i === 0 ? 'M' : 'L'}${xs[i]} ${cy}`).join(' ')} ${[...low].map((cy, i) => ({ cy, i })).reverse().map(({ cy, i }) => `L${xs[i]} ${cy}`).join(' ')} Z`;
    }
  }
  return {
    width,
    height,
    xs,
    paths,
    ys,
    band,
    zeroY: y(0n),
    minValue: Money.fromMinorUnits(min, currency),
    maxValue: Money.fromMinorUnits(max, currency),
  };
}
