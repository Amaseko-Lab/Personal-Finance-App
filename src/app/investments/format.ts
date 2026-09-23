/**
 * Presentation text for Stage 15 quantities and unit prices.
 *
 * Presentation only: every figure is formatted from the exact canonical decimal
 * string (handed to Intl as a string, the same technique `MoneyText` uses), so
 * no binary floating point is ever produced and no arithmetic happens here.
 */

import type { Quantity, UnitPrice } from '../../domain/investments';

/** e.g. `1.5`, `1,234.12345678`, `0` — up to 8 decimals, trailing zeros trimmed. */
export function formatQuantity(quantity: Quantity): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(
    quantity.toDecimalString() as unknown as number,
  );
}

/** e.g. `$412.30`, `$0.123456` — the unit price with 2–6 decimals, never rounded. */
export function formatUnitPrice(price: UnitPrice): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: price.currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  }).format(price.toDecimalString() as unknown as number);
}
