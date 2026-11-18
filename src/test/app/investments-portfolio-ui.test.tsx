// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { InvestmentsRoute } from '../../app/investments/InvestmentsRoute';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { Quantity, UnitPrice, createHolding, createHoldingPrice } from '../../domain/investments';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let stores: Store[] = [];
afterEach(async () => { cleanup(); await Promise.all(stores.map((s) => s.close())); stores = []; });

async function renderWith(seed: (store: Store) => Promise<void>): Promise<Store> {
  const store = await createMemoryStore(); stores.push(store);
  await seed(store);
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/investments']}>
        <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
          <InvestmentsRoute />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByTestId('investments-total');
  return store;
}

async function portfolio(store: Store): Promise<void> {
  await store.accounts.create(createAccount({ id: 'chk', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
  await store.transactions.createTransfer([
    createTransaction({ id: 'o', accountId: 'chk', date: '2026-09-01', amount: usd('-1000.00'), kind: 'transfer', transferId: 'tr' }),
    createTransaction({ id: 'i', accountId: 'inv', date: '2026-09-01', amount: usd('1000.00'), kind: 'transfer', transferId: 'tr' }),
  ]);
  await store.holdings.create(createHolding({ id: 'h', accountId: 'inv', name: 'Index fund', quantity: Quantity.fromDecimalString('10'), currency: 'USD', costBasis: usd('1000'), assetClass: 'stocks' }));
  await store.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h', date: '2026-09-10', price: UnitPrice.fromDecimalString('112.5', 'USD') }));
}

describe('portfolio tracking (roadmap Stage 16)', () => {
  it('shows market value, gains and net worth at market value beside the unchanged ledger figure', async () => {
    await renderWith(portfolio);
    // The one portfolio value leads; an identical "Market value" is not repeated beside it.
    expect(screen.getByTestId('investments-total').textContent).toBe('$1,125.00');
    expect(screen.queryByTestId('portfolio-market-value')).toBeNull();
    expect(screen.getByTestId('portfolio-net-contributions').textContent).toBe('$1,000.00');
    expect(screen.getByTestId('portfolio-gain').textContent).toBe('+$125.00');
    expect(screen.getByTestId('portfolio-gain-pct').textContent).toContain('+12.50%');
    expect(screen.getByTestId('market-adjustment').textContent).toBe('+$125.00');
    // Ledger net worth is $0.00 (−$1,000 checking + $1,000 brokerage); the adjustment is the only difference.
    expect(screen.getByTestId('market-net-worth').textContent).toBe('$125.00');
    expect(screen.getByTestId('holding-gain-h').textContent).toContain('+$125.00');
    expect(screen.getByTestId('holding-gain-h').textContent).toContain('+12.50%');
    expect(screen.getByTestId('investments-net-worth-note').textContent).toMatch(/not included in net worth/);
    expect(within(screen.getByTestId('allocation-by-class')).getByText('Stocks')).toBeDefined();
    expect(screen.getByTestId('account-mode-inv').textContent).toMatch(/Valued at market/);
  });

  it('leads with the one value, then the holdings, then gains and allocation, then the method', async () => {
    await renderWith(portfolio);
    const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const total = screen.getByTestId('investments-total');
    const holdings = screen.getByRole('region', { name: /Brokerage/ });
    const gains = screen.getByRole('region', { name: 'Gains and allocation' });
    const method = screen.getByText('How this is calculated').closest('details')!;
    expect(follows(total, holdings)).toBe(true);
    expect(follows(holdings, gains)).toBe(true);
    expect(follows(gains, method)).toBe(true);
    // Exact values and the data age stay with the holding.
    expect(within(holdings).getByText('Index fund')).toBeDefined();
    expect(screen.getAllByTestId('investments-total')).toHaveLength(1);
  });

  it('keeps a separate Market value only when it differs from the holdings value', async () => {
    await renderWith(async (s) => {
      await portfolio(s);
      // A second holding without a price: its account stays at the ledger balance in market figures.
      await s.holdings.create(createHolding({ id: 'h2', accountId: 'inv', name: 'Unpriced', quantity: Quantity.fromDecimalString('1'), currency: 'USD', assetClass: 'stocks' }));
    });
    expect(screen.getAllByText(/without a price/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('portfolio-market-value').textContent).toBe('$1,000.00');
    expect(screen.getByTestId('investments-total').textContent).toBe('$1,125.00');
  });

  it('records cost basis and asset class from the holding form and rejects an invalid cost', async () => {
    const user = userEvent.setup();
    const store = await renderWith(async (s) => {
      await s.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' }));
    });
    const form = screen.getByRole('form', { name: 'Add a holding to Brokerage' });
    await user.type(within(form).getByLabelText('Holding name'), 'Bond fund');
    await user.type(within(form).getByLabelText('Quantity'), '4');
    await user.type(within(form).getByLabelText('Cost basis (optional)'), '12,00');
    await user.click(within(form).getByRole('button', { name: 'Add holding' }));
    expect(await within(form).findByText(/plain amount/)).toBeDefined();
    await user.clear(within(form).getByLabelText('Cost basis (optional)'));
    await user.type(within(form).getByLabelText('Cost basis (optional)'), '399.99');
    await user.selectOptions(within(form).getByLabelText('Asset class'), 'bonds');
    await user.click(within(form).getByRole('button', { name: 'Add holding' }));
    expect(await screen.findByText('Holding added.')).toBeDefined();
    const [saved] = await store.holdings.list();
    expect(saved?.costBasis?.toDecimalString()).toBe('399.99');
    expect(saved?.assetClass).toBe('bonds');
  });
});
