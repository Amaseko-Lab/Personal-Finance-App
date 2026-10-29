import { describe, expect, it } from 'vitest';
import { categoryColor } from '../../viz/category-colors';

describe('category colours', () => {
  it('uses only series tokens 1-5 (never the grey 6), including for unknown and Unicode IDs', () => {
    for (const id of ['food', 'fun', '', 'pet_care', '食品', ...Array.from({ length: 100 }, (_, i) => `category-${i}`)]) {
      expect(categoryColor(id)).toMatch(/^var\(--c-series-[1-5]\)$/);
    }
  });

  it('keeps category identity across ordering, subsets and repeated queries', () => {
    const ids = ['groceries', 'dining', 'other', 'rent'];
    const original = new Map(ids.map((id) => [id, categoryColor(id)]));
    for (const id of [...ids].reverse().slice(1)) expect(categoryColor(id)).toBe(original.get(id));
    expect(new Set(original.values()).size).toBeGreaterThan(1);
  });
});
