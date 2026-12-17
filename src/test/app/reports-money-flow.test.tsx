// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ReportsRoute } from '../../app/reports/ReportsRoute';
import { seedReports } from '../../app/store/state-reporter';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';

let stores: Store[] = [];
afterEach(async () => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); await Promise.all(stores.map((s) => s.close())); stores = []; });

const phone = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));

function Probe(): null {
  const location = useLocation();
  document.body.dataset.location = `${location.pathname}${location.search}`;
  return null;
}

async function renderReports(path: string): Promise<void> {
  const store = await createMemoryStore(); stores.push(store);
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

describe('phone Money in/out (Meridian redesign)', () => {
  it('shows the month net, six month bars, and switches between money in and money out', async () => {
    phone();
    // "This month" is September 2026, so the bars run April to September.
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 8, 15, 12));
    const user = userEvent.setup();
    await renderReports('/reports?month=2026-08&view=flow');
    expect(await screen.findByRole('heading', { level: 1, name: 'Money in/out' })).toBeDefined();
    expect((await screen.findByTestId('money-flow-net')).textContent).toContain('+$3,268.89');

    const bars = screen.getByRole('group', { name: 'Choose a month' });
    const months = within(bars).getAllByRole('button');
    expect(months).toHaveLength(6);
    const pressed = months.filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
    expect(pressed[0]!.getAttribute('aria-label')).toMatch(/^August 2026: money in \$[\d,.]+, money out \$[\d,.]+$/);

    const switcher = screen.getByRole('group', { name: 'Show breakdown for' });
    const moneyIn = within(switcher).getByRole('button', { name: /Money in/ });
    const moneyOut = within(switcher).getByRole('button', { name: /Money out/ });
    expect(moneyOut.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('region', { name: 'Money out by category' })).toBeDefined();
    await user.click(moneyIn);
    expect(moneyIn.getAttribute('aria-pressed')).toBe('true');
    const incomeList = screen.getByRole('region', { name: 'Money in by category' });
    for (const link of within(incomeList).getAllByRole('link')) expect(link.getAttribute('href')).toContain('/transactions');

    await user.click(months[0]!);
    expect(document.body.dataset.location).toContain('month=2026-04');
    expect(document.body.dataset.location).toContain('view=flow');
  });

  it('keeps later months in view and the screen up when an earlier month is picked', async () => {
    phone();
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 8, 15, 12));
    const user = userEvent.setup();
    await renderReports('/reports?month=2026-09&view=flow');
    await screen.findByTestId('money-flow-net');
    const ticks = () => within(screen.getByRole('group', { name: 'Choose a month' })).getAllByRole('button')
      .map((b) => b.getAttribute('aria-label')!.split(':')[0]);
    expect(ticks()).toEqual(['April 2026', 'May 2026', 'June 2026', 'July 2026', 'August 2026', 'September 2026']);

    await user.click(within(screen.getByRole('group', { name: 'Choose a month' })).getByRole('button', { name: /^June 2026/ }));
    // The pick shows straight away and the screen never drops to the loading skeleton.
    expect(within(screen.getByRole('group', { name: 'Choose a month' })).getByRole('button', { name: /^June 2026/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Loading reports…')).toBeNull();
    await screen.findByText('Jun 2026');
    expect(ticks()).toEqual(['April 2026', 'May 2026', 'June 2026', 'July 2026', 'August 2026', 'September 2026']);
  });

  it('lists the month latest transactions, each opening its details', async () => {
    phone();
    await renderReports('/reports?month=2026-08&view=flow');
    const latest = await screen.findByRole('heading', { level: 2, name: 'Latest transactions' });
    const section = latest.closest('section')!;
    const links = within(section).getAllByRole('link').filter((l) => l.getAttribute('href') === '/transactions');
    expect(links.length).toBeGreaterThan(0);
    expect(links.length).toBeLessThanOrEqual(5);
  });

  it('shows the wider Income & cash flow view for view=flow on a wide screen', async () => {
    await renderReports('/reports?month=2026-08&view=flow');
    const tabs = await screen.findByRole('tablist', { name: 'Report views' });
    expect(within(tabs).getByRole('tab', { name: 'Income & cash flow' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('group', { name: 'Choose a month' })).toBeNull();
  });
});
