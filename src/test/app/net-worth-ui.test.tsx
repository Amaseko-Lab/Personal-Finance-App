// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { NetWorthRoute } from '../../app/net-worth/NetWorthRoute';
import { NetWorthPage } from '../../app/net-worth/NetWorthPage';
import { loadNetWorth, type NetWorthModel } from '../../app/net-worth/query';
import type { NetWorthData } from '../../app/net-worth/useNetWorth';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { month } from '../../domain/budget/month';

const SELECTED = month('2026-08');

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

function usd(value: string): Money {
  return Money.fromDecimalString(value, 'USD');
}

async function createStore(): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  return store;
}

/** Three accounts with an August movement so deltas are a mixed bag. */
async function seedNetWorth(store: Store): Promise<void> {
  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }));
  await store.accounts.create(createAccount({ id: 'acc-cc', name: 'Credit Card', type: 'credit' }));
  await store.transactions.saveMany([
    createTransaction({ id: 'obc', accountId: 'acc-checking', date: '2026-07-01', amount: usd('1000.00'), kind: 'openingBalance' }),
    createTransaction({ id: 'obs', accountId: 'acc-savings', date: '2026-07-01', amount: usd('2000.00'), kind: 'openingBalance' }),
    createTransaction({ id: 'inc', accountId: 'acc-checking', date: '2026-08-01', amount: usd('500.00'), kind: 'income', categoryId: 'salary' }),
    createTransaction({ id: 'cc', accountId: 'acc-cc', date: '2026-08-05', amount: usd('-300.00'), kind: 'expense', categoryId: 'dining' }),
  ]);
}

function renderNetWorth(store: Store, initialPath = '/net-worth?month=2026-08'): void {
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={[initialPath]}>
        <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
          <LocationProbe />
          <NetWorthRoute />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
}

/** Reads the URL search so a test can assert the month is reflected in the URL. */
function LocationProbe() {
  const location = useLocation();
  return <div data-testid="url-search">{location.search}</div>;
}

function asData(model: NetWorthModel | null, patch?: Partial<NetWorthData>): NetWorthData {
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

describe('Net worth screen — populated', () => {
  it('renders the exact model, drives keyboard point selection, reveals period deltas, and reflects the month in the URL', async () => {
    const store = await createStore();
    await seedNetWorth(store);
    const model = await loadNetWorth(store, '2026-08');
    expect(model.netWorth.minorUnits).toBe(320000n); // 1000+2000−300+500
    const lastPoint = model.points[model.points.length - 1]!;
    expect(lastPoint.point.label).toBe('Aug 2026');
    expect(lastPoint.delta.minorUnits).toBe(20000n); // vs July (3000)

    renderNetWorth(store);
    await screen.findByTestId('net-worth');
    expect(screen.getByTestId('net-worth').textContent).toBe('$3,200.00');

    // Chart/table equivalence: the exact table carries the same value as the headline.
    const table = document.getElementById('net-worth-history-table') as HTMLElement;
    expect(table).not.toBeNull();
    expect(table.textContent).toContain('Aug 2026');
    expect(table.textContent).toContain('$3,200.00');

    // No point selected yet → the deltas panel explains how to use it.
    expect(screen.getByTestId('deltas-hint')).toBeDefined();

    // Keyboard-only selection (End → last point = Aug 2026) reveals the deltas.
    const listbox = screen.getByRole('listbox');
    listbox.focus();
    fireEvent.keyDown(listbox, { key: 'End' });
    await waitFor(() => expect(screen.getByTestId('deltas-panel')).toBeDefined());

    const panel = screen.getByTestId('deltas-panel');
    expect(within(panel).getByText('Aug 2026')).toBeDefined();
    expect(within(panel).getByText(/Aug 1, 2026/)).toBeDefined();
    // Period account deltas, signed.
    expect(within(panel).getByText('+$500.00')).toBeDefined();   // Checking delta
    expect(within(panel).getByText('+$0.00')).toBeDefined();     // Savings delta (zero, signed)
    expect(within(panel).getAllByText('−$300.00').length).toBeGreaterThan(0);   // Credit delta/closing
    // Credit opening/closing show the liability honestly.
    expect(within(panel).getAllByText('−$300.00').length).toBeGreaterThan(0);

    // Drill links: each delta row → that account+period; a period-wide link exists.
    const creditDrill = within(panel).getByRole('link', { name: 'View Credit Card' });
    expect(creditDrill.getAttribute('href')).toBe('/transactions?accountId=acc-cc&status=cleared&from=2026-08-01&to=2026-08-31');
    const periodWide = within(panel).getByRole('link', { name: /View all cleared transactions this period/ });
    expect(periodWide.getAttribute('href')).toBe('/transactions?status=cleared&from=2026-08-01&to=2026-08-31');

    // Month control is reflected in the URL.
    expect(screen.getByTestId('url-search').textContent).toBe('?month=2026-08');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() => expect(screen.getByText('September 2026')).toBeDefined());
    await waitFor(() => expect(screen.getByTestId('url-search').textContent).toBe('?month=2026-09'));
  });
});

describe('Net worth screen — states', () => {
  it('shows a loading skeleton with aria-busy while the model is pending', async () => {
    const store = await createStore();
    render(
      <MemoryRouter initialEntries={['/net-worth?month=2026-08']}>
        <NetWorthPage data={asData(null, { loading: true })} />
      </MemoryRouter>,
    );
    const page = document.querySelector('.networth-page') as HTMLElement;
    expect(page.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Loading net worth…')).toBeDefined();
    await store.close();
  });

  it('surfaces a load error via ErrorNote', async () => {
    render(
      <MemoryRouter initialEntries={['/net-worth?month=2026-08']}>
        <NetWorthPage data={asData(null, { error: new Error('boom') })} />
      </MemoryRouter>,
    );
    expect(screen.getByText("We couldn't load your net worth")).toBeDefined();
    expect(screen.getByText(/boom/)).toBeDefined();
  });

  it('explains the empty new-user state', async () => {
    const store = await createStore(); // no transactions
    const model = await loadNetWorth(store, '2026-08');
    render(
      <MemoryRouter initialEntries={['/net-worth?month=2026-08']}>
        <NetWorthPage data={asData(model)} />
      </MemoryRouter>,
    );
    expect(screen.getByText('No net-worth history yet')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Go to transactions' })).toBeDefined();
  });

  it('shows a negative net worth signed and explains it', async () => {
    const store = await createStore();
    await store.accounts.create(createAccount({ id: 'acc-cc', name: 'Credit Card', type: 'credit' }));
    await store.transactions.create(
      createTransaction({ id: 'off', accountId: 'acc-cc', date: '2026-07-01', amount: usd('-200.00'), kind: 'openingBalance' }),
    );
    const model = await loadNetWorth(store, '2026-08');
    expect(model.netWorth.minorUnits).toBe(-20000n);
    render(
      <MemoryRouter initialEntries={['/net-worth?month=2026-08']}>
        <NetWorthPage data={asData(model)} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('net-worth').textContent).toBe('−$200.00');
    expect(screen.getByRole('status').textContent).toContain('negative');
  });
});