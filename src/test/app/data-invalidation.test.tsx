// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import { DataRevisionProvider } from '../../app/store/data-revision';
import { OverviewProvider, useOverview } from '../../app/overview/OverviewProvider';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { useTransactions } from '../../app/transactions/useTransactions';
import { DataManagementPanel } from '../../app/settings/DataManagementPanel';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

/**
 * Stage 11 acceptance regression — post-restore invalidation.
 *
 * Restore replaces the contents of the live database behind every mounted
 * surface, and the app has no app-wide cache. After a successful restore every
 * mounted fact-reading surface must re-read the Store, so no pre-restore value
 * stays on screen. This test drives the REAL restore path (the DataManagement
 * panel → hook → `store.backup.restore` → `invalidate()`), then proves the same
 * mounted tree shows the restored facts without a navigation or remount.
 *
 * It proves the shared mechanism and one representative Surface (transactions)
 * in addition to the app-level OverviewProvider that feeds both the Overview
 * page and the shell telemetry rail; the production E2E extends this to every
 * surface.
 */

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

async function createStore(): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  return store;
}

function usd(value: string): Money {
  return Money.fromDecimalString(value, 'USD');
}

/** Seed a small store: one account, opening 4000 → cleared net worth 4000. */
async function seedCurrent(store: Store): Promise<void> {
  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
  await store.transactions.create(
    createTransaction({ id: 't-open', accountId: 'acc-checking', date: '2026-01-01', amount: usd('4000.00'), kind: 'openingBalance' }),
  );
}

/** A valid format 2 payload whose dataset differs: net worth 5000, two transactions. */
function replacementPayload(schemaVersion: number): unknown {
  return {
    formatVersion: 2,
    schemaVersion,
    currency: 'USD',
    accounts: [{ id: 'acc-checking', name: 'Checking', type: 'checking', currency: 'USD' }],
    transactions: [
      { id: 'r-open', accountId: 'acc-checking', date: '2026-01-01', amount: { minorUnits: '100000', currency: 'USD' }, status: 'cleared', kind: 'openingBalance' },
      { id: 'r-income', accountId: 'acc-checking', date: '2026-01-02', amount: { minorUnits: '400000', currency: 'USD' }, status: 'cleared', kind: 'income', categoryId: 'salary' },
    ],
    budgetAssignments: [],
    importBatches: [],
    importRows: [],
  };
}

/** The mounted tree: OverviewProvider + a transactions surface + the restore panel. */
function renderTree(store: Store): void {
  function Surfaces(): ReactElement {
    const overview = useOverview();
    const transactions = useTransactions(store);
    return (
      <div>
        <span data-testid="net-worth-minor">
          {overview.model === null ? 'loading' : String(overview.model.netWorth.minorUnits)}
        </span>
        <span data-testid="txn-count">{String(transactions.transactions.length)}</span>
        <DataManagementPanel store={store} />
      </div>
    );
  }

  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <DataRevisionProvider>
        <MemoryRouter initialEntries={['/?month=2026-08']}>
          <OverviewProvider>
            <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
              <Surfaces />
            </StoreReady>
          </OverviewProvider>
        </MemoryRouter>
      </DataRevisionProvider>
    </StoreProvider>,
  );
}

describe('Stage 11 post-restore invalidation', () => {
  it('re-reads the Overview model and a transactions surface after a restore replaces the dataset', async () => {
    const store = await createStore();
    const schemaVersion = store.schemaVersion;
    await seedCurrent(store);
    const user = userEvent.setup();

    renderTree(store);

    // The seeded facts are visible on the mounted tree.
    await waitFor(() => expect(screen.getByTestId('net-worth-minor').textContent).toBe('400000'));
    await waitFor(() => expect(screen.getByTestId('txn-count').textContent).toBe('1'));

    // Drive the real restore path: choose a different valid backup file.
    const payload = replacementPayload(schemaVersion);
    await user.upload(
      screen.getByLabelText('Choose a backup file') as HTMLInputElement,
      new File([JSON.stringify(payload)], 'restore.json', { type: 'application/json' }),
    );

    // The validation summary confirms the *entire* dataset is replaced.
    await screen.findByText('What is in this backup');
    expect(screen.getByText(/entire dataset/)).toBeTruthy();

    // The destructive confirmation is gated: the button stays disabled until typed.
    const replace = () => screen.getByRole('button', { name: 'Replace my data' }) as HTMLButtonElement;
    expect(replace().disabled).toBe(true);

    await user.type(screen.getByLabelText('Type REPLACE to confirm'), 'REPLACE');
    expect(replace().disabled).toBe(false);

    await user.click(replace());

    // Success is announced…
    await screen.findByText(/Backup restored/);

    // …and the SAME mounted surfaces re-read the replaced Store: net worth 4000 → 5000,
    // transactions 1 → 2. No navigation, no remount, no pre-restore value left.
    await waitFor(() => expect(screen.getByTestId('net-worth-minor').textContent).toBe('500000'));
    await waitFor(() => expect(screen.getByTestId('txn-count').textContent).toBe('2'));

    // The Store itself now equals the payload (not just the visible model).
    const txnIds = (await store.transactions.list()).map((t) => t.id);
    expect(txnIds).toEqual(['r-open', 'r-income']);
  });

  it('leaves every mounted surface untouched when an invalid backup is rejected', async () => {
    const store = await createStore();
    await seedCurrent(store);
    const user = userEvent.setup();

    renderTree(store);

    await waitFor(() => expect(screen.getByTestId('net-worth-minor').textContent).toBe('400000'));
    await waitFor(() => expect(screen.getByTestId('txn-count').textContent).toBe('1'));

    // A future format version is rejected before any write.
    const bad = { formatVersion: 9, schemaVersion: store.schemaVersion, currency: 'USD', accounts: [], transactions: [], budgetAssignments: [], importBatches: [], importRows: [] };
    await user.upload(
      screen.getByLabelText('Choose a backup file') as HTMLInputElement,
      new File([JSON.stringify(bad)], 'bad.json', { type: 'application/json' }),
    );

    // The rejection surfaces explicitly and reassures that nothing was written…
    const alertRegion = screen.getByRole('alert');
    expect(within(alertRegion).getByText(/unsupported backup format version/)).toBeTruthy();
    expect(within(alertRegion).getByText(/Nothing was changed/)).toBeTruthy();

    // …and the mounted surfaces are unchanged.
    await waitFor(() => expect(screen.getByTestId('net-worth-minor').textContent).toBe('400000'));
    await waitFor(() => expect(screen.getByTestId('txn-count').textContent).toBe('1'));
    expect((await store.transactions.list()).map((t) => t.id)).toEqual(['t-open']);
  });
});