// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FitFigure, MoneyText, fitSize } from '../../components/ui';
import { Money } from '../../domain/money/money';

/**
 * Big phone figures keep their card's margins: a figure keeps its design size and shrinks only when
 * its card is too narrow for its length, never wrapping mid-number or running to the card edge.
 */
const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

afterEach(cleanup);

describe('FitFigure', () => {
  it('buckets a figure by its rendered length', () => {
    expect(fitSize('$300.00')).toBe('s');
    expect(fitSize('$3,000.00')).toBe('s');
    expect(fitSize('$40,350.00')).toBe('m');
    expect(fitSize('+$70,700.00')).toBe('m');
    expect(fitSize('$1,234,567.89')).toBe('l');
    expect(fitSize('$12,345,678,901.00')).toBe('xl');
  });

  it('marks the figure with its bucket and keeps the money text inside', () => {
    render(<FitFigure value={usd('40350.00')} className="x-figure"><MoneyText value={usd('40350.00')} testId="fig" /></FitFigure>);
    const figure = screen.getByTestId('fig').parentElement!;
    expect(figure.className).toBe('m-fit x-figure');
    expect(figure.dataset.fit).toBe('m');
    expect(screen.getByTestId('fig').textContent).toBe('$40,350.00');
  });

  it('shrinks against the card width (container units) and never wraps', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/ui/FitFigure.css'), 'utf8');
    expect(css).toMatch(/\.m-fit-box \{ container-type: inline-size; \}/);
    expect(css).toMatch(/white-space: nowrap/);
    expect(css).toMatch(/font-size: min\(var\(--fit-max, 1em\), calc\(100cqi \/ var\(--fit-em\)\)\)/);
  });
});
