/**
 * Financial number presentation primitives — display only.
 *
 * These components NEVER decide financial meaning: a negative value is not
 * automatically "bad" (a negative expense is a refund). The caller supplies
 * semantic intent via `tone` where it matters. They only own presentation:
 * tabular numerals, fixed sign treatment, muted zero, and semantic tone.
 *
 * Money is passed as an exact {@link Money} value (or a preformatted string);
 * no money math happens here and no float is ever produced.
 */

import type { CSSProperties, ReactElement } from 'react';
import { Money } from '../../domain/money/money';
import type { CurrencyCode } from '../../domain/money/currency';
import { withSign } from '../../viz/format';

/** Visual tone. `neutral` is the default — semantics come from the caller. */
export type Tone = 'neutral' | 'positive' | 'negative' | 'attention' | 'muted' | 'spending';

const toneStyle: Readonly<Record<Tone, CSSProperties>> = {
  neutral: {},
  muted: { color: 'var(--c-text-muted)' },
  positive: { color: 'var(--c-positive)' },
  negative: { color: 'var(--c-negative)' },
  attention: { color: 'var(--c-attention)' },
  spending: { color: 'var(--c-spending)' },
};

/** Exact decimal string from Money without any float conversion. */
export function moneyToDecimalString(money: Money): string {
  return money.toDecimalString();
}

export interface MoneyTextProps {
  /** Exact Money value (authoritative minor units + currency). */
  readonly value: Money;
  /** Visual tone — defaults to neutral. Callers decide semantics. */
  readonly tone?: Tone;
  /**
   * Explicit sign handling: `auto` renders "−" for negatives and "+" never;
   * `signed` always shows +/− (deltas); `plain` shows the magnitude only.
   */
  readonly sign?: 'auto' | 'signed' | 'plain';
  /** Muted styling for zero values (common in ledgers). */
  readonly mutedZero?: boolean;
  /**
   * Draws a currency code ("SGD") smaller and quieter than the figure, as the redesign does.
   * The text stays the same: only the code's size and colour change. A symbol ("$") is left as is.
   */
  readonly quietCode?: boolean;
  /** Right-align + block display for table amount columns. */
  readonly align?: 'left' | 'right';
  /** Optional test hook. */
  readonly testId?: string;
}

// Reuse the locale rules across rows. Only the currency is cached, never an amount.
const formatters = new Map<CurrencyCode, Intl.NumberFormat>();

function currencyParts(magnitude: Money): Intl.NumberFormatPart[] {
  let formatter = formatters.get(magnitude.currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: magnitude.currency });
    formatters.set(magnitude.currency, formatter);
  }
  // Intl accepts exact decimal strings. The type assertion does not convert to a float.
  return formatter.formatToParts(magnitude.toDecimalString() as unknown as number);
}

/**
 * The same text {@link MoneyText} renders, as a plain string — for accessible
 * names and messages ("Select Whole Foods, 2026-08-02, −$150.00" or "SGD −150.00").
 */
export function formatMoney(value: Money, sign: 'auto' | 'signed' = 'auto'): string {
  const negative = value.minorUnits < 0n;
  const magnitude = negative ? value.negated() : value;
  const signGlyph = negative ? '−' : sign === 'signed' ? '+' : '';
  return withSign(currencyParts(magnitude), signGlyph)
    .map((p) => p.value)
    .join('');
}

/**
 * The canonical financial value: exact decimal string via Money's own
 * serializer, tabular numerals, controlled sign.
 */
export function MoneyText({
  value,
  tone = 'neutral',
  sign = 'auto',
  mutedZero = false,
  align,
  testId,
  quietCode = false,
}: MoneyTextProps): ReactElement {
  const negative = value.minorUnits < 0n;
  const magnitude = negative ? value.negated() : value;
  const signGlyph = negative ? '−' : sign === 'signed' ? '+' : '';
  const effectiveTone: Tone =
    mutedZero && value.isZero() ? 'muted' : tone;
  const parts = withSign(currencyParts(magnitude), signGlyph);
  const isCode = (part: Intl.NumberFormatPart): boolean => part.type === 'currency' && /^[A-Z]{3}$/.test(part.value);
  const formatted = quietCode && parts.some(isCode)
    ? parts.map((part, index) => isCode(part) ? <span key={index} className="num__code">{part.value}</span> : part.value)
    : parts.map((p) => p.value).join('');
  return (
    <span
      className="num"
      data-testid={testId}
      style={{
        ...(align === 'right' ? { display: 'inline-block', textAlign: 'right' } : {}),
        ...toneStyle[effectiveTone],
        whiteSpace: 'nowrap',
      }}
    >
      {formatted}
    </span>
  );
}

export interface PercentageTextProps {
  /** Basis points (10,000 = 100%) — exact integer, never a float ratio. */
  readonly basisPoints: number;
  readonly tone?: Tone;
  /** Always render an explicit +/− sign (deltas). */
  readonly signed?: boolean;
  /** Optional test hook. */
  readonly testId?: string;
}

/** Percentage from exact basis points; tabular; explicit sign on request. */
export function PercentageText({ basisPoints, tone = 'neutral', signed = false, testId }: PercentageTextProps): ReactElement {
  const value = basisPoints / 100; // presentation-only division, 2dp max
  const rounded = Math.round(value * 100) / 100;
  const sign = signed && rounded > 0 ? '+' : '';
  const text = `${sign}${rounded.toFixed(Math.abs(rounded % 1) > 0 ? 2 : 0)}%`;
  return (
    <span className="num" data-testid={testId} style={{ ...toneStyle[tone], whiteSpace: 'nowrap' }}>
      {text}
    </span>
  );
}

export interface DeltaTextProps {
  /** Signed delta in exact minor units. */
  readonly value: Money;
  /**
   * Whether a positive delta is "good" (income, net worth) or "bad"
   * (spending). Purely presentational coloring; the caller decides.
   */
  readonly positiveIsGood?: boolean;
  readonly signed?: boolean;
}

/**
 * A signed change in a value. Direction glyph (↑/↓) + tone — never color
 * alone (UX_RULES §1). Semantics ("is up good?") are the caller's decision.
 */
export function DeltaText({ value, positiveIsGood = true, signed = true }: DeltaTextProps): ReactElement {
  const negative = value.minorUnits < 0n;
  const zero = value.isZero();
  const magnitude = negative ? value.negated() : value;
  const tone: Tone = zero ? 'muted' : negative ? (positiveIsGood ? 'negative' : 'positive') : positiveIsGood ? 'positive' : 'negative';
  const arrow = zero ? '·' : negative ? '↓' : '↑';
  const signGlyph = zero ? '' : negative ? '−' : signed ? '+' : '';
  const formatted = withSign(currencyParts(magnitude), signGlyph)
    .map((p) => p.value)
    .join('');
  return (
    <span className="num" style={{ ...toneStyle[tone], whiteSpace: 'nowrap' }}>
      <span aria-hidden="true">{arrow}</span> {formatted}
    </span>
  );
}

export type { CurrencyCode };
