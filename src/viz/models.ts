/**
 * Visualization-neutral financial models (Stage 10, slice B).
 *
 * These are the **only** shapes a chart renderer may consume. They are:
 *
 *   - **Exact.** Every financial value is a `Money` (BigInt minor units). A
 *     renderer may convert a value to a finite `number` for geometry only
 *     (SVG coordinates, scales) — never for aggregation, comparison, rounding,
 *     or displayed values. Displayed values come from the exact `Money`
 *     formatter at the presentation boundary.
 *   - **Renderer-neutral.** No SVG, DOM, React, colour, pixel or layout type
 *     appears here. The same model can be rendered as SVG, as a table, or as
 *     plain text, and every one of those representations must agree exactly.
 *   - **Money-free of derivation.** Building one of these models must not
 *     recalculate money; they are *mapped* from an authoritative application
 *     read model (Ledger / Budget / Goals derived values).
 *
 * `tone` is derived from `Money.sign()` — an exact integer comparison, not a
 * floating-point one. It is never the sole carrier of meaning: a renderer must
 * also emit the sign, a glyph or a text label.
 */

import type { Month } from '../domain/budget/month';
import type { CalendarDate } from '../domain/ledger/calendar-date';
import type { Money } from '../domain/money/money';

/** A closed, inclusive calendar-date interval (`YYYY-MM-DD`). */
export interface SeriesPeriod {
  readonly from: CalendarDate;
  readonly to: CalendarDate;
}

/** The semantic tone of a single exact value. Never colour alone. */
export type SeriesTone = 'neutral' | 'positive' | 'negative';

/** One sampled point of an exact money time series. */
export interface MoneyTimeSeriesPoint {
  /** Stable key, also used as the keyboard focus identity. */
  readonly id: string;
  /** The inclusive end-of-day date this point summarises. */
  readonly date: CalendarDate;
  /** Short human label for the point (e.g. `Aug 2026`). */
  readonly label: string;
  /** The exact value at `date`. */
  readonly value: Money;
  /**
   * Exact net movement during this point's own `sourcePeriod`
   * (`value - <net worth just before sourcePeriod.from>`).
   *
   * Supplied by the authoritative application read model, never derived here:
   * the visualization layer maps exact values, it does not calculate money.
   */
  readonly change: Money;
  /** The interval this point summarises (inclusive on both ends). */
  readonly sourcePeriod: SeriesPeriod;
  readonly tone: SeriesTone;
}

/** An exact money series sampled at deterministic dates. */
export interface MoneyTimeSeries {
  readonly id: string;
  readonly label: string;
  readonly unit: 'money';
  readonly currency: string;
  readonly points: readonly MoneyTimeSeriesPoint[];
}

/** One calendar month of exact ordinary flow. */
export interface MonthlyFlowPeriod {
  readonly id: string;
  readonly month: Month;
  readonly label: string;
  /** Signed cleared ordinary income — the sum of cleared `kind='income'` facts. */
  readonly income: Money;
  /** Cleared ordinary spending as a non-negative magnitude (net-then-magnitude). */
  readonly spending: Money;
  /** Signed ordinary net flow: income plus signed ordinary expense movement. */
  readonly net: Money;
  readonly sourcePeriod: SeriesPeriod;
  readonly netTone: SeriesTone;
}

/** Exact monthly ordinary-flow series. */
export interface MonthlyFlowSeries {
  readonly id: string;
  readonly label: string;
  readonly unit: 'money';
  readonly currency: string;
  readonly periods: readonly MonthlyFlowPeriod[];
}

/**
 * One accessible table cell.
 *
 * `text` is what a screen reader announces; `money` (when present) is the exact
 * authoritative value behind it, so a test can assert the table and the chart
 * carry the *same* `Money` and not merely the same rendering.
 */
export interface ChartTableCell {
  readonly text: string;
  readonly money?: Money;
  readonly tone?: SeriesTone;
}

export interface ChartTableColumn {
  readonly id: string;
  readonly label: string;
  /** True for columns holding financial values (rendered with tabular numerals). */
  readonly numeric: boolean;
}

export interface ChartTableRow {
  readonly id: string;
  readonly label: string;
  readonly cells: readonly ChartTableCell[];
  readonly tone: SeriesTone;
}

/**
 * The exact, non-visual equivalent of a chart.
 *
 * Every chart in the application must have one of these carrying the same
 * authoritative values; the SVG is never the sole representation.
 */
export interface ChartTableModel {
  readonly caption: string;
  readonly columns: readonly ChartTableColumn[];
  readonly rows: readonly ChartTableRow[];
  /** Honest message shown when `rows` is empty (never a fabricated zero row). */
  readonly emptyMessage: string;
}

/** Tone for an exact value. Integer comparison only — no floating point. */
export function toneOf(value: Money): SeriesTone {
  const sign = value.sign();
  return sign > 0 ? 'positive' : sign < 0 ? 'negative' : 'neutral';
}

// --- Stage 14: spending reports ------------------------------------------------

/**
 * The meaning of a signed **net spending** value (the negated signed sum of
 * cleared expenses): a positive value is a net charge, a negative value a net
 * refund. Derived from `Money.sign()` (integer comparison). Renderers must pair
 * it with a sign glyph and a word — never colour alone.
 */
export type SpendingDirection = 'charge' | 'net-refund' | 'zero';

/** Direction of a signed net-spending value. Integer comparison only. */
export function spendingDirectionOf(value: Money): SpendingDirection {
  const sign = value.sign();
  return sign > 0 ? 'charge' : sign < 0 ? 'net-refund' : 'zero';
}

/** One category (or the Uncategorized bucket) in a month's spending mix. */
export interface CategorySeriesItem {
  /** `category:<categoryId>` or `uncategorized` — distinct namespaces, never colliding. */
  readonly id: string;
  /** The category id, or `null` for un-split expenses with no category. */
  readonly categoryId: string | null;
  /** Category name; the raw id when no Category entity exists; `Uncategorized` for the bucket. */
  readonly label: string;
  /** True only when the Category entity is archived (historical spending stays visible). */
  readonly archived: boolean;
  /** Exact signed net spending supplied by the read model (charge +, net refund −). */
  readonly value: Money;
  readonly direction: SpendingDirection;
}

/**
 * Spending by category for one calendar month — the roadmap's `CategorySeries`.
 *
 * Items are ordered by `value` descending (exact integer comparison), then
 * `label`, then `id`. `total` is supplied by the application read model from the
 * month's ordinary flow, and the items sum to it exactly; nothing here is
 * derived by the visualization layer. No share/percentage is carried (it would
 * require floating point and is meaningless with net refunds).
 */
export interface CategorySeries {
  readonly id: string;
  readonly label: string;
  readonly unit: 'money';
  readonly currency: string;
  readonly month: Month;
  readonly period: SeriesPeriod;
  readonly items: readonly CategorySeriesItem[];
  readonly total: Money;
}

/** One calendar month of exact net spending. */
export interface MonthlySpendingPeriod {
  readonly id: string;
  readonly month: Month;
  readonly label: string;
  /** Signed net spending for the month (the negated signed cleared-expense sum). */
  readonly netSpending: Money;
  readonly direction: SpendingDirection;
  readonly sourcePeriod: SeriesPeriod;
}

/** Exact monthly net-spending series, oldest month first; every month present. */
export interface MonthlySpendingSeries {
  readonly id: string;
  readonly label: string;
  readonly unit: 'money';
  readonly currency: string;
  readonly periods: readonly MonthlySpendingPeriod[];
}
