// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ReportsRoute } from '../../app/reports/ReportsRoute';
import { seedReports } from '../../app/store/state-reporter';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';

/** Design audit 2026-11-18: A04 (cash-flow month targets), A05 (caption), A16 (control group, one list). */

let stores: Store[] = [];

function stubViewport(phone: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {},
  }));
}

beforeEach(() => stubViewport(false));
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

function Probe(): null {
  const location = useLocation();
  document.body.dataset.location = `${location.pathname}${location.search}`;
  return null;
}

async function renderReports(path: string): Promise<void> {
  const store = await createMemoryStore();
  stores.push(store);
  await seedReports(store);
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={[path]}>
        <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
          <Probe />
          <ReportsRoute />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
}

describe('Cash flow month selection on a phone (A04)', () => {
  it('lists every month as a button and takes the chart columns out of the tab order', async () => {
    stubViewport(true);
    await renderReports('/reports?month=2026-08&view=cashflow&period=12m');
    const list = await screen.findByRole('group', { name: 'Choose a month' });
    const buttons = within(list).getAllByRole('button');
    expect(buttons).toHaveLength(12);
    // The narrow chart columns are not controls any more.
    expect(screen.queryByTestId('cashflow-2026-08')).toBeNull();
    const plot = document.querySelector('.meridian-flowchart__plot');
    expect(plot?.getAttribute('aria-hidden')).toBe('true');
    expect(plot?.querySelector('button')).toBeNull();
    // The selected month is the one in the URL, as on the chart.
    const august = within(list).getByRole('button', { name: 'Aug 2026' });
    expect(august.getAttribute('aria-pressed')).toBe('true');
    expect(within(list).getByRole('button', { name: 'Jul 2026' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('selects the same period by tap and by keyboard', async () => {
    stubViewport(true);
    const user = userEvent.setup();
    await renderReports('/reports?month=2026-08&view=cashflow&period=12m');
    const list = await screen.findByRole('group', { name: 'Choose a month' });
    await user.click(within(list).getByRole('button', { name: 'Jul 2026' }));
    expect(document.body.dataset.location).toContain('month=2026-07');
    expect(document.body.dataset.location).toContain('view=cashflow');
    expect(document.body.dataset.location).toContain('period=12m');
    expect(within(await screen.findByRole('group', { name: 'Choose a month' })).getByRole('button', { name: 'Jul 2026' }).getAttribute('aria-pressed')).toBe('true');

    const june = within(screen.getByRole('group', { name: 'Choose a month' })).getByRole('button', { name: 'Jun 2026' });
    june.focus();
    await user.keyboard('{Enter}');
    expect(document.body.dataset.location).toContain('month=2026-06');
    await user.keyboard(' ');
    expect(document.body.dataset.location).toContain('month=2026-06');
    // Exact values stay available as a table for assistive technology.
    expect(screen.getByRole('table', { name: /Ordinary monthly flow/ })).toBeDefined();
  });

  it('keeps the interactive chart columns on a wide screen, with no month list', async () => {
    await renderReports('/reports?month=2026-08&view=cashflow');
    expect(await screen.findByTestId('cashflow-2026-08')).toBeDefined();
    expect(screen.queryByRole('group', { name: 'Choose a month' })).toBeNull();
  });
});

describe('Spending on Reports (A05, A16)', () => {
  it.each([false, true])('has the date range caption as the first child of the category table (phone: %s)', async (phone) => {
    stubViewport(phone);
    // A phone opens these charts from a report's More charts link, which names the view.
    await renderReports(phone ? '/reports?month=2026-08&view=spending' : '/reports?month=2026-08');
    const table = await screen.findByTestId('category-mix');
    const caption = table.firstElementChild as HTMLElement;
    expect(caption.tagName).toBe('CAPTION');
    expect(caption.textContent).toBe('Net spending by category, 2026-08-01 to 2026-08-31 (USD)');
    expect(within(table).getAllByRole('columnheader').length).toBeGreaterThan(0);
  });

  it.each([false, true])('shows one category list by default, with the share legend behind a disclosure (phone: %s)', async (phone) => {
    stubViewport(phone);
    // A phone opens these charts from a report's More charts link, which names the view.
    await renderReports(phone ? '/reports?month=2026-08&view=spending' : '/reports?month=2026-08');
    const table = await screen.findByTestId('category-mix');
    // The visible list carries labels, exact values and drill buttons.
    const rows = [...table.querySelectorAll<HTMLElement>('tbody [data-testid^="mix-row-"]')];
    expect(rows.length).toBeGreaterThan(1);
    const groceries = within(table).getByRole('rowheader', { name: 'Groceries' }).closest('tr')!;
    expect(within(groceries).getByRole('cell', { name: /\$/ })).toBeDefined();
    expect(within(groceries).getByRole('button', { name: 'View transactions for Groceries' })).toBeDefined();
    // The second presentation (composition legend) is closed and labelled.
    const legend = within(screen.getByTestId('spending-composition')).getByRole('list');
    const disclosure = legend.closest('details')!;
    expect(disclosure).not.toBeNull();
    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelector('summary')?.textContent).toBe('View share of each category');
    // Opening it still shows the same exact amount and its share.
    await userEvent.setup().click(within(disclosure).getByText('View share of each category'));
    expect(disclosure.open).toBe(true);
    expect(within(legend).getByText('Groceries')).toBeDefined();
  });

  it('groups month, period and report view as one control group', async () => {
    await renderReports('/reports?month=2026-08&period=3m');
    await screen.findByRole('tablist', { name: 'Report views' });
    const group = screen.getByRole('group', { name: 'Report month, period and view' });
    expect(within(group).getByRole('group', { name: 'Reports month controls' })).toBeDefined();
    expect(within(group).getByRole('group', { name: 'Report period' })).toBeDefined();
    expect(within(group).getByRole('tablist', { name: 'Report views' })).toBeDefined();
    // The period and view stay in the URL.
    await userEvent.setup().click(within(group).getByRole('tab', { name: 'Net worth' }));
    expect(document.body.dataset.location).toContain('view=networth');
    expect(document.body.dataset.location).toContain('period=3m');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('reports-tab-networth');
  });
});
