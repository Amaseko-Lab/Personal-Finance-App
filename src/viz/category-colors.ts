/** Stable category identity, independent of spending rank, month or visible subset.
 * The finite palette can repeat; category names must always accompany swatches.
 */
export function categoryColor(categoryId: string): string {
  let slot = 0;
  for (const character of categoryId) slot = (slot * 31 + character.codePointAt(0)!) % 6;
  return `var(--c-series-${slot + 1})`;
}
