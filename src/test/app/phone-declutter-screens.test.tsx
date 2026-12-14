// @vitest-environment jsdom
/**
 * Phone declutter (issue 139) for Budget, Goals, Plan, Reports, Investments
 * and Net worth: under 768px the secondary words and figures move behind a
 * tap or an icon, and nothing is lost (the old words stay as accessible names).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import { BudgetRoute } from '../../app/budget/BudgetRoute';
import { GoalsRoute } from '../../app/goals/GoalsRoute';
import { InvestmentsRoute } from '../../app/investments/InvestmentsRoute';
import { NetWorthRoute } from '../../app/net-worth/NetWorthRoute';
import { PlanPage } from '../../app/plan/PlanPage';
import { usePlan } from '../../app/plan/usePlan';
import { ReportsRoute } from '../../app/reports/ReportsRoute';
import { StoreProvider, StoreReady, useStore } from '../../app/store/StoreProvider';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { seedReports } from '../../app/store/state-reporter';
import { ToastProvider } from '../../components/ui';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { createGoal } from '../../domain/goals';
import { Quantity, UnitPrice, createHolding, createHoldingPrice } from '../../domain/investments';
import { month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

let stores: Store[] = [];

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {},
  }));
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

async function newStore(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  return store;
}

function mount(store: Store, path: string, children: ReactElement): void {
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            {children}
          </StoreReady>
        </ToastProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
}

describe('Budget on a phone', () => {
  it('shows the board hero and Ready to assign, and drops the total row and description', async () => {
    const store = await newStore();
    await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
    await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
    await store.transactions.saveMany([
      createTransaction({ id: 'in', accountId: 'chk', date: '2026-03-01', amount: usd('1000.00'), kind: 'income', status: 'cleared' }),
      createTransaction({ id: 'ex', accountId: 'chk', date: '2026-03-05', amount: usd('-30.00'), kind: 'expense', status: 'cleared', categoryId: 'food' }),
    ]);
    await store.budgetAssignments.upsert(createBudgetAssignment({ month: '2026-03', categoryId: 'food', assigned: usd('100.00'), rollover: 'none' }));
    mount(store, '/budget', <BudgetRoute initialMonth={month('2026-03')} />);
    await screen.findByRole('list', { name: 'Categories' });

    // Approved board (Budget.dc.html): one hero with what is left, then the categories.
    const hero = screen.getByTestId('budget-summary');
    expect(within(hero).getByText('Left to spend in March')).toBeTruthy();
    expect(screen.getByTestId('budget-left').textContent).toBe('70');
    expect(within(hero).getByRole('img', { name: '30% of budget used' })).toBeTruthy();
    expect(hero.textContent!.replace(/\s/g, ' ')).toContain('$30.00 spent of 100');
    // A past month has no pace line.
    expect(within(hero).queryByText(/^Day /)).toBeNull();
    // Owner's choice: Ready to assign stays on the phone page.
    expect(within(screen.getByTestId('budget-ready')).getByText('Ready to assign')).toBeTruthy();
    expect(screen.queryByText('More figures')).toBeNull();
    expect(screen.getByRole('heading', { name: 'By category', level: 2 })).toBeTruthy();

    expect(screen.queryByText('Total')).toBeNull();
    expect(document.querySelector('.meridian-page-header__description')).toBeNull();
    // The note moved behind an Info button.
    expect(screen.queryByText('Cleared cash not yet set aside for budgets or goals.')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'About Ready to assign' }));
    expect(screen.getByText('Cleared cash not yet set aside for budgets or goals.')).toBeTruthy();
    // Issue 146: no table, boxes or policy menu; each row is one button that opens the edit sheet.
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Unspent money for Food/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Food $70.00 left of $100.00' }).getAttribute('aria-haspopup')).toBe('dialog');
    expect(screen.queryByText('available')).toBeNull();
  });
});

describe('Goals on a phone', () => {
  it('shows the board: hero, Active and Done tabs, cards that open a goal, and Add money', async () => {
    const store = await newStore();
    await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
    await store.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('500'), accountId: 'chk' }));
    mount(store, '/goals', <GoalsRoute initialMonth={month('2026-08')} />);
    await screen.findByRole('region', { name: /Savings goals for/ });
    const user = userEvent.setup();

    // Header: back to More and the New goal icon; no month switcher on the phone.
    expect(screen.getByRole('link', { name: 'Back to More' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New goal' }).textContent).toBe('');
    expect(screen.queryByRole('button', { name: /Goals month controls/ })).toBeNull();
    const hero = screen.getByRole('region', { name: 'All goals' });
    expect(hero.textContent).toContain('Saved toward active goals');
    expect(hero.textContent).toContain('of USD 500 across 1 goal');
    expect(screen.getByRole('button', { name: 'Active' }).getAttribute('aria-pressed')).toBe('true');
    const card = screen.getByRole('article', { name: 'Reserve' });
    expect(within(card).getByRole('progressbar', { name: 'Reserve progress' }).getAttribute('aria-valuetext')).toBe('0% saved');
    expect(card.textContent).toContain('Checking');
    // Availability stays, behind one disclosure after the goals.
    const more = screen.getByText('Inputs and how availability is calculated').closest('details')!;
    expect(more.open).toBe(false);

    await user.click(within(card).getByRole('button', { name: 'Open Reserve' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Reserve' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit Reserve' }).textContent).toBe('');
    expect(screen.getByRole('button', { name: 'Delete Reserve' }).textContent).toBe('');
    expect(screen.getByRole('region', { name: 'Details' }).textContent).toContain('Kept in');
    expect(screen.getByText('No money added yet.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Add money' }));
    const form = await screen.findByRole('form', { name: 'Contribution for Reserve' });
    await user.type(within(form).getByLabelText('Amount to add'), '500');
    expect(within(form).getByText('This reaches your goal')).toBeTruthy();
    await user.click(within(form).getByRole('button', { name: 'Add USD 500' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Reserve reached' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'See my goals' }));
    await user.click(await screen.findByRole('button', { name: 'Done' }));
    expect(screen.getByRole('article', { name: 'Reserve' }).textContent).toContain('USD 500 reached');
  });

  it('creates a goal from the board form with date and account chips', async () => {
    const store = await newStore();
    await store.accounts.create(createAccount({ id: 'sav', name: 'Savings', type: 'savings' }));
    mount(store, '/goals', <GoalsRoute initialMonth={month('2026-08')} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'New goal' }));
    const form = screen.getByRole('form', { name: 'Goal form' });
    expect(screen.getByRole('heading', { level: 1, name: 'New goal' })).toBeTruthy();
    await user.type(within(form).getByLabelText('What are you saving for?'), 'New laptop');
    await user.type(within(form).getByLabelText('Amount (USD)'), '2400');
    await user.click(within(form).getByRole('button', { name: 'In 6 months' }));
    await user.click(within(form).getByRole('button', { name: 'Savings' }));
    expect(within(form).getByText('USD 400 a month')).toBeTruthy();
    await user.click(within(form).getByRole('button', { name: 'Create goal' }));
    const card = await screen.findByRole('article', { name: 'New laptop' });
    expect(card.textContent).toContain('Savings');
    expect(card.textContent).toContain('About USD 400 a month');
  });
});

describe('Plan on a phone', () => {
  function Harness(): ReactElement {
    return <PlanPage data={usePlan(useStore(), month('2026-10'))} />;
  }

  it('keeps the disclaimer as a short line plus Info, and opens assumptions and events from buttons', async () => {
    const store = await newStore();
    await seedPortfolio(store);
    mount(store, '/plan', <Harness />);
    await screen.findByTestId('plan-final');
    const user = userEvent.setup();

    expect(screen.getByText('Not financial advice.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'About this plan' }));
    expect(screen.getByText(/not a prediction, and not financial advice/)).toBeTruthy();

    expect(screen.queryByLabelText('Scenario name')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Adjust assumptions' }));
    expect(screen.getByLabelText('Scenario name')).toBeTruthy();
    expect(screen.getByLabelText("Income after retiring (today's money)")).toBeTruthy();

    expect(screen.queryByRole('form', { name: 'Add a planned event' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add event' }));
    expect(screen.getByRole('form', { name: 'Add a planned event' })).toBeTruthy();

    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    // "Where this starts" is inside the one collapsed details area.
    expect(screen.getByText('Where this starts').closest('details')!.open).toBe(false);
    // The exact projection table is screen-reader-only.
    expect(document.querySelector('.meridian-chart__sr-only #plan-projection-table')).not.toBeNull();
  });
});

describe('Plan page order on a phone', () => {
  function Harness(): ReactElement {
    return <PlanPage data={usePlan(useStore(), month('2026-10'))} />;
  }

  it('shows the forecast card with the plot inside, Edit assumptions and the milestones before one named details area, all before the editor', async () => {
    const store = await newStore();
    await seedPortfolio(store);
    mount(store, '/plan', <Harness />);
    const lead = await screen.findByTestId('plan-final');
    const user = userEvent.setup();
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    // The approved board's forecast card: horizon, the figure, today's net worth and the chart inside it.
    expect(lead.textContent).toMatch(/Net worth in \d+ years, if you stick to your plan/);
    expect(lead.textContent).toMatch(/Today USD /);
    expect(lead.textContent).toMatch(/in today's money/);
    expect(lead.textContent).toMatch(/Independent by|Not independent within/);
    const edit = screen.getByRole('button', { name: 'Edit assumptions' });
    const plot = screen.getByRole('group', { name: /Projected net worth.*arrow keys/ });
    const milestones = screen.getByTestId('plan-milestones');
    const details = screen.getByText('More figures and how this is calculated').closest('details')!;
    const editor = screen.getByRole('complementary', { name: 'Assumptions' });
    expect(lead.contains(plot)).toBe(true);
    expect(follows(lead, edit)).toBe(true);
    expect(follows(edit, milestones)).toBe(true);
    expect(screen.getByRole('heading', { level: 2, name: 'What the plan includes' })).toBeTruthy();
    expect(follows(milestones, details)).toBe(true);
    expect(follows(details, editor)).toBe(true);
    // The secondary values and the method are behind the one named area, closed, and still exact.
    expect(details.open).toBe(false);
    for (const id of ['plan-start', 'plan-fi', 'plan-surplus']) expect(details.contains(screen.getByTestId(id))).toBe(true);
    expect(within(details).getByText('How this is calculated')).toBeTruthy();
    // The disclaimer stays reachable.
    expect(screen.getByRole('button', { name: 'About this plan' })).toBeTruthy();
    // Edit assumptions opens the editor and moves focus to it.
    expect(screen.queryByLabelText('Scenario name')).toBeNull();
    // While the editor is closed the button says so (aria-controls points at a panel that is not rendered yet).
    expect(edit.getAttribute('aria-expanded')).toBe('false');
    await user.click(edit);
    expect(edit.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('Scenario name')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Assumptions editor' }));
  });
});

describe('Reports on a phone', () => {
  afterEach(() => vi.useRealTimers());

  it('follows the board: monthly list, one month report, export and More charts', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 8, 15));
    const store = await newStore();
    await seedReports(store);
    mount(store, '/reports', <ReportsRoute />);
    const user = userEvent.setup();

    expect(await screen.findByRole('heading', { level: 1, name: 'Reports' })).toBeTruthy();
    const tabs = within(await screen.findByRole('group', { name: 'Report period' }, { timeout: 4000 }));
    expect(tabs.getByRole('button', { name: 'Monthly' }).getAttribute('aria-pressed')).toBe('true');
    const months = within(await screen.findByRole('list', { name: 'Monthly reports' }));
    const august = months.getByRole('button', { name: 'August 2026: kept 81.7%' });
    expect(august.textContent).toContain('In 4,000 · Out 731.11');
    expect(screen.getByText("September's report is ready on 1 October.")).toBeTruthy();

    await user.click(august);
    expect(await screen.findByRole('heading', { level: 1, name: 'August 2026' })).toBeTruthy();
    expect((await screen.findByTestId('report-kept')).textContent).toBe('3,268.89');
    expect(screen.getByText('81.7% of what came in')).toBeTruthy();
    expect(screen.getByTestId('report-in').textContent).toBe('4,000');
    expect(screen.getByTestId('report-out').textContent).toBe('731.11');
    expect(screen.getByRole('heading', { level: 2, name: 'Where it went' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Groceries USD [\d,.]+, open in Activity$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'More charts' }).getAttribute('href')).toBe('/reports?month=2026-08&view=spending');

    await user.click(screen.getByRole('button', { name: 'Export this report' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Export report' }));
    expect(sheet.getByRole('button', { name: 'August 2026' }).getAttribute('aria-pressed')).toBe('true');
    expect(sheet.getByRole('button', { name: 'Create file' })).toBeTruthy();
    await user.click(sheet.getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: 'Back to Reports' }));
    expect(await screen.findByRole('list', { name: 'Monthly reports' })).toBeTruthy();
    await user.click(within(screen.getByRole('group', { name: 'Report period' })).getByRole('button', { name: 'Yearly' }));
    expect(await screen.findByRole('button', { name: /^Open the report for / })).toBeTruthy();
  });

  it('keeps the detailed charts behind More charts, with short period and tab names', async () => {
    const store = await newStore();
    await seedReports(store);
    mount(store, '/reports?month=2026-08&view=spending', <ReportsRoute />);
    await screen.findByTestId('category-mix');
    const user = userEvent.setup();

    for (const name of ['3M', 'YTD', '12M']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Cash flow' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Spending by category' })).toBeTruthy();

    const first = within(screen.getByTestId('category-mix')).getAllByRole('button')[0]!;
    expect(first.textContent).toBe('');
    expect(first.getAttribute('aria-label')).toMatch(/^View transactions for /);
    await user.click(first);
    const drill = await screen.findByTestId('reports-drill');
    expect(within(drill).getByRole('link', { name: 'Open in ledger' })).toBeTruthy();
    expect(within(drill).getAllByRole('link')).toHaveLength(1);
    expect(within(drill).getByRole('button', { name: 'Close' }).textContent).toBe('');

    await user.click(screen.getByRole('tab', { name: 'Net worth' }));
    const types = (await screen.findByText('By account type')).closest('details')!;
    expect(types.open).toBe(false);
    expect(within(types).queryByText('Class')).toBeNull();
  });
});

describe('Investments on a phone', () => {
  it('filters holdings locally without changing the account or portfolio totals', async () => {
    const store = await newStore();
    await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
    for (const id of ['stocks', 'bonds'] as const) {
      await store.holdings.create(createHolding({
        id, accountId: 'inv', assetClass: id, name: `My ${id}`, quantity: Quantity.fromDecimalString('2'), currency: 'USD',
      }));
      await store.holdingPrices.upsert(createHoldingPrice({ holdingId: id, date: '2026-09-01', price: UnitPrice.fromDecimalString('10', 'USD') }));
    }
    mount(store, '/investments', <InvestmentsRoute />);
    const filters = within(await screen.findByRole('group', { name: 'Filter holdings in Brokerage' }));
    const user = userEvent.setup();
    await user.click(filters.getByRole('button', { name: 'Bonds' }));
    expect(screen.queryByText('My stocks')).toBeNull();
    expect(screen.getByText('My bonds')).toBeDefined();
    expect(screen.getByTestId('investments-total').textContent).toBe('$40.00');
    expect(screen.getByTestId('holdings-value-inv').textContent).toBe('$40.00');
    await user.click(filters.getByRole('button', { name: 'All' }));
    expect(screen.getByText('My stocks')).toBeDefined();
  });

  it('opens Add holding from a + button and keeps the net-worth caveat behind Info', async () => {
    const store = await newStore();
    await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
    await store.holdings.create(createHolding({ id: 'h1', accountId: 'inv', name: 'Index fund', quantity: Quantity.fromDecimalString('2'), currency: 'USD' }));
    await store.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h1', date: '2026-09-01', price: UnitPrice.fromDecimalString('10', 'USD') }));
    mount(store, '/investments', <InvestmentsRoute />);
    await screen.findByTestId('investments-total');
    const user = userEvent.setup();

    expect(screen.queryByTestId('investments-net-worth-note')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'About net worth' }));
    expect(screen.getByTestId('investments-net-worth-note').textContent).toContain('not included in net worth');

    expect(screen.queryByRole('form', { name: /Add a holding/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add holding' }));
    expect(screen.getByRole('form', { name: /Add a holding/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form', { name: /Add a holding/ })).toBeNull();

    expect(screen.getByRole('button', { name: 'Edit Index fund' }).textContent).toBe('');
    expect(screen.getByRole('button', { name: 'Prices for Index fund' }).textContent).toBe('Prices');
    expect(screen.getByText('Ledger balance')).toBeTruthy();
    expect(screen.getByText('More figures')).toBeTruthy();
    // Cost basis sits behind the row's details tap.
    const details = screen.getByRole('button', { name: 'Details for Index fund' });
    expect(details.getAttribute('aria-expanded')).toBe('false');
    await user.click(details);
    expect(details.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows each holding as a board row: units under the name, the gain under the value, Add holding last', async () => {
    const store = await newStore();
    await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
    await store.holdings.create(createHolding({ id: 'h1', accountId: 'inv', name: 'Index fund', symbol: 'IDX', quantity: Quantity.fromDecimalString('2'), currency: 'USD', costBasis: usd('16.00') }));
    await store.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h1', date: '2026-09-01', price: UnitPrice.fromDecimalString('10', 'USD') }));
    mount(store, '/investments', <InvestmentsRoute />);
    await screen.findByTestId('investments-total');

    const row = screen.getByRole('row', { name: /Index fund/ });
    expect(row.querySelector('.investments-holding__meta')?.textContent).toBe('IDX · 2 units');
    // Quantity and price wait behind Details; the value and its gain stay in view.
    expect(within(row).getByText('2', { selector: 'td' }).hidden).toBe(true);
    expect(screen.getByTestId('holding-value-h1').textContent).toBe('$20.00');
    const change = row.querySelector('.investments-holding__change');
    expect(change?.classList.contains('investments-holding__change--up')).toBe(true);
    expect(change?.textContent).toBe('▲ Gain 25.00%');

    // Add holding is a full-width row after the holdings table, not a header icon.
    const add = screen.getByRole('button', { name: 'Add holding' });
    expect(add.textContent).toBe('Add holding');
    expect(row.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Net worth on a phone', () => {
  it('shows the matching account movements for older points and reuses loaded history', async () => {
    const store = await newStore();
    await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
    await store.transactions.create(createTransaction({
      id: 'ob', accountId: 'chk', date: '2023-01-01', amount: usd('1000.00'), kind: 'openingBalance',
    }));
    const reads = vi.spyOn(store.transactions, 'list');
    mount(store, '/net-worth?month=2026-08', <NetWorthRoute />);
    const user = userEvent.setup();
    const all = await screen.findByRole('button', { name: 'All time' });
    await user.click(all);
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(44));
    screen.getByRole('listbox').focus();
    await user.keyboard('{Home}');
    expect(screen.getByTestId('deltas-panel').textContent).toContain('Jan 2023');
    const loaded = reads.mock.calls.length;
    await user.click(screen.getByRole('button', { name: '1 month' }));
    expect(screen.getByTestId('deltas-panel').textContent).toContain('Aug 2026');
    await user.click(all);
    expect(reads.mock.calls).toHaveLength(loaded);
  });

  it('opens the newest month, shows Account and Change, and keeps Opening and Closing behind a tap', async () => {
    const store = await newStore();
    await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
    await store.transactions.saveMany([
      createTransaction({ id: 'ob', accountId: 'chk', date: '2026-07-01', amount: usd('1000.00'), kind: 'openingBalance' }),
      createTransaction({ id: 'inc', accountId: 'chk', date: '2026-08-01', amount: usd('500.00'), kind: 'income' }),
    ]);
    mount(store, '/net-worth?month=2026-08', <NetWorthRoute />);
    await waitFor(() => expect(screen.queryByTestId('deltas-panel')).not.toBeNull());
    expect(screen.queryByTestId('deltas-hint')).toBeNull();

    const panel = screen.getByTestId('deltas-panel');
    expect(within(panel).queryByRole('columnheader', { name: 'Opening' })).toBeNull();
    expect(within(panel).getByRole('columnheader', { name: 'Change' })).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'All transactions' })).toBeTruthy();
    expect(within(panel).getByRole('link', { name: 'View Checking' }).textContent).toBe('');
    await userEvent.setup().click(within(panel).getByRole('button', { name: /More figures/ }));
    expect(within(panel).getByRole('columnheader', { name: 'Opening' })).toBeTruthy();
    expect(within(panel).getByRole('columnheader', { name: 'Closing' })).toBeTruthy();

    expect(document.querySelector('.meridian-page-header__description')).toBeNull();
    expect(screen.getByTestId('net-worth-headline').textContent).toMatch(/^As of|^\$/);
  });
});
