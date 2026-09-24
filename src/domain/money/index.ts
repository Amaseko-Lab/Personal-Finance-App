/**
 * Money module — the authoritative monetary primitive of the Meridian engine.
 *
 * Pure, framework-independent TypeScript with **no React** and **no floating
 * point** for money (see `money.ts` for the representation rationale). This is
 * the single, integer-exact place money arithmetic lives.
 */
export { Money } from './money';
export { parseDecimalToMinorUnits } from './parse';
export { allocateMagnitude } from './allocate';
export type { MoneySerialized } from './serialization';
export {
  type CurrencyCode,
  DEFAULT_CURRENCY,
  assertValidCurrency,
} from './currency';
export {
  MoneyError,
  InvalidMoneyError,
  CurrencyMismatchError,
  AllocationError,
} from './errors';export { divideRoundHalfAway, ratioBasisPoints, averageOf, applyBasisPoints, shareOf } from './ratio';
