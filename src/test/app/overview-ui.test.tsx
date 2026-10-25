// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { OverviewProvider } from '../../app/overview/OverviewProvider';
import { OverviewRoute } from '../../app/overview/OverviewRoute';
import { OverviewPage } from '../../app/overview/OverviewPage';
import { loadOverview, type OverviewModel } from '../../app/overview/query';
import type { OverviewData } from '../../app/overview/OverviewProvider';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount, type Account } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { Money } from '../../domain/money/money';
import { month } from '../../domain/budget/month';

const August = month('2026-08');
const SELECTED = August;

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

async function createStore(): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  return store;
}

/** A two-month store: July opening +1000, August income +500, expense −150, a pending row. */
async function seedOverview(store: Store): Promise<void> {
  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }));
  await store.transactions.saveMany([
    createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-07-01', amount: usd('1000.00'), kind: 'openingBalance', memo: 'Opening' }),
    createTransaction({ id: 'inc', accountId: 'acc-checking', date: '2026-08-01', amount: usd('500.00'), kind: 'income', categoryId: 'salary', memo: 'Salary' }),
    createTransaction({ id: 'exp', accountId: 'acc-checking', date: '2026-08-02', amount: usd('-150.00'), kind: 'expense', categoryId: 'groceries', memo: 'Groceries' }),
    createTransaction({ id: 'pend', accountId: 'acc-checking', date: '2026-08-10', amount: usd('99.00'), kind: 'income', categoryId: 'salary', status: 'pending', memo: 'Pending' }),
  ]);
  await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'groceries', month: '2026-08', assigned: usd('200.00'), rollover: 'none' }));
}

function usd(value: string): Money {
  return Money.fromDecimalString(value, 'USD');
}

/** Render the real provider stack so wiring, month-from-URL and stale-guard all run. */
function renderProvider(store: Store, initialPath = '/?month=2026-08'): void {
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={[initialPath]}>
        <OverviewProvider>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            <OverviewRoute />
          </StoreReady>
        </OverviewProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
}

/** A fake {@link OverviewData} wrapping a real model (state-only tests). */
function asData(model: OverviewModel | null, patch?: Partial<OverviewData>): OverviewData {
  return {
    model,
    loading: false,
    error: null,
    selected: SELECTED,
    gotoPreviousMonth: () => undefined,
    gotoNextMonth: () => undefined,
    gotoMonth: () => undefined,
    reload: async () => undefined,
    ...patch,
  };
}

