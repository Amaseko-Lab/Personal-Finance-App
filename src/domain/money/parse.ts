import { InvalidMoneyError } from './errors';

/**
 * Narrow, strict parser for a **canonical decimal amount** into exact integer
 * minor units (BigInt).
 *
 * Accepted grammar (no trimming, no grouping, no symbols, no scientific
 * notation):
 *
 *     [+|-]? DIGITS (. DIGIT DIGIT)?
 *
 * i.e. an optional sign, one-or-more whole digits, and an optional fractional
 * part of **one or two** digits. A fractional part longer than two digits is
 * rejected — never silently rounded. Trailing/leading whitespace, currency
 * symbols, thousands separators, scientific notation, empty strings and any
 * other input are rejected with an {@link InvalidMoneyError}.
 *
 * The parser is intentionally narrow: it belongs in the domain layer and never
 * "guesses" about locale-specific numeric input (commas, symbols, grouping).
 * Locale-aware user-input parsing is delegated to a UI/application boundary later.
 *
 * @example
 * parseDecimalToMinorUnits('10.99') // 1099n (exact)
 * parseDecimalToMinorUnits('-10.50') // -1050n (exact)
 * parseDecimalToMinorUnits('9007199254740993.00') // exact beyond 2^53
 */
const DECIMAL_RE = /^[+-]?\d+(\.\d{1,2})?$/;

export function parseDecimalToMinorUnits(input: string): bigint {
  if (typeof input !== 'string' || input.length === 0) {
    throw new InvalidMoneyError('empty string is not a valid money amount');
  }
  if (!DECIMAL_RE.test(input)) {
    throw new InvalidMoneyError(`invalid decimal money amount: '${input}' (expected [+-]?digits[.dd])`);
  }

  let body = input;
  let negative = false;
  if (body[0] === '-') {
    negative = true;
    body = body.slice(1);
  } else if (body[0] === '+') {
    body = body.slice(1);
  }

  const dot = body.indexOf('.');
  const intPart = dot === -1 ? body : body.slice(0, dot);
  const fracPart = dot === -1 ? '0' : body.slice(dot + 1); // 1-2 digits guaranteed by regex
  const frac = fracPart.length === 1 ? `${fracPart}0` : fracPart;

  let minor = BigInt(intPart) * 100n + BigInt(frac);
  if (negative) minor = -minor;
  return minor;
}