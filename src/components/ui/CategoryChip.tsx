import type { ReactElement } from 'react';
import { categoryColor } from '../../viz/category-colors';
import './CategoryChip.css';

export interface CategoryChipProps {
  /** Omit for the Uncategorized variant. */
  readonly categoryId?: string;
  readonly name?: string | undefined;
}

/** A colour dot and the name. The name always shows, so colour is never the only cue. */
export function CategoryChip({ categoryId, name }: CategoryChipProps): ReactElement {
  const label = categoryId === undefined ? 'Uncategorized' : (name ?? categoryId);
  return (
    <span className={`meridian-category-chip${categoryId === undefined ? ' meridian-category-chip--none' : ''}`} title={label}>
      <span
        className="meridian-category-chip__dot"
        aria-hidden="true"
        style={categoryId === undefined ? undefined : { backgroundColor: categoryColor(categoryId) }}
      />
      <span className="meridian-category-chip__name">{label}</span>
    </span>
  );
}