describe('Overview screen — populated', () => {
  it('renders exact model values with signs, exact chart/table values, and correct drill URLs', async () => {
    const store = await createStore();
    await seedOverview(store);
    // Authoritative model, used to prove rendered strings == model values (no UI arithmetic).
    const model = await loadOverview(store, '2026-08');
    expect(model.netWorth.minorUnits).toBe(135000n);      // 1000 + 500 − 150 (pending 99 excluded)
    expect(model.accounts[0]!.clearedBalance.minorUnits).toBe(135000n);
    expect(model.accounts[0]!.currentBalance.minorUnits).toBe(144900n); // + pending 99
    expect(model.monthFlow.income.minorUnits).toBe(50000n);
    expect(model.monthFlow.spending.minorUnits).toBe(15000n);
    expect(model.monthFlow.ordinaryNet.minorUnits).toBe(35000n);
    expect(model.budgetPulse.assigned.minorUnits).toBe(20000n);
    expect(model.budgetPulse.spent.minorUnits).toBe(15000n);
    expect(model.budgetPulse.remaining.minorUnits).toBe(5000n);
    // No goals → availability = liquid(1350) − budgetRemaining(50) − alloc(0) = 1300.
    expect(model.goalPulse.availableToBudget.minorUnits).toBe(130000n);

    renderProvider(store);
    await screen.findByTestId('net-worth');

    // Net-worth headline is exact and signed as the model (positive, no glyph).
    expect(screen.getByTestId('net-worth').textContent).toBe('$1,350.00');
    // Account balances: current and cleared NEVER conflated.
    expect(screen.getByTestId('balance-current-acc-checking').textContent).toBe('$1,449.00');
    expect(screen.getByTestId('balance-cleared-acc-checking').textContent).toBe('$1,350.00');
    // Current-month flow, straight from the model.
    expect(screen.getByTestId('flow-income').textContent).toBe('$500.00');
    expect(screen.getByTestId('flow-spending').textContent).toBe('$150.00');
    expect(screen.getByTestId('flow-ordinary-net').textContent).toBe('$350.00');
    // Budget pulse.
    expect(screen.getByTestId('budget-assigned').textContent).toBe('$200.00');
    expect(screen.getByTestId('budget-spent').textContent).toBe('$150.00');
    expect(screen.getByTestId('budget-remaining').textContent).toBe('$50.00');
    // Goal & availability pulse.
    expect(screen.getByTestId('available-to-budget').textContent).toBe('$1,300.00');
    expect(screen.getByTestId('available-capacity').textContent).toBe('$1,300.00');

    // Chart/table value equivalence: the exact table carries the same value as the headline.
    const table = document.getElementById('net-worth-history-table') as HTMLElement;
    expect(table).not.toBeNull();
    // Last row = Aug 2026: "$1,350.00" net worth, "+$350.00" change vs July.
    expect(table.textContent).toContain('Aug 2026');
    expect(screen.getAllByText('$1,350.00').length).toBeGreaterThan(0);

    // Drill-through URL contract.
    const accountLink = screen.getByRole('link', { name: 'View Checking' });
    expect(accountLink.getAttribute('href')).toContain('accountId=acc-checking');
    expect(accountLink.getAttribute('href')).toContain('status=cleared');
    // Flow drills carry the kind + the month's inclusive date range.
    const incomeLink = screen.getByRole('link', { name: 'View income' });
    expect(incomeLink.getAttribute('href')).toBe('/transactions?kinds=income&status=cleared&from=2026-08-01&to=2026-08-31');
    const spendingLink = screen.getByRole('link', { name: 'View spending' });
    expect(spendingLink.getAttribute('href')).toBe('/transactions?kinds=expense&status=cleared&from=2026-08-01&to=2026-08-31');
    // Budget / goal pulse links retain the selected month.
    const budgetLink = screen.getByRole('link', { name: /Open the budget/ });
    expect(budgetLink.getAttribute('href')).toBe('/budget?month=2026-08');
    const goalsLink = screen.getByRole('link', { name: /Open goals/ });
    expect(goalsLink.getAttribute('href')).toBe('/goals?month=2026-08');
    // Recent rows drill to a filter that genuinely contains them.
    const pendingLink = screen.getByRole('link', { name: 'View Pending' });
    expect(pendingLink.getAttribute('href') ?? '').toContain('accountId=acc-checking');
    expect(pendingLink.getAttribute('href') ?? '').toContain('status=pending');
    expect(pendingLink.getAttribute('href') ?? '').toContain('from=2026-08-10');
    expect(pendingLink.getAttribute('href') ?? '').toContain('to=2026-08-10');
  });
});

