// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import type { ReactElement } from 'react';
import { month } from '../../domain/budget/month';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { OverviewPage } from '../../app/overview/OverviewPage';
import { OverviewProvider, useOverview, type OverviewData } from '../../app/overview/OverviewProvider';
import { OverviewRoute } from '../../app/overview/OverviewRoute';
import { PlanRoute } from '../../app/plan/PlanRoute';
import { loadOverview } from '../../app/overview/query';
import { basisPointsText } from '../../viz/format';
import { createScenario } from '../../app/plan/commands';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';

let stores: Store[] = [];
afterEach(async () => { cleanup(); await Promise.all(stores.map((s) => s.close())); stores = []; });

async function seeded(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await seedPortfolio(store);
  return store;
}

async function dataFor(store: Store, m = '2026-09'): Promise<OverviewData> {
  return {
    model: await loadOverview(store, m),
    loading: false,
    error: null,
    selected: month(m),
    gotoPreviousMonth: () => undefined,
    gotoNextMonth: () => undefined,
    gotoMonth: () => undefined,
    reload: async () => undefined,
  };
}

describe('Overview dashboard (roadmap Stage 17)', () => {
  it('shows net worth at market value beside the book figure', async () => {
    const store = await seeded();
    render(<MemoryRouter><OverviewPage data={await dataFor(store)} /></MemoryRouter>);
    expect(screen.getByTestId('net-worth').textContent).toBe('$70,700.00');
    expect(screen.getByTestId('net-worth-market').textContent).toBe('$79,050.00');
    expect(screen.getByTestId('net-worth-market-adjustment').textContent).toBe('+$8,350.00');
  });

  it('unifies flow, spending, budgets, goals, investments and the plan invitation', async () => {
    const store = await seeded();
    render(<MemoryRouter><OverviewPage data={await dataFor(store)} /></MemoryRouter>);
    expect(screen.getByTestId('flow-savings-rate').textContent).toBe('50.00%');
    expect(screen.getByRole('figure', { name: 'Income and spending, last 6 months' })).toBeDefined();

    const spending = screen.getByRole('region', { name: 'Where the money went' });
    const top = within(spending).getByRole('list', { name: 'Top spending categories' });
    expect(within(top).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Rent66.67%$2,000.00',
      'Groceries20.00%$600.00',
      'Dining8.33%$250.00',
      'Utilities5.00%$150.00',
    ]);
    expect(within(top).getByRole('link', { name: 'Groceries' }).getAttribute('href'))
      .toBe('/transactions?kinds=expense&status=cleared&from=2026-09-01&to=2026-09-30&category=groceries');

    const dining = screen.getByRole('progressbar', { name: 'Dining budget used' });
    expect(dining.getAttribute('aria-valuetext')).toBe('125.00% used');
    expect(dining.getAttribute('aria-valuenow')).toBe('100');
    expect(dining.className).toContain('meridian-meter--negative');
    expect(screen.getByRole('progressbar', { name: 'Groceries budget used' }).className).toContain('meridian-meter--attention');
    // Under 90% used is the neutral meter colour, never the accent (design round 3 colour rules).
    expect(screen.getByRole('progressbar', { name: 'Rent budget used' }).className).toContain('meridian-meter--meter');
    // One status per budget row, in words and money (was "Overspent by $50.00" beside a figure pair).
    expect(screen.getByTestId('budget-status-dining').textContent).toBe('$50.00 over');
    expect(screen.queryByText(/Overspent by/)).toBeNull();

    const vacation = screen.getByRole('progressbar', { name: 'Vacation funded' });
    expect(vacation.getAttribute('aria-valuetext')).toBe('12.50% funded');

    expect(screen.getByTestId('dashboard-investments-value').textContent).toBe('$40,350.00');
    expect(screen.getByTestId('dashboard-investments-gain').textContent).toBe('+$8,350.00');
    expect(screen.getByTestId('dashboard-allocation')).toBeDefined();

    expect(screen.getByRole('link', { name: 'Build a plan' }).getAttribute('href')).toBe('/plan');
  });

  it('shows the month at a glance: status line, change since last month, budget used and the first overspent category', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 16, 12)); // today is 16 September 2026
    try {
      const store = await seeded();
      const data = await dataFor(store);
      const model = data.model!;
      render(<MemoryRouter><OverviewPage data={data} /></MemoryRouter>);

      expect(screen.getByText('14 days left in the month.')).toBeDefined();
      // The change is the selected month's own movement, taken from the model's last history point.
      const change = model.netWorthHistory.points.at(-1)!.change;
      expect(screen.getByTestId('net-worth-change').textContent).toMatch(new RegExp(`${change.isNegative() ? '−' : '\\+'}\\$[\\d,]+\\.\\d\\d since August$`));

      // The lead section is named by its label; left to spend is $0.00, so there is no per-day hint.
      const glance = screen.getByRole('region', { name: 'Left to spend' });
      expect(within(glance).getByTestId('budget-remaining').textContent).toBe('$0.00');
      expect(screen.queryByTestId('daily-allowance')).toBeNull();
      const used = within(glance).getByRole('progressbar', { name: 'Budget used this month' });
      expect(used.getAttribute('aria-valuetext')).toBe(`${basisPointsText(model.budgetPulse.usedBp!)} used`);
      expect(within(glance).getByText('Dining is', { exact: false }).textContent).toBe('Dining is $50.00 over budget');
      expect(within(glance).getByRole('link', { name: 'See the purchases' }).getAttribute('href'))
        .toBe('/transactions?kinds=expense&status=cleared&from=2026-09-01&to=2026-09-30&category=dining');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the saved plan snapshot with a link to it', async () => {
    const store = await seeded();
    const scenario = await createScenario(store, 'USD', 'Base plan');
    render(<MemoryRouter><OverviewPage data={await dataFor(store)} /></MemoryRouter>);
    const plan = screen.getByRole('region', { name: 'Plan' });
    expect(within(plan).getByText(/“Base plan”/)).toBeDefined();
    expect(within(plan).getByTestId('dashboard-plan-final').textContent).toMatch(/^\$[\d,]+\.\d\d$/);
    expect(within(plan).getByRole('link', { name: 'Open the plan →' }).getAttribute('href')).toBe(`/plan?scenario=${scenario.id}`);
  });

  it('keeps a lean dashboard without investment accounts', async () => {
    const store = await createMemoryStore();
    stores.push(store);
    const { createAccount } = await import('../../domain/ledger/account');
    await store.accounts.create(createAccount({ id: 'c', name: 'Checking', type: 'checking' }));
    render(<MemoryRouter><OverviewPage data={await dataFor(store)} /></MemoryRouter>);
    expect(screen.queryByTestId('net-worth-market')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Investments' })).toBeNull();
    expect(screen.getByText('Your account is ready')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Add your first transaction' })).toBeDefined();
    expect(screen.queryByTestId('flow-savings-rate')).toBeNull();
  });
});

