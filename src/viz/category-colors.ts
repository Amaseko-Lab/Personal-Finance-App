/** Stable category identity, independent of spending rank, month or visible subset.
 * Slots 1-5 only: the sixth grey is kept for Other and Uncategorized. The palette can repeat; category names must always accompany swatches.
 */
export function categoryColor(categoryId: string): string {
  let slot = 0;
  for (const character of categoryId) slot = (slot * 31 + character.codePointAt(0)!) % 5;
  return `var(--c-series-${slot + 1})`;
}
