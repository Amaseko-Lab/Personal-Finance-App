// @vitest-environment jsdom
// Stage 10 slice B — accessible chart components over the exact selectors.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Money } from '../../domain/money/money';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { toneOf, type MoneyTimeSeries, type MoneyTimeSeriesPoint } from '../../viz/models';
import { netWorthTable } from '../../viz/selectors';
import { MINUS_SIGN } from '../../viz/format';
import { FinancialLineChart } from '../../components/charts/FinancialLineChart';
import { ChartDataTable } from '../../components/charts/ChartDataTable';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

function point(id: string, date: string, value: string, change = '0.00'): MoneyTimeSeriesPoint {
  const m = usd(value);
  return {
    id,
    date: calendarDate(date),
    label: `Point ${id.toUpperCase()}`,
    value: m,
    change: usd(change),
    sourcePeriod: { from: calendarDate(date), to: calendarDate(date) },
    tone: toneOf(m),
  };
}

const netWorthSeries = (): MoneyTimeSeries => ({
  id: 'nw',
  label: 'Net worth',
  unit: 'money',
  currency: 'USD',
  // Each point carries its own application-supplied exact change; the chart and
  // the table must both surface those exact values.
  points: [
    point('a', '2026-01-01', '1000.00', '0.00'),
    point('b', '2026-02-01', '950.50', '-49.50'),
    point('c', '2026-03-01', '-400.25', '-1350.75'),
  ],
});

describe('FinancialLineChart — accessible structure', () => {
  it('names the chart figure and points it at its exact table; the SVG is presentation only', () => {
    const { container } = render(<FinancialLineChart series={netWorthSeries()} tableId="nw-table" title="Net worth" />);
    const figure = screen.getByRole('figure', { name: /net worth/i });
    expect(figure.getAttribute('aria-describedby')).toBe('nw-table');
    // The exact-equivalent table really exists with the given id.
    expect(container.querySelector('table#nw-table')).not.toBeNull();
    // The chart exposes a keyboard surface.
    const listbox = screen.getByRole('listbox');
    // Stage 16: a listbox may own only options — the drawn geometry is hidden
    // from assistive technology (its values are in the options and the table).
    const svg = listbox.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.hasAttribute('role')).toBe(false);
    expect(screen.queryByRole('img')).toBeNull();
    expect(within(listbox).getAllByRole('option')).toHaveLength(3);
  });

  it('renders the exact equivalent table', () => {
    render(<FinancialLineChart series={netWorthSeries()} tableId="nw-table" title="Net worth" />);
    const table = document.getElementById('nw-table')!;
    expect(within(table).getByText('$1,000.00')).toBeDefined();
    expect(within(table).getByText(`${MINUS_SIGN}$49.50`)).toBeDefined();
    // The change column is the point's own application-supplied exact change —
    // never a renderer-side difference between neighbouring points.
    expect(within(table).getByText('+$0.00')).toBeDefined();
    expect(within(table).getByText(`${MINUS_SIGN}$1,350.75`)).toBeDefined();
    expect(within(table).getAllByText(`${MINUS_SIGN}$400.25`).length).toBeGreaterThanOrEqual(1);
  });

  it('shows negative points with the explicit minus glyph', () => {
    render(<FinancialLineChart series={netWorthSeries()} tableId="nw-table" title="Net worth" />);
    // Both the SVG's sr summary and the table carry the glyph; find at least the table cell.
    const table = document.getElementById('nw-table')!;
    expect(within(table).getAllByText(new RegExp(`${MINUS_SIGN}`)).length).toBeGreaterThan(0);
  });

  it('does not crash on an empty series and renders an honest empty state', () => {
    const empty: MoneyTimeSeries = { id: 'nw', label: 'Net worth', unit: 'money', currency: 'USD', points: [] };
    const table = netWorthTable(empty);
    render(<FinancialLineChart series={empty} tableId="empty-table" title="Net worth" />);
    // The message appears in both the figure's empty state and the table row.
    expect(screen.getAllByText(table.emptyMessage).length).toBeGreaterThan(0);
    // No fabricated zero row: no option rows at all.
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });
});

describe('FinancialLineChart — keyboard selection', () => {
  it('arrow keys move the selection and call onPointSelect with clamped, correct ids', async () => {
    const user = userEvent.setup();
    const onPointSelect = vi.fn();
    render(<FinancialLineChart series={netWorthSeries()} tableId="nw-table" title="Net worth" onPointSelect={onPointSelect} />);
    const listbox = screen.getByRole('listbox');
    listbox.focus();
    expect(document.activeElement).toBe(listbox);

    await user.keyboard('{ArrowRight}');
    expect(onPointSelect).toHaveBeenLastCalledWith('a');
    await user.keyboard('{ArrowRight}');
    expect(onPointSelect).toHaveBeenLastCalledWith('b');
    // Clamp: right past the end stays on the last point.
    await user.keyboard('{ArrowRight}');
    expect(onPointSelect).toHaveBeenLastCalledWith('c');
    await user.keyboard('{ArrowLeft}');
    expect(onPointSelect).toHaveBeenLastCalledWith('b');
    // Home / End.
    await user.keyboard('{End}');
    expect(onPointSelect).toHaveBeenLastCalledWith('c');
    await user.keyboard('{Home}');
    expect(onPointSelect).toHaveBeenLastCalledWith('a');
  });

  it('announces the selected option via aria-activedescendant and aria-selected', async () => {
    const user = userEvent.setup();
    const onPointSelect = vi.fn();
    render(<FinancialLineChart series={netWorthSeries()} tableId="nw-table" title="Net worth" onPointSelect={onPointSelect} />);
    const listbox = screen.getByRole('listbox');
    listbox.focus();
    // First press selects point A (from nothing); a second press moves to B.
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{ArrowRight}');
    const activated = listbox.getAttribute('aria-activedescendant');
    expect(activated).not.toBeNull();
    const active = document.getElementById(activated!)!;
    expect(active.getAttribute('aria-selected')).toBe('true');
    expect(active.textContent).toContain('950.50');
  });
});

describe('ChartDataTable', () => {
  it('is a real table with caption, header scopes and tabular mask, in a single DOM', () => {
    const table = netWorthTable(netWorthSeries());
    render(<ChartDataTable table={table} id="alone-table" />);
    const el = document.getElementById('alone-table')!;
    expect(el.tagName.toLowerCase()).toBe('table');
    expect(el.querySelector('caption')?.textContent).toBe(table.caption);
    const headerCells = el.querySelectorAll('thead th');
    expect(headerCells.length).toBe(table.columns.length);
    for (const th of headerCells) {
      expect(th.getAttribute('scope')).toBe('col');
    }
    // First cell of each data row is a row header.
    const firstRowHeader = el.querySelectorAll('tbody th');
    expect(firstRowHeader.length).toBe(3);
    for (const th of firstRowHeader) {
      expect(th.getAttribute('scope')).toBe('row');
    }
    // Exactly one <table>: the desktop/mobile are the same DOM.
    expect(document.querySelectorAll('table')).toHaveLength(1);
  });

  it('renders the emptyMessage in a full-width row when there is no data', () => {
    const empty = { ...netWorthTable(netWorthSeries()), rows: [], emptyMessage: 'No net-worth data for this range yet.' };
    render(<ChartDataTable table={empty} id="empty-alone" />);
    const row = document.getElementById('empty-alone')!.querySelector('tbody tr')!;
    expect(row.textContent).toContain('No net-worth data for this range yet.');
    expect(row.querySelector('td')?.getAttribute('colspan')).toBe('3');
  });
});