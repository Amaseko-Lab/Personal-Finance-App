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
 *   - **Exactness is preserved.** `lineChartGeometry` is the *only* place a
 *     `Money` becomes a `number`, and it does so purely for SVG coordinates.
 *     The exact `Money` rides along in every point and is returned as
 *     `minValue`/`maxValue`/per-point `value` so a renderer never has to
 *     recover a value from geometry.
 *   - **Honesty.** Empty series yield `rows: []` and a truthful `emptyMessage`
 *     — never a fabricated zero row — and a geometry with no path.
 *   - **Zero baseline always present.** Even all-positive series carry an
 *     exact zero baseline so negatives are never hidden.
 */
import { Money } from '../domain/money/money';
import {
  toneOf,
  type ChartTableModel,
  type ChartTableColumn,
  type ChartTableRow,
  type MoneyTimeSeries,
  type MonthlyFlowSeries,
  type SeriesTone,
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
 * Builds SVG geometry from an exact series. The ONLY place `Money` becomes a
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