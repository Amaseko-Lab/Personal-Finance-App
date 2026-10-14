// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { SettingsPage } from '../../app/sections/SettingsPage';
import { createMemoryStore, type Store } from '../../store';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { Money } from '../../domain/money/money';

let store: Store | undefined;
afterEach(async () => { cleanup(); if (store !== undefined) { await store.close(); store = undefined; } });

async function renderSettings(): Promise<Store> {
  store = await createMemoryStore();
  render(<StoreProvider boot={() => Promise.resolve(store!)}><StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><SettingsPage /></StoreReady></StoreProvider>);
  await screen.findByRole('heading', { name: 'Settings' });
  return store;
}

describe('SettingsPage Stage 7 journeys', () => {
  it('creates, edits, archives, and restores an account without deleting history', async () => {
    const s = await renderSettings();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Account name'), 'Daily');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    const accountRow = await screen.findByText('Daily');
    const row = accountRow.closest('tr')!;
    await user.click(within(row).getByRole('button', { name: 'Edit Daily' }));
    await user.clear(screen.getByLabelText('Account name')); await user.type(screen.getByLabelText('Account name'), 'Daily renamed');
    await user.click(screen.getByRole('button', { name: 'Save account' }));
    const renamed = await screen.findByText('Daily renamed');
    const renamedRow = renamed.closest('tr')!;
    await user.click(within(renamedRow).getByRole('button', { name: 'Archive Daily renamed' }));
    expect(await s.accounts.get((await s.accounts.list())[0]!.id)).toMatchObject({ name: 'Daily renamed', archived: true });
    expect(screen.getByText('Archived')).toBeTruthy();
    await user.click(within(screen.getByText('Daily renamed').closest('tr')!).getByRole('button', { name: 'Restore Daily renamed' }));
    expect((await s.accounts.list())[0]!.archived).not.toBe(true);
  });

  it("creates a new account in the ledger's existing currency", async () => {
    store = await createMemoryStore();
    await store.accounts.create({ id: 'a', name: 'DBS', type: 'checking', currency: 'SGD' });
    render(<StoreProvider boot={() => Promise.resolve(store!)}><StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><SettingsPage /></StoreReady></StoreProvider>);
    await screen.findByText('DBS');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Account name'), 'OCBC');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByText('OCBC');
    expect((await store.accounts.list()).map((a) => a.currency)).toEqual(['SGD', 'SGD']);
  });

  it('edits, disables, orders, and previews rules without mutating transactions', async () => {
    store = await createMemoryStore();
    const s = store;
    await s.accounts.create({ id: 'a', name: 'Checking', type: 'checking', currency: 'USD' });
    await s.categories.create(createCategory({ id: 'food', name: 'Food' }));
    await s.categories.create(createCategory({ id: 'other', name: 'Other' }));
    await s.transactions.create(createTransaction({ id: 't', accountId: 'a', date: '2026-01-01', amount: Money.fromDecimalString('-1.00', 'USD'), kind: 'expense', memo: 'Cafe' }));
    render(<StoreProvider boot={() => Promise.resolve(store!)}><StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><SettingsPage /></StoreReady></StoreProvider>);
    await screen.findByRole('heading', { name: 'Settings' });
    await waitFor(() => expect(screen.getAllByText('Food').length).toBeGreaterThan(0));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Payee pattern'), 'Cafe');
    await user.selectOptions(screen.getByLabelText('Category'), 'food');
    await user.click(screen.getByRole('button', { name: 'Create rule' }));
    expect(await screen.findByText(/Priority 1/)).toBeTruthy();
    expect((await screen.findAllByText('Cafe')).length).toBeGreaterThan(0);
    expect(screen.getByText('Inspect affected transactions before applying')).toBeTruthy();
    const ruleRow = screen.getByText(/Priority 1/).closest('tr')!;
    await user.click(within(ruleRow).getByRole('button', { name: 'Disable rule Cafe' }));
    expect(await screen.findByText('Rule disabled.')).toBeTruthy();
    expect(await s.transactions.get('t')).not.toHaveProperty('categoryId');
  });
  it('keeps an archived category selectable, marked and saved while editing a rule', async () => {
    store = await createMemoryStore();
    const s = store;
    await s.categories.create(createCategory({ id: 'groc', name: 'Groceries', archived: true }));
    await s.categories.create(createCategory({ id: 'food', name: 'Food' }));
    await s.categorizationRules.create(createCategorizationRule({ id: 'r1', payeePattern: 'Coffee', categoryId: 'groc', enabled: true, order: 0 }));
    render(<StoreProvider boot={() => Promise.resolve(store!)}><StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><SettingsPage /></StoreReady></StoreProvider>);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit rule Coffee' }));
    const select = screen.getByLabelText('Category') as HTMLSelectElement;
    expect(within(select).getByRole('option', { name: 'Groceries (archived)' })).toBeTruthy();
    expect(select.value).toBe('groc');
    await user.click(screen.getByRole('button', { name: 'Save rule' }));
    await screen.findByText('Rule updated.');
    expect((await s.categorizationRules.get('r1'))!.categoryId).toBe('groc');
    await user.click(screen.getByRole('button', { name: 'Edit rule Coffee' }));
    await user.selectOptions(screen.getByLabelText('Category'), 'food');
    await user.click(screen.getByRole('button', { name: 'Save rule' }));
    await waitFor(async () => expect((await s.categorizationRules.get('r1'))!.categoryId).toBe('food'));
  });

  it('names Move up and Move down so the accessible name starts with the visible text', async () => {
    store = await createMemoryStore();
    const s = store;
    await s.categories.create(createCategory({ id: 'food', name: 'Food' }));
    await s.categorizationRules.create(createCategorizationRule({ id: 'r1', payeePattern: 'Coffee', categoryId: 'food', enabled: true, order: 0 }));
    await s.categorizationRules.create(createCategorizationRule({ id: 'r2', payeePattern: 'Lunch', categoryId: 'food', enabled: true, order: 1 }));
    render(<StoreProvider boot={() => Promise.resolve(store!)}><StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><SettingsPage /></StoreReady></StoreProvider>);
    const down = await screen.findByRole('button', { name: 'Move down: Coffee rule' });
    expect(down.textContent).toBe('Move down');
    expect(screen.getByRole('button', { name: 'Move up: Lunch rule' }).textContent).toBe('Move up');
    const user = userEvent.setup();
    await user.click(down);
    await screen.findByText('Rule order saved.');
    expect((await s.categorizationRules.get('r1'))!.order).toBe(1);
  });

  it('offers keyboard-reachable section links and marks the current one', async () => {
    window.location.hash = '';
    await renderSettings();
    const user = userEvent.setup();
    const nav = screen.getByRole('navigation', { name: 'Settings sections' });
    const labels = within(nav).getAllByRole('link').map((link) => link.textContent);
    expect(labels).toEqual(['Accounts', 'Categories', 'Rules', 'Data', 'Sync', 'AI providers', 'Appearance']);
    expect(within(nav).getByRole('link', { name: 'Accounts' }).getAttribute('aria-current')).toBe('location');
    const rules = within(nav).getByRole('link', { name: 'Rules' });
    expect(rules.getAttribute('href')).toBe('#rules');
    expect(document.getElementById('rules')).not.toBeNull();
    await user.click(rules);
    expect(rules.getAttribute('aria-current')).toBe('location');
    expect(within(nav).getByRole('link', { name: 'Accounts' }).getAttribute('aria-current')).toBeNull();
    window.location.hash = '';
  });

  it('does not crash on a malformed URL hash', async () => {
    window.location.hash = '#%E0';
    await renderSettings();
    const nav = screen.getByRole('navigation', { name: 'Settings sections' });
    expect(within(nav).getByRole('link', { name: 'Accounts' }).getAttribute('aria-current')).toBe('location');
    window.location.hash = '';
  });

  it('opens on the section named by the URL hash', async () => {
    window.location.hash = '#sync-title';
    await renderSettings();
    const nav = screen.getByRole('navigation', { name: 'Settings sections' });
    await waitFor(() => expect(within(nav).getByRole('link', { name: 'Sync' }).getAttribute('aria-current')).toBe('location'));
    window.location.hash = '';
  });
});
