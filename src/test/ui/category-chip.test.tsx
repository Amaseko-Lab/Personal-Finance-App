// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CategoryChip } from '../../components/ui';
import { categoryColor } from '../../viz/category-colors';

describe('CategoryChip', () => {
  it('shows the name with a decorative dot in the category colour', () => {
    const { container } = render(<CategoryChip categoryId="groceries" name="Groceries" />);
    expect(screen.getByText('Groceries')).toBeTruthy();
    const dot = container.querySelector('.meridian-category-chip__dot') as HTMLElement;
    expect(dot.getAttribute('aria-hidden')).toBe('true');
    expect(dot.style.backgroundColor).toBe(categoryColor('groceries'));
  });

  it('renders the Uncategorized variant as a muted ring with no colour', () => {
    const { container } = render(<CategoryChip />);
    expect(screen.getByText('Uncategorized')).toBeTruthy();
    expect(container.querySelector('.meridian-category-chip--none')).not.toBeNull();
    expect((container.querySelector('.meridian-category-chip__dot') as HTMLElement).style.backgroundColor).toBe('');
  });
});
