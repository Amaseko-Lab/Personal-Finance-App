// @vitest-environment jsdom
/** Phone Transaction details (Meridian redesign): a row tap opens details first; Edit opens the form. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { addTransfer } from '../../app/transactions/commands';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { ToastProvider, formatMoney } from '../../components/ui';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const NOW = new Date(2026, 10, 14, 12, 0, 0);

let store: Store | undefined;
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await store?.close(); });

async function renderAt(phone: boolean, detailsRequest?: string): Promise<ReturnType<typeof userEvent.setup>> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'chk', name: 'Everyday Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'sav', name: 'High-Yield Savings', type: 'savings' }));
  await store.categories.create(createCategory({ id: 'dining', name: 'Dining' }));
  await store.categories.create(createCategory({ id: 'books', name: 'Books' }));
  const t = store.transactions;
  await t.create(createTransaction({ id: 'noodle', accountId: 'chk', date: '2026-11-14', amount: usd('-42.50'), kind: 'expense', categoryId: 'dining', status: 'pending', memo: 'Noodle House' }));
  await t.create(createTransaction({ id: 'book', accountId: 'chk', date: '2026-11-12', amount: usd('-18.90'), kind: 'expense', memo: 'Bookshop' }));
  await t.create(createTransaction({
    id: 'shop', accountId: 'chk', date: '2026-11-11', amount: usd('-30.00'), kind: 'expense', memo: 'Superstore',
    splits: [{ categoryId: 'dining', amount: usd('-20.00') }, { categoryId: 'books', amount: usd('-10.00') }],
  }));
  await addTransfer(store, { fromAccountId: 'chk', toAccountId: 'sav', date: '2026-11-10', amount: usd('500.00'), status: 'cleared' });
  const boot = store;
  render(
    <StoreProvider boot={() => Promise.resolve(boot)}>
      <MemoryRouter initialEntries={['/transactions']}>
        <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
          <ToastProvider><TransactionsPage options={{ now: () => NOW }} {...(detailsRequest !== undefined ? { detailsRequest } : {})} /></ToastProvider>
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByRole('heading', { level: 1 });
  await waitFor(() => expect(screen.queryByText('Loading transactions…')).toBeNull());
  return userEvent.setup();
}

const details = (): HTMLElement => screen.getByRole('dialog', { name: 'Transaction details' });

describe('phone Transaction details', () => {
  it('opens on a row tap with the payee, exact amount, date, status, category and account', async () => {
    const user = await renderAt(true);
    await user.click(screen.getByRole('button', { name: 'Edit Noodle House' }));
    const sheet = details();
    expect(within(sheet).getByText('Noodle House')).toBeDefined();
    expect(within(sheet).getByTestId('txn-details-amount').textContent).toBe(formatMoney(usd('-42.50'), 'signed'));
    expect(within(sheet).getByText('Nov 14, 2026')).toBeDefined();
    expect(within(sheet).getByText('Pending')).toBeDefined();
    expect(within(sheet).getByText('Dining')).toBeDefined();
    expect(within(sheet).getByText('Everyday Checking')).toBeDefined();
    // The edit form waits for Edit.
    expect(screen.queryByRole('form', { name: 'Edit transaction' })).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Transaction details' })).toBeNull();
  });

  it('changes the category in place and keeps the amount exact', async () => {
    const user = await renderAt(true);
    await user.click(screen.getByRole('button', { name: 'Edit Bookshop' }));
    expect(within(details()).getByText('Needs a category')).toBeDefined();
    await user.click(within(details()).getByRole('button', { name: 'Change category' }));
    await user.selectOptions(within(details()).getByLabelText('Choose a category'), 'books');
    expect(await within(details()).findByRole('status')).toHaveProperty('textContent', 'Category changed to Books.');
    expect(within(details()).getByText('Books')).toBeDefined();
    // Focus stays in the sheet, on Change, where the select was.
    expect(document.activeElement).toBe(within(details()).getByRole('button', { name: 'Change category' }));
    const saved = await store!.transactions.get('book');
    expect(saved?.categoryId).toBe('books');
    expect(saved?.amount.equals(usd('-18.90'))).toBe(true);
  });

  it('opens the full edit form from Edit', async () => {
    const user = await renderAt(true);
    await user.click(screen.getByRole('button', { name: 'Edit Noodle House' }));
    await user.click(within(details()).getByRole('button', { name: 'Edit' }));
    expect(screen.queryByRole('dialog', { name: 'Transaction details' })).toBeNull();
    expect(await screen.findByRole('form', { name: 'Edit transaction' })).toBeDefined();
  });

  it('lists split lines and offers no in-place category change for a split or a transfer', async () => {
    const user = await renderAt(true);
    await user.click(screen.getByRole('button', { name: 'Edit Superstore' }));
    expect(within(details()).getByText('Split (2)')).toBeDefined();
    expect(within(details()).getByText('Books')).toBeDefined();
    expect(within(details()).queryByRole('button', { name: 'Change category' })).toBeNull();
    await user.click(within(details()).getByRole('button', { name: 'Done' }));
    await user.click(screen.getAllByRole('button', { name: /^Edit Everyday Checking → High-Yield Savings|^Edit Transfer/ })[0]!);
    expect(within(details()).getByText('Everyday Checking → High-Yield Savings')).toBeDefined();
    expect(within(details()).queryByRole('button', { name: 'Change category' })).toBeNull();
  });

  it('opens a requested transaction: details on a phone, the edit form wider', async () => {
    await renderAt(true, 'noodle');
    expect(await screen.findByRole('dialog', { name: 'Transaction details' })).toBeDefined();
    cleanup(); await store?.close(); store = undefined;
    await renderAt(false, 'noodle');
    expect(await screen.findByRole('form', { name: 'Edit transaction' })).toBeDefined();
    expect(screen.queryByRole('dialog', { name: 'Transaction details' })).toBeNull();
  });
});
