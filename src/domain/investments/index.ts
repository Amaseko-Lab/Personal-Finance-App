/**
 * Investments module — manual holdings and current valuation (Stage 15).
 *
 * Pure, framework-independent TypeScript with **no React**, **no database** and
 * **no floating point** for authoritative quantities, prices or values. It
 * builds on `Money` and the ledger's `Account`/`CalendarDate`, adds narrow
 * exact scaled-decimal primitives for quantity (8 dp) and unit price (6 dp),
 * and owns the one valuation equation. Holdings value is a separate read model
 * and never changes net worth.
 */
export { Quantity, QUANTITY_SCALE } from './quantity';
export { UnitPrice, PRICE_SCALE } from './unit-price';
export { MAX_SCALED } from './scaled-decimal';
export type { Holding, CreateHoldingInput, HoldingPrice, CreateHoldingPriceInput, AssetClass } from './holding';
export { createHolding, createHoldingPrice, ASSET_CLASSES, isAssetClass } from './holding';
export type { HoldingValuation, AccountHoldingsValuation, InvestmentsValuation } from './valuation';
export {
  valueHolding,
  assertHoldingValuable,
  selectCurrentPrice,
  valueInvestments,
  MAX_HOLDING_VALUE_MINOR_UNITS,
} from './valuation';
export {
  InvestmentError,
  InvalidQuantityError,
  InvalidUnitPriceError,
  InvalidHoldingError,
  InvalidHoldingPriceError,
  HoldingValueOutOfRangeError,
  InvestmentCurrencyMismatchError,
} from './errors';
export {
  investmentFlows,
  investmentPerformance,
  type InvestmentFlows,
  type HoldingPerformance,
  type AccountPerformance,
  type AccountValueMode,
  type AllocationSlice,
  type PortfolioPerformance,
} from './performance';
