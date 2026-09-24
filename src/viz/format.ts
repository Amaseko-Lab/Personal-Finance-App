/**
 * Presentation formatting for the visualization layer.
 *
 * Every money value crosses to text here — and only here (the presentation
 * boundary). Three rules hold:
 *
 *   - **Exactness.** Text is derived from the exact `Money` value via its own
 *     serializer (`toDecimalString`) handed to Intl as a string, so no float
 *     is ever produced. The accessible table cells must always carry this
 *     exact text.
 *   - **Never colour alone / explicit sign.** Negatives are prefixed with an
 *     explicit U+2212 minus glyph (`−`), never a silent ASCII hyphen, so the
 *     sign survives any styling or colour.
 *   - **Short labels are display-only.** `shortAxisMoneyLabel` exists purely
 *     for axis ticks; it is a visual compaction and MUST never be used as the
 *     authoritative value in the accessible table (which always uses
 *     {@link exactSignedCellText}).
 */

import type { Money } from '../domain/money/money';

/** The explicit minus glyph used for every negative financial value. */
export const MINUS_SIGN = '−';

/**
 * Locale-formatted currency text of the *magnitude*, with no sign glyph of our
 * own (callers decide the sign via {@link exactSignedCellText}). Matches the
 * repo's `MoneyText` technique: Intl formats the exact decimal string, so no
 * intermediate float ever appears.
 */
function formatMagnitude(money: Money): string {
  const magnitude = money.isNegative() ? money.negated() : money;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: money.currency,
    currencySign: 'standard',
  })
    .formatToParts(magnitude.toDecimalString() as unknown as number)
    .map((part) => part.value)
    .join('');
}

export interface SignedOptions {
  /** Render an explicit `+` for positive values (deltas read left-to-right). */
  readonly showPlus?: boolean;
}

/**
 * Exact, sign-explicit text for an accessible table cell. Negatives use the
 * `−` glyph; positives show a plus only when `showPlus` is set. This (or
 * {@link exactSignedCellText}) is the one formatter allowed in table cells —
 * it can never be swapped for a short axis label.
 */
export function exactSignedCellText(money: Money, options?: SignedOptions): string {
  if (money.isNegative()) {
    return `${MINUS_SIGN}${formatMagnitude(money)}`;
  }
  if (options?.showPlus === true) {
    return `+${formatMagnitude(money)}`;
  }
  return formatMagnitude(money);
}

const MAJOR_UNITS_PER_K = 1_000n; // 1_000 × 100 minor units
const MAJOR_UNITS_PER_M = 1_000_000n;

/**
 * A short, display-only label for axis ticks (e.g. `$1.2M`, `−$350k`). This is
 * a visual compaction computed with BigInt arithmetic on minor units — it is a
 * *label*, never an authoritative value, and must never be placed in an
 * accessible table cell (the exact value always lives there instead).
 */
export function shortAxisMoneyLabel(money: Money): string {
  const negative = money.minorUnits < 0n;
  const magnitude = negative ? -money.minorUnits : money.minorUnits;
  const majorUnits = magnitude / 100n; // whole currency units (floor toward zero)

  let core: string;
  if (majorUnits >= MAJOR_UNITS_PER_M) {
    const whole = majorUnits / MAJOR_UNITS_PER_M;
    const tenth = (majorUnits % MAJOR_UNITS_PER_M) / 100_000n;
    core = `$${whole}.${tenth}M`;
  } else if (majorUnits >= MAJOR_UNITS_PER_K) {
    const whole = majorUnits / MAJOR_UNITS_PER_K;
    const tenth = (majorUnits % MAJOR_UNITS_PER_K) / 100n;
    core = `$${whole}.${tenth}k`;
  } else {
    // Below one thousand we gain nothing from compaction — keep the exact text.
    return exactSignedCellText(money);
  }
  return negative ? `${MINUS_SIGN}${core}` : core;
}
/**
 * Exact percentage text for a ratio in basis points (1 bp = 0.01 %), e.g.
 * `2345n` → `23.45%`, `-50n` → `−0.50%`. Integer arithmetic only.
 */
export function basisPointsText(bp: bigint, options?: SignedOptions): string {
  const negative = bp < 0n;
  const magnitude = negative ? -bp : bp;
  const whole = magnitude / 100n;
  const fraction = (magnitude % 100n).toString().padStart(2, '0');
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = negative ? MINUS_SIGN : options?.showPlus === true && bp > 0n ? '+' : '';
  return `${sign}${grouped}.${fraction}%`;
}