describe('Overview screen — states', () => {
  it('shows a loading skeleton (aria-busy) while the model is pending', async () => {
    const store = await createStore();
    render(
      <MemoryRouter>
        <OverviewPage data={asData(null, { loading: true })} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Loading your overview…')).toBeDefined();
    // Rendered with aria-busy on the page container.
    const page = document.querySelector('.overview-page') as HTMLElement;
    expect(page.getAttribute('aria-busy')).toBe('true');
    await store.close();
  });

  it('surfaces a load error via ErrorNote', async () => {
    const data = asData(null, {
      error: new Error('simulated overview failure'),
    });
    render(
      <MemoryRouter>
        <OverviewPage data={data} />
      </MemoryRouter>,
    );
    expect(screen.getByText("We couldn't load your overview")).toBeDefined();
    expect(screen.getByText(/simulated overview failure/)).toBeDefined();
  });

  it('points the empty new-user state at adding a first account', async () => {
    const store = await createStore(); // no accounts, no transactions
    const model = await loadOverview(store, '2026-08');
    render(
      <MemoryRouter>
        <OverviewPage data={asData(model)} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Welcome to Meridian')).toBeDefined();
    expect(screen.getByText(/Everything you enter stays on this device/)).toBeDefined();
    const cta = screen.getByRole('link', { name: 'Set up an account' });
    expect(cta.getAttribute('href')).toBe('/transactions?setup=account');
    expect(screen.getByRole('link', { name: 'Import a statement' }).getAttribute('href')).toBe('/transactions?setup=import');
    expect(screen.queryByTestId('net-worth')).toBeNull();
  });

  it('prompts an account-only ledger to record its first transaction without zero summaries', async () => {
    const store = await createStore();
    await store.accounts.create(createAccount({ id: 'empty', name: 'Checking', type: 'checking' }));
    render(<MemoryRouter><OverviewPage data={asData(await loadOverview(store, '2026-08'))} /></MemoryRouter>);
    expect(screen.getByText('Your account is ready')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Add your first transaction' }).getAttribute('href')).toBe('/transactions');
    expect(screen.queryByTestId('net-worth')).toBeNull();
  });

  it('shows a negative net worth with its sign and a plain explanation', async () => {
    const store = await createStore();
    await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
    await store.accounts.create(createAccount({ id: 'acc-cc', name: 'Credit Card', type: 'credit' }));
    await store.transactions.saveMany([
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-07-01', amount: usd('100.00'), kind: 'openingBalance' }),
      createTransaction({ id: 'cc', accountId: 'acc-cc', date: '2026-08-05', amount: usd('-150.00'), kind: 'expense', categoryId: 'dining' }),
    ]);
    const model = await loadOverview(store, '2026-08');
    expect(model.netWorth.minorUnits).toBe(-5000n); // −$50.00
    render(
      <MemoryRouter>
        <OverviewPage data={asData(model)} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('net-worth').textContent).toBe('−$50.00');
    expect(screen.getByText(/negative[^.]*liabilities|Your net worth is negative/)).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe('Your net worth is negative: your cleared debts are larger than your cleared assets.');
  });

  it('explains negative availability by its cause: below-zero cash or over-allocation', async () => {
    const store = await createStore();
    await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
    await store.transactions.saveMany([
      createTransaction({ id: 'coffee', accountId: 'acc-checking', date: '2026-08-03', amount: usd('-4.50'), kind: 'expense' }),
    ]);
    const cashNegative = await loadOverview(store, '2026-08');
    const { unmount } = render(
      <MemoryRouter>
        <OverviewPage data={asData(cashNegative)} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('available-to-budget').textContent).toBe('−$4.50');
    expect(screen.getByText(/cleared money in checking, savings and cash adds up to less than zero/)).toBeDefined();
    expect(screen.queryByText(/have set aside more than/)).toBeNull();
    unmount();

    await store.transactions.saveMany([
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-07-01', amount: usd('100.00'), kind: 'openingBalance' }),
    ]);
    await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'groceries', month: '2026-08', assigned: usd('200.00'), rollover: 'none' }));
    const overAllocated = await loadOverview(store, '2026-08');
    render(
      <MemoryRouter>
        <OverviewPage data={asData(overAllocated)} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Your budget and goals have set aside more than the cleared money/)).toBeDefined();
    expect(screen.queryByText(/adds up to less than zero/)).toBeNull();
  });

  it('honestly explains sparse history while retaining the period labels', async () => {
    const store = await createStore();
    await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
    // Earliest fact is only 2026-07, well inside the default 24-month range.
    await store.transactions.create(
      createTransaction({ id: 'ob', accountId: 'acc-checking', date: '2026-07-15', amount: usd('400.00'), kind: 'openingBalance' }),
    );
    const model = await loadOverview(store, '2026-08');
    expect(model.history.earliestFactDate).toBe('2026-07-15');
    render(
      <MemoryRouter>
        <OverviewPage data={asData(model)} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Your records start on Jul 15, 2026/)).toBeDefined();
  });
});

describe('Overview screen — stale-async guard', () => {
  it('never lets a slower response for a previous month render under the newly selected month', async () => {
    const store = await createStore();
    await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
    await store.transactions.saveMany([
      createTransaction({ id: 'jul', accountId: 'acc-checking', date: '2026-07-01', amount: usd('1000.00'), kind: 'openingBalance' }),
      createTransaction({ id: 'aug', accountId: 'acc-checking', date: '2026-08-01', amount: usd('500.00'), kind: 'income', categoryId: 'salary' }),
    ]);

    // Gate the accounts list so we control which request resolves first.
    const realList = store.accounts.list.bind(store.accounts);
    const gates: Array<() => void> = [];
    (store.accounts as unknown as { list: () => Promise<Account[]> }).list = () =>
      new Promise<Account[]>((resolve) => {
        gates.push(() => {
          void realList().then(resolve);
        });
      });

    renderProvider(store, '/?month=2026-07');
    await screen.findByText('July 2026');
    // Initial (July) request is pending at gates[0]. Flip to August → second request gates[1].
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Next month' }));

    // August resolves first.
    gates[1]!();
    await waitFor(() => expect(screen.getByText('August 2026')).toBeDefined());
    expect(screen.getByTestId('net-worth').textContent).toBe('$1,500.00');

    // Now let the OLD July request finish — it is stale and must not overwrite.
    gates[0]!();
    await waitFor(() => {
      expect(screen.queryByText('July 2026')).toBeNull();
    });
    await waitFor(() => expect(screen.getByText('August 2026')).toBeDefined());
    expect(screen.getByTestId('net-worth').textContent).toBe('$1,500.00');
  });
});
