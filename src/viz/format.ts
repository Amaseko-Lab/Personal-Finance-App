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

/** True for a currency part that is a letter code ("SGD") rather than a symbol ("$"). */
function isCurrencyCode(part: Intl.NumberFormatPart): boolean {
  return part.type === 'currency' && /^[A-Z]{3}$/.test(part.value);
}

/**
 * Puts a sign glyph into Intl currency parts. With a symbol the sign leads
 * ("−$28.46"); with a letter code it follows the code and sits on the figure
 * ("SGD −28.46"), as the redesign shows it, never in front of the code.
 */
export function withSign(parts: readonly Intl.NumberFormatPart[], sign: string): Intl.NumberFormatPart[] {
  if (sign === '') return [...parts];
  const signPart: Intl.NumberFormatPart = { type: sign === '+' ? 'plusSign' : 'minusSign', value: sign };
  const first = parts.findIndex((part) => part.type === 'integer' || part.type === 'nan' || part.type === 'infinity');
  if (first < 0 || !parts.slice(0, first).some(isCurrencyCode)) return [signPart, ...parts];
  return [...parts.slice(0, first), signPart, ...parts.slice(first)];
}

/**
 * Locale-formatted currency text of the *magnitude*, with no sign glyph of our
 * own (callers decide the sign via {@link exactSignedCellText}). Matches the
 * repo's `MoneyText` technique: Intl formats the exact decimal string, so no
 * intermediate float ever appears.
 */
function formatMagnitude(money: Money, sign = ''): string {
  const magnitude = money.isNegative() ? money.negated() : money;
  const parts = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: money.currency,
    currencySign: 'standard',
  }).formatToParts(magnitude.toDecimalString() as unknown as number);
  return withSign(parts, sign)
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
    return formatMagnitude(money, MINUS_SIGN);
  }
  if (options?.showPlus === true) {
    return formatMagnitude(money, '+');
  }
  return formatMagnitude(money);
}

/**
 * A short, display-only label for axis ticks (e.g. `$1.3M`, `−€350K`). The
 * symbol and compaction come from `Intl.NumberFormat` in the money's own
 * currency, fed the exact decimal string (no float is produced). It is a
 * *label*, never an authoritative value, and must never be placed in an
 * accessible table cell (the exact value always lives there instead).
 */
export function shortAxisMoneyLabel(money: Money): string {
  const negative = money.isNegative();
  const magnitude = negative ? money.negated() : money;
  const decimal = magnitude.toDecimalString();
  if ((decimal.split('.')[0] ?? '').length < 4) {
    // Below one thousand we gain nothing from compaction — keep the exact text.
    return exactSignedCellText(money);
  }
  const parts = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: money.currency,
    notation: 'compact',
    maximumFractionDigits: 1,
    minimumFractionDigits: 0,
  }).formatToParts(decimal as unknown as number);
  return withSign(parts, negative ? MINUS_SIGN : '')
    .map((part) => part.value)
    .join('');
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
