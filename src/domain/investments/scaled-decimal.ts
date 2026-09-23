/**
 * Exact non-negative scaled decimals for investment quantities and unit prices
 * (Stage 15).
 *
 * `Money` is fixed at two decimal minor units, but a holding quantity (e.g.
 * `0.12345678` shares) and a manual unit price (e.g. `98.7654`) need more
 * precision. Both are carried as a **BigInt count of 10^-scale units** — the
 * same integer-only discipline as `Money` — so no binary floating point ever
 * touches an authoritative quantity or price.
 *
 * - Values are non-negative (no short positions, no negative prices).
 * - Values are bounded to the signed 64-bit range so they persist losslessly in
 *   an SQLite `INTEGER` column.
 * - Parsing is strict: `DIGITS ( '.' DIGIT{1,scale} )?` — no sign, whitespace,
 *   grouping, symbols or exponent, and never silent rounding of extra decimals.
 */

/** Largest storable scaled value (signed 64-bit maximum). */
export const MAX_SCALED = 2n ** 63n - 1n;

export interface ScaledDecimalErrorFactory {
  (message: string): Error;
}

/**
 * Parse `input` into a scaled BigInt with at most `scale` fractional digits.
 * `what` names the value in error messages (`quantity`, `price`).
 */
export function parseScaledDecimal(
  input: string,
  scale: number,
  what: string,
  fail: ScaledDecimalErrorFactory,
): bigint {
  if (typeof input !== 'string' || input.length === 0) {
    throw fail(`${what} is required`);
  }
  if (input.startsWith('-')) {
    throw fail(`${what} must not be negative (got '${input}')`);
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(input);
  if (match === null) {
    throw fail(`invalid ${what} '${input}' (expected digits with an optional decimal point, e.g. 12.5)`);
  }
  const whole = match[1]!;
  const fraction = match[2] ?? '';
  if (fraction.length > scale) {
    throw fail(`${what} '${input}' has more than the supported precision (at most ${scale} decimal places)`);
  }
  const scaled = BigInt(whole) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale, '0') || '0');
  return assertScaledRange(scaled, scale, what, fail);
}

/** Validate that an already-scaled value is integral, non-negative and within the i64 range. */
export function assertScaledRange(
  scaled: bigint,
  scale: number,
  what: string,
  fail: ScaledDecimalErrorFactory,
): bigint {
  if (typeof scaled !== 'bigint') {
    throw fail(`${what} must be an exact integer count of 10^-${scale} units`);
  }
  if (scaled < 0n) {
    throw fail(`${what} must not be negative`);
  }
  if (scaled > MAX_SCALED) {
    throw fail(`${what} exceeds the maximum supported value ${formatScaled(MAX_SCALED, scale)}`);
  }
  return scaled;
}

/** Canonical fixed-scale string, e.g. `formatScaled(150000000n, 8)` → `"1.50000000"`. */
export function formatScaled(scaled: bigint, scale: number): string {
  const unit = 10n ** BigInt(scale);
  const whole = scaled / unit;
  const fraction = (scaled % unit).toString().padStart(scale, '0');
  return scale === 0 ? whole.toString() : `${whole.toString()}.${fraction}`;
}

/**
 * Display string that trims trailing fractional zeros down to `minFraction`
 * digits (the value is unchanged; this is presentation only).
 */
export function trimScaled(scaled: bigint, scale: number, minFraction: number): string {
  const canonical = formatScaled(scaled, scale);
  const dot = canonical.indexOf('.');
  if (dot === -1) return canonical;
  let end = canonical.length;
  const minEnd = dot + 1 + minFraction;
  while (end > minEnd && canonical[end - 1] === '0') end -= 1;
  const trimmed = canonical.slice(0, end);
  return trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
}
