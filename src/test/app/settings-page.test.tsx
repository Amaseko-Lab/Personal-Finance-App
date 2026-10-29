// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { SettingsPage } from '../../app/sections/SettingsPage';
import { createMemoryStore, type Store } from '../../store';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { SyncContext } from '../../app/sync/SyncProvider';
import type { SyncStatus } from '../../sync/engine';
import { Money } from '../../domain/money/money';

let store: Store | undefined;
afterEach(async () => { cleanup(); if (store !== undefined) { await store.close(); store = undefined; } });

function Where(): ReactElement { const location = useLocation(); return <output data-testid="where">{location.pathname + location.hash}</output>; }

function mount(path: string): void {
  render(<StoreProvider boot={() => Promise.resolve(store!)}><MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/settings/:section?" element={<StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}><SettingsPage /></StoreReady>} /></Routes>
    <Where />
  </MemoryRouter></StoreProvider>);
}

async function renderSettings(path = '/settings/accounts'): Promise<Store> {
  store = await createMemoryStore();
  mount(path);
  await screen.findByRole('heading', { level: 1 });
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
    mount('/settings/accounts');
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
    mount('/settings/rules');
    await screen.findByRole('heading', { name: 'Rules', level: 1 });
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
    mount('/settings/rules');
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
    mount('/settings/rules');
    const down = await screen.findByRole('button', { name: 'Move down: Coffee rule' });
    expect(down.textContent).toBe('Move down');
    expect(screen.getByRole('button', { name: 'Move up: Lunch rule' }).textContent).toBe('Move up');
    const user = userEvent.setup();
    await user.click(down);
    await screen.findByText('Rule order saved.');
    expect((await s.categorizationRules.get('r1'))!.order).toBe(1);
  });

  it('lists every section as a link to its own page, which links back', async () => {
    await renderSettings('/settings');
    const user = userEvent.setup();
    const nav = screen.getByRole('navigation', { name: 'Settings sections' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['accounts', 'categories', 'rules', 'data', 'sync', 'ai-providers', 'appearance'].map((id) => `/settings/${id}`));
    // Only the list shows: no section's controls are on the page yet.
    expect(screen.queryByLabelText('Account name')).toBeNull();
    await user.click(within(nav).getByRole('link', { name: /^Rules/ }));
    expect(await screen.findByRole('heading', { name: 'Rules', level: 1 })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/settings/rules');
    expect(screen.getByLabelText('Payee pattern')).toBeTruthy();
    expect(screen.queryByLabelText('Account name')).toBeNull();
    const back = screen.getByRole('link', { name: 'Back to Settings' });
    expect(back.textContent).toBe('Settings');
    await user.click(back);
    expect(await screen.findByRole('navigation', { name: 'Settings sections' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/settings');
  });

  it('sends old /settings#… links to the page for that section', async () => {
    store = await createMemoryStore();
    mount('/settings#rules');
    expect(await screen.findByRole('heading', { name: 'Rules', level: 1 })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/settings/rules');
    cleanup();
    mount('/settings#sync-title');
    expect(await screen.findByRole('heading', { name: 'Sync', level: 1 })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/settings/sync');
  });

  it('shows the list for a malformed hash or an unknown section', async () => {
    await renderSettings('/settings#%E0');
    expect(screen.getByRole('navigation', { name: 'Settings sections' })).toBeTruthy();
    cleanup();
    mount('/settings/nope');
    expect(await screen.findByRole('navigation', { name: 'Settings sections' })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/settings');
  });

  it('shows live Sync and Data status in the list, with the reminder only when sync is off', async () => {
    window.localStorage.removeItem('meridian.backup.lastDownloadedAt.v1');
    const status = (over: Partial<SyncStatus>): SyncStatus => ({ phase: 'off', lastSyncedAt: null, googleEmail: null, pendingChanges: false, message: null, conflict: null, oldCopiesPending: false, ...over });
    store = await createMemoryStore();
    const list = (value: SyncStatus): void => {
      render(<SyncContext.Provider value={{ configured: true, engine: null, status: value, signInError: null, clearSignInError: () => undefined }}>
        <StoreProvider boot={() => Promise.resolve(store!)}><MemoryRouter initialEntries={['/settings']}>
          <Routes><Route path="/settings/:section?" element={<StoreReady loading={<div>loading</div>} failed={(e) => <div>{e.message}</div>}><SettingsPage /></StoreReady>} /></Routes>
        </MemoryRouter></StoreProvider>
      </SyncContext.Provider>);
    };
    list(status({ phase: 'off' }));
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
    expect(within(nav).getByRole('link', { name: /Sync\s*Off/ })).toBeTruthy();
    // The reminder is announced as needing attention, not shown by colour and glyph alone.
    expect(within(nav).getByRole('link', { name: /Data\s*Needs attention:\s*No backup yet/ })).toBeTruthy();
    cleanup();
    list(status({ phase: 'synced', lastSyncedAt: new Date().toISOString(), googleEmail: 'you@gmail.com' }));
    const synced = await screen.findByRole('navigation', { name: 'Settings sections' });
    expect(within(synced).getByRole('link', { name: /Sync\s*Synced just now · you@gmail.com/ })).toBeTruthy();
    expect(within(synced).getByRole('link', { name: /Data\s*No backup downloaded on this device yet/ })).toBeTruthy();
  });
});
