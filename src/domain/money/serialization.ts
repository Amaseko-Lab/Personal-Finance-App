import type { CurrencyCode } from './currency';

/**
 * The canonical JSON-safe serialized form of a {@link Money} value.
 *
 * `minorUnits` is the exact integer minor-unit magnitude as a string (BigInt is
 * not JSON-native, so the string form is lossless and unambiguous). `currency`
 * is the ISO 4217 code. Round-tripped losslessly through `Money.toJSON()` /
 * `Money.fromJSON()`.
 */
export interface MoneySerialized {
  readonly minorUnits: string;
  readonly currency: CurrencyCode;
}