// @vitest-environment jsdom
/** Transactions on a phone (under 768px), issue 139: icons for controls, fewer words, notes behind a tap. */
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
import { ToastProvider } from '../../components/ui';

let store: Store | undefined;
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await store?.close(); });

async function renderPhone(seed: boolean): Promise<ReturnType<typeof userEvent.setup>> {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'acc', name: 'Checking', type: 'checking' }));
  if (seed) {
    const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
    await store.transactions.create(createTransaction({ id: 'e', accountId: 'acc', date: '2026-08-02', amount: usd('-20.00'), kind: 'expense', memo: 'Lunch' }));
    await store.transactions.create(createTransaction({ id: 'i', accountId: 'acc', date: '2026-08-03', amount: usd('900.00'), kind: 'income', memo: 'Pay' }));
  }
  const boot = store;
  render(
    <StoreProvider boot={() => Promise.resolve(boot)}>
      <MemoryRouter initialEntries={['/transactions']}>
        <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
          <ToastProvider><TransactionsPage /></ToastProvider>
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByLabelText('Search');
  await waitFor(() => expect(screen.queryByText('Loading transactions…')).toBeNull());
  return userEvent.setup();
}

describe('phone ledger', () => {
  it('shows no kind badge on any row; income says so with a positive amount', async () => {
    await renderPhone(true);
    const rows = document.querySelectorAll('tr[data-ledger-row]');
    const byId = (id: string): HTMLElement => document.querySelector<HTMLElement>(`tr[data-ledger-row="${id}"]`)!;
    expect(rows).toHaveLength(2);
    expect(document.querySelector('.meridian-badge')).toBeNull();
    for (const word of ['Expense', 'Income']) expect(within(byId('e')).queryByText(word)).toBeNull();
    expect(within(byId('i')).queryByText('Income')).toBeNull();
    expect(byId('i').querySelector('.txn-cell--amount')!.textContent).toBe('+$900.00');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Activity');
  });

  it('puts Filters and Select in the search row as icons, with Rows per page inside the panel', async () => {
    const user = await renderPhone(true);
    expect(screen.getByPlaceholderText('Search')).toBeDefined();
    const filters = screen.getByRole('button', { name: 'Filters' });
    expect(filters.textContent).toBe('');
    expect(screen.getByRole('button', { name: 'Select' }).textContent).toBe('');
    const rowsPerPage = screen.getByLabelText('Rows per page');
    expect(rowsPerPage.closest('.txn-filters__panel')).not.toBeNull();
    expect(rowsPerPage.closest('.txn-pagination')).toBeNull();
    // Movement and Direction wait behind "More filters".
    const movement = screen.getByLabelText('Movement');
    expect(movement.closest('[hidden]')).not.toBeNull();
    await user.click(filters);
    await user.click(screen.getByRole('button', { name: 'More filters' }));
    expect(screen.getByLabelText('Movement').closest('[hidden]')).toBeNull();
    expect(screen.getByLabelText('Direction').closest('[hidden]')).toBeNull();
  });

  it('chips drop the self-explanatory prefix; their name keeps it', async () => {
    const user = await renderPhone(true);
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.selectOptions(screen.getByLabelText('Account'), 'acc');
    const chip = await screen.findByRole('button', { name: 'Remove filter Account: Checking' });
    expect(chip.textContent).toBe('Checking×');
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeDefined();
  });

  it('pages as "Page 1 of 1" between Previous and Next icons', async () => {
    await renderPhone(true);
    expect(screen.getByText('Page 1 of 1')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Previous' }).textContent).toBe('');
    expect(screen.getByRole('button', { name: 'Next' }).textContent).toBe('');
  });

  it('the bulk bar says only how many are selected, with icon actions', async () => {
    const user = await renderPhone(true);
    await user.click(screen.getByRole('button', { name: 'Select' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    const bar = screen.getByRole('region', { name: 'Bulk actions' });
    expect(bar.querySelector('p')?.textContent).toBe('2 selected');
    expect(within(bar).getByRole('button', { name: 'Delete 2' }).textContent).toBe('2');
    expect(within(bar).getByRole('button', { name: 'Clear selection' }).textContent).toBe('');
  });

  it('exports with a toast that keeps the "not a backup" caution', async () => {
    const user = await renderPhone(true);
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(document.querySelector('[data-testid="toast-message"]')?.textContent).toBe('Exported 2 records. CSV is not a backup.'));
  });

  it('the empty ledger has no guidance line and a short button', async () => {
    await renderPhone(false);
    expect(screen.getByText('No transactions yet')).toBeDefined();
    expect(screen.queryByText(/balances and reports are built/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Add your first transaction' })).toBeDefined();
  });

  it('the scanner shows icons, short picks and no duplicate hint on its file step', async () => {
    const user = await renderPhone(false);
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('button', { name: 'Scan receipt' }));
    const scanner = screen.getByRole('dialog', { name: 'Scan a receipt' });
    expect(within(scanner).getByRole('button', { name: 'Type instead' }).textContent).toBe('');
    expect(within(scanner).getByRole('button', { name: 'Cancel' }).textContent).toBe('');
    expect(within(scanner).getByText('Take photo')).toBeDefined();
    expect(within(scanner).getByText('Choose file')).toBeDefined();
    expect(scanner.textContent).not.toContain('shrunk on this device');
    // Said once, up front, before a photo is taken.
    expect(scanner.textContent).toContain('An AI provider is needed to read it.');
    expect(scanner.textContent?.match(/An AI provider is needed/g)).toHaveLength(1);
    expect(within(scanner).getByRole('heading', { name: 'Choose a receipt' }).className).toContain('meridian-visually-hidden');
  });

  it('the CSV import shows "Step 1 of 5" and an X instead of the step list', async () => {
    const user = await renderPhone(false);
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await user.click(screen.getByRole('button', { name: 'CSV' }));
    const panel = screen.getByRole('dialog', { name: 'Import transactions from CSV' });
    expect(within(panel).getByText('Step 1 of 5')).toBeDefined();
    expect(within(panel).queryByRole('list', { name: 'Import steps' })).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Cancel import' }).textContent).toBe('');
  });

  it('the edit form has no helper lines, short buttons, and Status help behind Info', async () => {
    const user = await renderPhone(true);
    // A phone tap opens Transaction details first; its Edit opens the form.
    await user.click(screen.getByRole('button', { name: 'Edit Lunch' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Transaction details' })).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit transaction' });
    expect(form.textContent).not.toContain('Optional; searchable.');
    expect(form.textContent).not.toContain('Enter the amount without a sign');
    expect(within(form).getByRole('button', { name: 'Save' })).toBeDefined();
    expect(within(form).getByRole('button', { name: 'Cancel' }).textContent).toBe('');
    expect(within(form).getByRole('button', { name: 'Delete' }).textContent).toBe('');
    expect(form.textContent).not.toContain('left out of reports');
    await user.click(within(form).getByRole('button', { name: 'About status' }));
    expect(form.querySelector('.meridian-info-note')?.textContent).toContain('left out of reports until they clear');
  });
});
