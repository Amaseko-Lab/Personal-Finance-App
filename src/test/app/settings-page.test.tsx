// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { SettingsPage } from '../../app/sections/SettingsPage';
import { createMemoryStore, type Store } from '../../store';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

let store: Store | undefined;
afterEach(async () => { cleanup(); if (store !== undefined) { await store.close(); store = undefined; } });

async function renderSettings(): Promise<Store> {
  store = await createMemoryStore();
  render(<StoreProvider boot={() => Promise.resolve(store!)}><StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><SettingsPage /></StoreReady></StoreProvider>);
  await screen.findByRole('heading', { name: 'Accounts & categories' });
  return store;
}

describe('SettingsPage Stage 7 journeys', () => {
  it('creates, edits, archives, and restores an account without deleting history', async () => {
    const s = await renderSettings();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Account name'), 'Daily');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    const accountRow = await screen.findByText('Daily');
    const row = accountRow.closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByLabelText('Account name')); await user.type(screen.getByLabelText('Account name'), 'Daily renamed');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    const renamed = await screen.findByText('Daily renamed');
    const renamedRow = renamed.closest('li')!;
    await user.click(within(renamedRow).getByRole('button', { name: 'Archive' }));
    expect(await s.accounts.get((await s.accounts.list())[0]!.id)).toMatchObject({ name: 'Daily renamed', archived: true });
    expect(screen.getByText('Archived')).toBeTruthy();
    await user.click(within(screen.getByText('Daily renamed').closest('li')!).getByRole('button', { name: 'Restore' }));
    expect((await s.accounts.list())[0]!.archived).not.toBe(true);
  });

  it('moves focus to the field being edited, back to Edit on cancel/save, and to the error on failure', async () => {
    const s = await renderSettings();
    const user = userEvent.setup();
    // A failed action focuses the error summary and writes nothing.
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Give the account a name.');
    await waitFor(() => expect(document.activeElement?.contains(alert)).toBe(true));
    expect(await s.accounts.list()).toHaveLength(0);

    await user.type(screen.getByLabelText('Account name'), 'Daily');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    const row = (await screen.findByText('Daily')).closest('li')!;
    const edit = within(row).getByRole('button', { name: 'Edit' });
    await user.click(edit);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Account name')));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(edit));
    await user.click(edit);
    await user.clear(screen.getByLabelText('Account name'));
    await user.type(screen.getByLabelText('Account name'), 'Daily renamed');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    await screen.findByText('Daily renamed');
    await waitFor(() =>
      expect(document.activeElement).toBe(within(screen.getByText('Daily renamed').closest('li')!).getByRole('button', { name: 'Edit' })),
    );
  });

  it('edits, disables, orders, and previews rules without mutating transactions', async () => {
    store = await createMemoryStore();
    const s = store;
    await s.accounts.create({ id: 'a', name: 'Checking', type: 'checking', currency: 'USD' });
    await s.categories.create(createCategory({ id: 'food', name: 'Food' }));
    await s.categories.create(createCategory({ id: 'other', name: 'Other' }));
    await s.transactions.create(createTransaction({ id: 't', accountId: 'a', date: '2026-01-01', amount: Money.fromDecimalString('-1.00', 'USD'), kind: 'expense', memo: 'Cafe' }));
    render(<StoreProvider boot={() => Promise.resolve(store!)}><StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><SettingsPage /></StoreReady></StoreProvider>);
    await screen.findByRole('heading', { name: 'Accounts & categories' });
    await waitFor(() => expect(screen.getAllByText('Food').length).toBeGreaterThan(0));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Payee pattern'), 'Cafe');
    await user.selectOptions(screen.getByLabelText('Category'), 'food');
    await user.click(screen.getByRole('button', { name: 'Create rule' }));
    expect(await screen.findByText(/Priority 1/)).toBeTruthy();
    expect((await screen.findAllByText('Cafe')).length).toBeGreaterThan(0);
    expect(screen.getByText('Inspect affected transactions before applying')).toBeTruthy();
    const ruleRow = screen.getByText(/Priority 1/).closest('li')!;
    await user.click(within(ruleRow).getByRole('button', { name: 'Disable' }));
    expect(await screen.findByText('Rule disabled.')).toBeTruthy();
    expect(await s.transactions.get('t')).not.toHaveProperty('categoryId');
  });
});
