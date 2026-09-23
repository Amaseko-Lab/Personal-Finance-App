// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import { DataRevisionProvider, useDataInvalidation } from '../../app/store/data-revision';
import { OverviewPage } from '../../app/overview/OverviewPage';
import type { OverviewData } from '../../app/overview/OverviewProvider';
import { loadOverview } from '../../app/overview/query';
import { PRIMARY_NAV, SECONDARY_NAV } from '../../app/shell/nav';
import { month } from '../../domain/budget/month';
import { InvestmentsRoute } from '../../app/investments/InvestmentsRoute';
import { InvestmentsPage } from '../../app/investments/InvestmentsPage';
import type { InvestmentsData } from '../../app/investments/useInvestments';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { Quantity, UnitPrice, createHolding, createHoldingPrice } from '../../domain/investments';

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

async function renderInvestments(seed?: (store: Store) => Promise<void>): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  if (seed !== undefined) await seed(store);
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/investments']}>
        <StoreReady loading={<div>opening store</div>} failed={(error) => <div>{error.message}</div>}>
          <InvestmentsRoute />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByTestId('investments-total');
  return store;
}

async function brokerage(store: Store): Promise<void> {
  await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await store.transactions.createTransfer([
    createTransaction({ id: 'o', accountId: 'chk', date: '2026-09-01', amount: Money.fromDecimalString('-1000.00'), kind: 'transfer', transferId: 'tr' }),
    createTransaction({ id: 'i', accountId: 'inv', date: '2026-09-01', amount: Money.fromDecimalString('1000.00'), kind: 'transfer', transferId: 'tr' }),
  ]);
}

const region = (name: RegExp | string) => screen.getByRole('region', { name });

