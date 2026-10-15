// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

const NOW = (): Date => new Date('2026-09-20T05:34:03Z');
const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');

let openStores: Store[] = [];

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(openStores.map((store) => store.close().catch(() => undefined)));
  openStores = [];
});

async function renderPage(
  seed?: (store: Store) => Promise<void>,
  download = vi.fn(),
): Promise<typeof download> {
  const store = await createMemoryStore();
  openStores.push(store);
  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
  if (seed !== undefined) await seed(store);

  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/transactions']}>
        <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
          <TransactionsPage options={{ download, now: NOW }} />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByRole('button', { name: 'More' });
  await waitFor(() => expect(screen.queryByText('Loading transactions…')).toBeNull());
  return download;
}

describe('Transactions CSV export', () => {
  it('downloads all matching records, announces the scope, and works from keyboard focus', async () => {
    const download = await renderPage(async (store) => {
      for (let index = 0; index < 27; index += 1) {
        await store.transactions.create(createTransaction({
          id: `t-${String(index).padStart(2, '0')}`,
          accountId: 'acc-checking',
          date: '2026-08-01',
          amount: usd('-1.00'),
          kind: 'expense',
          memo: `Coffee ${index}`,
        }));
      }
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More' }));
    const button = screen.getByRole('button', { name: 'Export CSV' });

    button.focus();
    await user.keyboard('{Enter}');

    await screen.findByRole('status');
    expect(screen.getByRole('status').textContent).toContain('27 matching records');
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]![0]).toBe('meridian-ledger-2026-09-20.csv');
    expect(download.mock.calls[0]![1].trimEnd().split('\n')).toHaveLength(28);
    expect(within(screen.getByRole('status')).getByText(/CSV is spreadsheet data, not a backup/)).toBeDefined();
  });

  it('exports an empty filtered result as header-only CSV and announces zero records', async () => {
    const download = await renderPage(async (store) => {
      await store.transactions.create(createTransaction({
        id: 't-coffee', accountId: 'acc-checking', date: '2026-08-01', amount: usd('-1.00'),
        kind: 'expense', memo: 'Coffee',
      }));
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Search'), 'nothing matches');
    await screen.findByText('No transactions match these filters');

    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    await screen.findByRole('status');
    expect(screen.getByRole('status').textContent).toContain('0 matching records');
    expect(download.mock.calls[0]![1]).toMatch(/^Date,Account ID,/);
    expect(download.mock.calls[0]![1].split('\n')).toHaveLength(2);
  });

  it('surfaces a download failure as an alert without changing ledger facts', async () => {
    const download = vi.fn(() => {
      throw new Error('download blocked');
    });
    await renderPage(async (store) => {
      await store.transactions.create(createTransaction({
        id: 't-coffee', accountId: 'acc-checking', date: '2026-08-01', amount: usd('-1.00'),
        kind: 'expense', memo: 'Coffee',
      }));
    }, download);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect((await screen.findByRole('alert')).textContent).toContain('download blocked');
    expect(download).toHaveBeenCalledTimes(1);
  });
});
