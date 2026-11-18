// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProjectionChart } from '../../components/charts/ProjectionChart';
import { Money } from '../../domain/money/money';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('opens the projection readout only on interaction and preserves keyboard navigation and the exact table', () => {
  const points = [0, 1, 2].map((year) => ({
    id: String(year), label: `Year ${year}`,
    base: Money.fromDecimalString(`${100 + year}.00`, 'USD'),
    real: Money.fromDecimalString('90.00', 'USD'),
    low: Money.fromDecimalString('80.00', 'USD'),
    high: Money.fromDecimalString('120.00', 'USD'),
  }));
  render(<ProjectionChart points={points} currency="USD" title="Projection" tableId="projection" />);
  expect(screen.queryByTestId('projection-readout')).toBeNull();
  expect(screen.getByRole('table', { name: /by year \(exact values\)/ })).toBeDefined();
  const plot = screen.getByRole('group', { name: /Use the arrow keys/ });
  fireEvent.focus(plot);
  expect(screen.getByTestId('projection-readout').textContent).toContain('Year 2');
  fireEvent.keyDown(plot, { key: 'Home' });
  expect(screen.getByTestId('projection-readout').textContent).toContain('Year 0');
  fireEvent.keyDown(plot, { key: 'ArrowRight' });
  expect(screen.getByTestId('projection-readout').textContent).toContain('$101.00');
  fireEvent.keyDown(plot, { key: 'End' });
  fireEvent.keyDown(plot, { key: 'ArrowLeft' });
  expect(screen.getByTestId('projection-readout').textContent).toContain('Year 1');
});

it.each(['pointermove', 'pointerdown'])('opens the exact readout on %s without needing keyboard focus', (eventType) => {
  const value = Money.fromDecimalString('100.00', 'USD');
  render(<ProjectionChart points={[{ id: 'now', label: 'Now', base: value, real: value, low: value, high: value }]} currency="USD" title="Projection" tableId="projection" />);
  const plot = screen.getByRole('group', { name: /Use the arrow keys/ });
  vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 720 } as DOMRect);
  expect(screen.queryByTestId('projection-readout')).toBeNull();
  fireEvent(plot, new MouseEvent(eventType, { bubbles: true, clientX: 100 }));
  expect(screen.getByTestId('projection-readout').textContent).toContain('$100.00');
});

it('draws the plot straight under the title, with the legend after it so a wrapping legend never pushes the plot down', () => {
  const point = { id: '0', label: 'Year 0', base: Money.fromDecimalString('1.00', 'USD'), real: Money.fromDecimalString('1.00', 'USD'), low: Money.fromDecimalString('1.00', 'USD'), high: Money.fromDecimalString('1.00', 'USD') };
  const { container } = render(<ProjectionChart points={[point, { ...point, id: '1', label: 'Year 1' }]} currency="USD" title="Projection" tableId="projection" />);
  const plot = screen.getByRole('group', { name: /Use the arrow keys/ });
  const legend = container.querySelector('.meridian-projection__legend')!;
  expect(container.querySelector('.meridian-flowchart__head .meridian-flowchart__legend')).toBeNull();
  expect(Boolean(plot.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  expect(legend.textContent).toContain('Low–high return range');
});