describe('Dashboard → Plan drill (1.0.0-rc.1 finding M1)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('opens the plan with the same projection the card shows, even from a past dashboard month', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 15)); // today is September 2026
    const user = userEvent.setup();
    const store = await seeded();
    await createScenario(store, 'USD', 'Base plan');
    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter initialEntries={['/?month=2026-08']}>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            <OverviewProvider>
              <Routes>
                <Route path="/" element={<OverviewRoute />} />
                <Route path="/plan" element={<PlanRoute />} />
              </Routes>
            </OverviewProvider>
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );
    const card = await screen.findByRole('region', { name: 'Plan' });
    expect(screen.getByText('August 2026', { exact: true })).toBeDefined();
    const cardFinal = within(card).getByTestId('dashboard-plan-final').textContent;
    const cardHorizon = within(card).getByText(/^In \d+ years/).textContent;
    await user.click(within(card).getByRole('link', { name: 'Open the plan →' }));
    const planFinal = await screen.findByTestId('plan-final-net-worth');
    expect(planFinal.textContent).toBe(cardFinal);
    expect(screen.getByTestId('plan-final').textContent).toContain(cardHorizon!.replace(/^In \d+ years · /, ''));
  });
});

describe('Overview freshness across routes', () => {
  it('re-reads the Store in the background when the route changes, so writes elsewhere show up', async () => {
    const user = userEvent.setup();
    const store = await seeded();
    function NetWorthProbe(): ReactElement {
      const { model } = useOverview();
      return <output data-testid="probe">{model === null ? 'loading' : model.netWorth.toDecimalString()}</output>;
    }
    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter initialEntries={['/?month=2026-09']}>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            <OverviewProvider>
              <NetWorthProbe />
              <Link to="/transactions">Transactions</Link>
              <Link to="/">Overview</Link>
              <Routes>
                <Route path="/" element={<p>home</p>} />
                <Route path="/transactions" element={<p>ledger</p>} />
              </Routes>
            </OverviewProvider>
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('70700.00'));
    await user.click(screen.getByRole('link', { name: 'Transactions' }));
    await store.transactions.create(createTransaction({
      id: 'late-income', accountId: 'p-checking', date: '2026-09-28', amount: Money.fromDecimalString('100', 'USD'), kind: 'income', categoryId: 'salary',
    }));
    await user.click(screen.getByRole('link', { name: 'Overview' }));
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('70800.00'));
  });
});
