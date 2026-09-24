/**
 * Exact share-of-total text for composition legends (roadmap Stage 14).
 *
 * Only strictly positive values can be a share of a whole; their shares are
 * computed against the exact sum of the positive values with the documented
 * basis-point rounding. Zero and negative items get `null` (shown as "—").
 * Kept in the application layer so the page and the chart never do money
 * arithmetic.
 */

import { Money } from '../../domain/money/money';
import { ratioBasisPoints } from '../../domain/money/ratio';
import { basisPointsText } from '../../viz/format';

export function shareTexts(
  items: readonly { readonly id: string; readonly value: Money }[],
  currency: string,
): ReadonlyMap<string, string | null> {
  let positive = Money.zero(currency);
  for (const item of items) if (item.value.isPositive()) positive = positive.plus(item.value);
  return new Map(items.map((item) => {
    if (!item.value.isPositive() || positive.isZero()) return [item.id, null] as const;
    const bp = ratioBasisPoints(item.value, positive);
    return [item.id, bp === null ? null : basisPointsText(bp)] as const;
  }));
}
