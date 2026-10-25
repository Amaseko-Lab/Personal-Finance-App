// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CompositionBar } from '../../components/charts';
import { Money } from '../../domain/money/money';

afterEach(cleanup);

it('uses a caller colour only for items with their own segment; folded items stay neutral', () => {
  const items = Array.from({ length: 7 }, (_, i) => ({
    id: `c${i}`,
    label: `Category ${i}`,
    value: Money.fromDecimalString(String(70 - i), 'USD'),
    shareText: null,
    color: `var(--c-series-${(i % 6) + 1})`,
  }));
  render(<CompositionBar title="Spending" items={items} maxSegments={6} />);
  const swatch = (label: string) =>
    screen.getByText(label).parentElement!.querySelector<HTMLElement>('.meridian-composition__swatch')!;
  expect(swatch('Category 0').style.backgroundColor).toBe('var(--c-series-1)');
  expect(swatch('Category 6').className).toContain('meridian-series-other');
  expect(swatch('Category 6').style.backgroundColor).toBe('');
});