describe('Investments screen', () => {
  it('shows an honest empty state with no investment accounts', async () => {
    await renderInvestments(async (s) => {
      await s.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Investments' })).toBeDefined();
    expect(screen.getByText('No investment accounts yet')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open Settings →' }).getAttribute('href')).toBe('/settings');
    expect(screen.getByTestId('investments-total').textContent).toBe('$0.00');
    expect(screen.getByTestId('investments-net-worth-note').textContent).toMatch(/not included in net worth/);
  });

  it('shows an investment account with no holdings and its separate ledger balance', async () => {
    await renderInvestments(brokerage);
    const account = region(/^Brokerage/);
    expect(within(account).getByText('No holdings in this account yet.')).toBeDefined();
    expect(within(account).getByText('Ledger balance (counted in net worth)')).toBeDefined();
    expect(screen.getByTestId('ledger-balance-inv').textContent).toBe('$1,000.00');
    expect(screen.getByTestId('holdings-value-inv').textContent).toBe('$0.00');
    // A checking account is never listed as an investment account.
    expect(screen.queryByRole('region', { name: /^Checking/ })).toBeNull();
  });

  it('creates a fractional holding, prices it and shows the exact value', async () => {
    const user = userEvent.setup();
    const store = await renderInvestments(brokerage);
    const account = region(/^Brokerage/);
    const add = within(account).getByRole('form', { name: 'Add a holding to Brokerage' });
    await user.type(within(add).getByLabelText('Holding name'), 'Total market');
    await user.type(within(add).getByLabelText('Symbol (optional)'), 'VTI');
    await user.type(within(add).getByLabelText('Quantity'), '1.5');
    await user.click(within(add).getByRole('button', { name: 'Add holding' }));

    await screen.findByRole('status');
    expect(screen.getByRole('status').textContent).toBe('Holding added.');
    const table = within(account).getByRole('table', { name: 'Holdings in Brokerage' });
    const row = within(table).getByRole('row', { name: /Total market/ });
    expect(within(row).getByText('VTI')).toBeDefined();
    expect(within(row).getByText('1.5')).toBeDefined();
    expect(within(row).getByText('No price')).toBeDefined();
    expect(within(row).getByText('Not valued')).toBeDefined();
    expect(within(table).getByText(/excludes 1 holding without a price/)).toBeDefined();
    expect(screen.getByText(/1 holding without a price is not included/)).toBeDefined();

    // Enter a manual price.
    await user.click(within(row).getByRole('button', { name: 'Prices for Total market' }));
    const prices = within(account).getByRole('region', { name: 'Prices for Total market' });
    const priceForm = within(prices).getByRole('form', { name: 'Record a price for Total market' });
    await user.clear(within(priceForm).getByLabelText('Price date'));
    await user.type(within(priceForm).getByLabelText('Price date'), '2026-09-02');
    await user.type(within(priceForm).getByLabelText('Price per unit (USD)'), '123.456789');
    await user.click(within(priceForm).getByRole('button', { name: 'Save price' }));

    // 1.5 × 123.456789 = 185.1851835 → $185.19 (half-up, once per holding).
    const holdingId = (await store.holdings.list())[0]!.id;
    await waitFor(() => expect(screen.getByTestId(`holding-value-${holdingId}`).textContent).toBe('$185.19'));
    expect(within(screen.getByRole('row', { name: /Total market/ })).getByText('$123.456789')).toBeDefined();
    expect(screen.getByText('as of 2026-09-02')).toBeDefined();
    expect(screen.getByTestId('holdings-value-inv').textContent).toBe('$185.19');
    expect(screen.getByTestId('investments-total').textContent).toBe('$185.19');
    // The ledger balance is unchanged and shown separately (never summed).
    expect(screen.getByTestId('ledger-balance-inv').textContent).toBe('$1,000.00');
  });

  it('edits a holding quantity and revalues exactly against its current price', async () => {
    const user = userEvent.setup();
    const holdingId = 'h-tm';
    const store = await renderInvestments(async (s) => {
      await brokerage(s);
      await s.holdings.create(createHolding({ id: holdingId, accountId: 'inv', name: 'Total market', symbol: 'VTI', quantity: Quantity.fromDecimalString('1.5'), currency: 'USD' }));
      await s.holdingPrices.upsert(createHoldingPrice({ holdingId, date: '2026-09-02', price: UnitPrice.fromDecimalString('123.456789', 'USD') }));
    });
    const account = region(/^Brokerage/);
    expect(screen.getByTestId(`holding-value-${holdingId}`).textContent).toBe('$185.19');

    // Edit the quantity: 2 × 123.456789 = 246.913578 → $246.91.
    await user.click(screen.getByRole('button', { name: 'Edit Total market' }));
    const edit = within(account).getByRole('form', { name: 'Edit Total market' });
    await user.clear(within(edit).getByLabelText('Quantity'));
    await user.type(within(edit).getByLabelText('Quantity'), '2');
    await user.click(within(edit).getByRole('button', { name: 'Save holding' }));
    await waitFor(() => expect(screen.getByTestId(`holding-value-${holdingId}`).textContent).toBe('$246.91'));
    expect((await store.holdings.get(holdingId))?.quantity.toDecimalString()).toBe('2.00000000');
  });

  it('replaces a same-date price, keeps older prices and deletes a holding with confirmation', async () => {
    const user = userEvent.setup();
    const store = await renderInvestments(async (s) => {
      await brokerage(s);
      await s.holdings.create(createHolding({ id: 'h1', accountId: 'inv', name: 'Fund', quantity: Quantity.fromDecimalString('3'), currency: 'USD' }));
      await s.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h1', date: '2026-08-01', price: UnitPrice.fromDecimalString('100', 'USD') }));
      await s.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h1', date: '2026-09-01', price: UnitPrice.fromDecimalString('0.335', 'USD') }));
    });
    // Latest-dated price wins: 3 × 0.335 = 1.005 → $1.01.
    expect(screen.getByTestId('holding-value-h1').textContent).toBe('$1.01');
    await user.click(screen.getByRole('button', { name: 'Prices for Fund' }));
    const history = screen.getByRole('list', { name: 'Price history for Fund' });
    expect(within(history).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('2026-09-01$0.335'),
      expect.stringContaining('2026-08-01$100.00'),
    ]);
    const priceForm = screen.getByRole('form', { name: 'Record a price for Fund' });
    await user.clear(within(priceForm).getByLabelText('Price date'));
    await user.type(within(priceForm).getByLabelText('Price date'), '2026-09-01');
    await user.type(within(priceForm).getByLabelText('Price per unit (USD)'), '0.334');
    await user.click(within(priceForm).getByRole('button', { name: 'Save price' }));
    await waitFor(() => expect(screen.getByTestId('holding-value-h1').textContent).toBe('$1.00'));
    expect((await store.holdingPrices.list('h1')).length).toBe(2);

    // Delete the latest price → the older one becomes current (3 × 100 = $300.00).
    // The click alone deletes nothing; the dialog names the price and its effect.
    await user.click(screen.getByRole('button', { name: 'Delete price for Fund on 2026-09-01' }));
    const priceDialog = screen.getByRole('alertdialog', { name: 'Delete price?' });
    expect(within(priceDialog).getByText('$0.334')).toBeDefined();
    expect(within(priceDialog).getByText(/It is the current price/)).toBeDefined();
    await user.keyboard('{Escape}');
    expect((await store.holdingPrices.list('h1')).length).toBe(2);
    expect(screen.getByTestId('holding-value-h1').textContent).toBe('$1.00');
    await user.click(screen.getByRole('button', { name: 'Delete price for Fund on 2026-09-01' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete price' }));
    await waitFor(() => expect(screen.getByTestId('holding-value-h1').textContent).toBe('$300.00'));
    // Exactly the confirmed price was deleted; the older one is kept.
    expect((await store.holdingPrices.list('h1')).map((p) => String(p.date))).toEqual(['2026-08-01']);

    // Holding delete confirms up-front; Cancel keeps it.
    await user.click(screen.getByRole('button', { name: 'Delete Fund' }));
    const holdingDialog = screen.getByRole('alertdialog', { name: 'Delete holding?' });
    expect(within(holdingDialog).getByText(/1 recorded price is deleted with it/)).toBeDefined();
    await user.click(within(holdingDialog).getByRole('button', { name: 'Cancel' }));
    expect(await store.holdings.get('h1')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Delete Fund' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete holding' }));
    await waitFor(async () => expect(await store.holdings.get('h1')).toBeUndefined());
    expect(await store.holdingPrices.list()).toEqual([]);
    await screen.findByText('No holdings in this account yet.');
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Fund deleted.'));
  });

  it('shows field-level validation errors and writes nothing', async () => {
    const user = userEvent.setup();
    const store = await renderInvestments(brokerage);
    const add = screen.getByRole('form', { name: 'Add a holding to Brokerage' });
    await user.type(within(add).getByLabelText('Holding name'), 'Bad');
    await user.type(within(add).getByLabelText('Quantity'), '-2');
    await user.click(within(add).getByRole('button', { name: 'Add holding' }));
    const alert = await within(add).findByRole('alert');
    expect(alert.textContent).toMatch(/must not be negative/);
    expect(within(add).getByLabelText('Quantity').getAttribute('aria-invalid')).toBe('true');

    await user.clear(within(add).getByLabelText('Quantity'));
    await user.type(within(add).getByLabelText('Quantity'), '1.123456789');
    await user.click(within(add).getByRole('button', { name: 'Add holding' }));
    await waitFor(() => expect(within(add).getByRole('alert').textContent).toMatch(/at most 8 decimal places/));
    expect(await store.holdings.list()).toEqual([]);
  });

  it('archived accounts are shown and valued but read-only', async () => {
    await renderInvestments(async (s) => {
      await s.accounts.create(createAccount({ id: 'ira', name: 'Old IRA', type: 'investment' }));
      await s.holdings.create(createHolding({ id: 'h1', accountId: 'ira', name: 'Legacy', quantity: Quantity.fromDecimalString('2'), currency: 'USD' }));
      await s.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h1', date: '2026-09-01', price: UnitPrice.fromDecimalString('5', 'USD') }));
      await s.accounts.archive('ira');
    });
    const account = region(/^Old IRA/);
    expect(within(account).getByText('Archived')).toBeDefined();
    expect(within(account).getByText(/holdings are read-only/)).toBeDefined();
    expect(screen.getByTestId('holding-value-h1').textContent).toBe('$10.00');
    expect(within(account).queryByRole('form')).toBeNull();
    expect(within(account).queryByRole('button', { name: 'Edit Legacy' })).toBeNull();
    expect(within(account).queryByRole('button', { name: 'Delete Legacy' })).toBeNull();
    expect(screen.getByTestId('investments-total').textContent).toBe('$10.00');
  });

  it('renders the load-error state with a retry', async () => {
    const retry = vi.fn();
    const data: InvestmentsData = {
      model: null,
      loading: false,
      error: new Error('disk unavailable'),
      retry,
      saveHolding: vi.fn(),
      deleteHolding: vi.fn(),
      savePrice: vi.fn(),
      deletePrice: vi.fn(),
    };
    render(<MemoryRouter><InvestmentsPage data={data} /></MemoryRouter>);
    expect(screen.getByRole('alert').textContent).toMatch(/could not be loaded/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('renders a loading state before the first model', () => {
    const data: InvestmentsData = {
      model: null, loading: true, error: null, retry: vi.fn(),
      saveHolding: vi.fn(), deleteHolding: vi.fn(), savePrice: vi.fn(), deletePrice: vi.fn(),
    };
    render(<MemoryRouter><InvestmentsPage data={data} /></MemoryRouter>);
    expect(screen.getByLabelText('Loading investments').getAttribute('aria-busy')).toBe('true');
  });
});

describe('Investments — refresh after restore and entry points', () => {
  it('re-reads the Store when the data revision is bumped (restore) while mounted', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
    function Invalidate(): ReactElement {
      const invalidate = useDataInvalidation();
      return <button type="button" onClick={invalidate}>simulate restore</button>;
    }
    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <DataRevisionProvider>
          <MemoryRouter initialEntries={['/investments']}>
            <StoreReady loading={<div>opening store</div>} failed={(error) => <div>{error.message}</div>}>
              <><Invalidate /><InvestmentsRoute /></>
            </StoreReady>
          </MemoryRouter>
        </DataRevisionProvider>
      </StoreProvider>,
    );
    await screen.findByText('No holdings in this account yet.');
    // A write the page did not make (as a restore does), then the revision bump.
    await store.holdings.create(createHolding({ id: 'h1', accountId: 'inv', name: 'Restored fund', quantity: Quantity.fromDecimalString('2'), currency: 'USD' }));
    await store.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h1', date: '2026-09-01', price: UnitPrice.fromDecimalString('7.5', 'USD') }));
    expect(screen.queryByText('Restored fund')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'simulate restore' }));
    await waitFor(() => expect(screen.getByTestId('holding-value-h1').textContent).toBe('$15.00'));
    expect(screen.getByTestId('investments-total').textContent).toBe('$15.00');
  });

  it('the Overview shows the Investment holdings link only when an investment account exists', async () => {
    const store = await createMemoryStore();
    openStores.push(store);
    await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
    const data = async (): Promise<OverviewData> => ({
      model: await loadOverview(store, '2026-08'),
      loading: false,
      error: null,
      selected: month('2026-08'),
      gotoPreviousMonth: () => undefined,
      gotoNextMonth: () => undefined,
      gotoMonth: () => undefined,
      reload: async () => undefined,
    });
    const first = render(<MemoryRouter><OverviewPage data={await data()} /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: /Investment holdings/ })).toBeNull();
    first.unmount();

    await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
    render(<MemoryRouter><OverviewPage data={await data()} /></MemoryRouter>);
    const link = screen.getByRole('link', { name: 'Investment holdings (manual values, not in net worth) →' });
    expect(link.getAttribute('href')).toBe('/investments');
  });

  it('Investments is a secondary destination; the primary navigation stays at five items', () => {
    expect(PRIMARY_NAV).toHaveLength(5);
    expect(PRIMARY_NAV.some((item) => item.path === '/investments')).toBe(false);
    expect(SECONDARY_NAV.map((item) => [item.label, item.path])).toEqual([
      ['Reports', '/reports'],
      ['Investments', '/investments'],
      ['Settings', '/settings'],
    ]);
  });
});
