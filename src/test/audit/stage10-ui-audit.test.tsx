// @vitest-environment jsdom
// Stage 10 adversarial audit (read-only production code; ONLY this new file).
// Covers two page-level clauses the shipped suite leaves IMPLIED-but-untested:
//   (1) the Net Worth page's stale-async guard (request-identity + loading gate)
//       applied to the route's own useNetWorth state; and
//   (2) the Overview page renders ONE DOM (no duplicated account rows/tables).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { NetWorthRoute } from '../../app/net-worth/NetWorthRoute';
import { OverviewRoute } from '../../app/overview/OverviewRoute';
import { OverviewProvider } from '../../app/overview/OverviewProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');

async function createStore(): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  return store;
}

function harness(store: Store, path: string, mount: ReactElement): ReactElement {
  return (
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={[path]}>
        <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
          {mount}
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>
  );
}

describe('NetWorth — stale-async guard (adversarial)', () => {
  it('never lets a slower response for a previous month render under the newly selected month', async () => {
    const store = await createStore();
    await store.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
    await store.transactions.saveMany([
      createTransaction({ id: 'jul', accountId: 'a', date: '2026-07-01', amount: usd('100.00'), kind: 'openingBalance' }),
      createTransaction({ id: 'aug', accountId: 'a', date: '2026-08-01', amount: usd('50.00'), kind: 'income', categoryId: 's' }),
    ]);

    // Gate the accounts list so we control which request resolves first.
    const realList = store.accounts.list.bind(store.accounts);
    const gates: Array<() => void> = [];
    (store.accounts as unknown as { list: () => Promise<Awaited<ReturnType<typeof realList>>> }).list = () =>
      new Promise((resolve) => {
        gates.push(() => {
          void realList().then(resolve);
        });
      });

    render(harness(store, '/net-worth?month=2026-07', <NetWorthRoute />));

    await screen.findByText('July 2026');
    // Flip to August -> second request enqueued at gates[1]; August resolves first.
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    gates[1]!();
    await waitFor(() => expect(screen.getByText('August 2026')).toBeDefined());
    expect(screen.getByTestId('net-worth').textContent).toBe('$150.00');

    // Now let the STALE July request finish — it must not overwrite August.
    gates[0]!();
    await waitFor(() => expect(screen.queryByText('July 2026')).toBeNull());
    await waitFor(() => expect(screen.getByText('August 2026')).toBeDefined());
    expect(screen.getByTestId('net-worth').textContent).toBe('$150.00');
  });
});

describe('Overview — one DOM, no duplicated semantic content (adversarial)', () => {
  it('renders each account row exactly once (one DOM, not duplicated desktop/mobile)', async () => {
    const store = await createStore();
    await store.accounts.create(createAccount({ id: 'a', name: 'Unique Checking', type: 'checking' }));
    await store.transactions.create(
      createTransaction({ id: 'ob', accountId: 'a', date: '2026-07-01', amount: usd('10.00'), kind: 'openingBalance' }),
    );
    render(
      harness(store, '/?month=2026-08', (
        <OverviewProvider>
          <OverviewRoute />
        </OverviewProvider>
      )),
    );
    await screen.findByTestId('net-worth');
    // Exactly one account-balance drill link and exactly one chart table.
    expect(screen.getAllByRole('link', { name: /^Unique Checking .*, view cleared transactions$/ })).toHaveLength(1);
    expect(document.querySelectorAll('#net-worth-history-table')).toHaveLength(1);
  });
});