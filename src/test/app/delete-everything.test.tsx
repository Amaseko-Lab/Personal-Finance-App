// @vitest-environment jsdom
// Delete everything (board: SettingsData.dc.html): a confirm step, then an empty Meridian.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { SettingsPage } from '../../app/sections/SettingsPage';
import { ToastProvider } from '../../components/ui';
import { createMemoryStore, type Store } from '../../store';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { clearMeridianKeys, deleteEverything, emptiedBackup } from '../../app/settings/delete-everything';
import { describeWhatGoes } from '../../app/settings/DeleteEverythingSection';

let store: Store | undefined;
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear(); sessionStorage.clear();
  if (store !== undefined) { await store.close(); store = undefined; }
});

async function seed(target: Store): Promise<void> {
  await target.accounts.create({ id: 'a', name: 'Checking', type: 'checking', currency: 'USD' });
  await target.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await target.transactions.create(createTransaction({ id: 't', accountId: 'a', date: '2026-01-01', amount: Money.fromDecimalString('-1.00', 'USD'), kind: 'expense', memo: 'Cafe' }));
}

describe('deleteEverything', () => {
  it('empties every collection and keeps the backup shape', async () => {
    store = await createMemoryStore();
    await seed(store);
    const before = await store.backup.export();
    const emptied = emptiedBackup(before);
    for (const [key, value] of Object.entries(emptied)) {
      if (Array.isArray((before as unknown as Record<string, unknown>)[key])) expect(value).toEqual([]);
      else expect(value).toEqual((before as unknown as Record<string, unknown>)[key]);
    }
    await deleteEverything(store, { storages: [] });
    expect(await store.accounts.list()).toEqual([]);
    expect(await store.categories.list()).toEqual([]);
    expect(await store.transactions.list()).toEqual([]);
  });

  it('turns sync off before it touches the data, and clears only Meridian keys', async () => {
    store = await createMemoryStore();
    await seed(store);
    const order: string[] = [];
    const target = store;
    const turnOffSync = vi.fn(async () => { order.push(`sync-off with ${(await target.accounts.list()).length} account`); });
    localStorage.setItem('meridian.home.hide-balances.v1', '1');
    localStorage.setItem('other-app', 'keep');
    await deleteEverything(store, { turnOffSync, storages: [localStorage] });
    expect(order).toEqual(['sync-off with 1 account']);
    expect(localStorage.getItem('meridian.home.hide-balances.v1')).toBeNull();
    expect(localStorage.getItem('other-app')).toBe('keep');
  });

  it('stops before deleting when sync cannot be turned off', async () => {
    store = await createMemoryStore();
    await seed(store);
    await expect(deleteEverything(store, { turnOffSync: () => Promise.reject(new Error('offline')), storages: [] })).rejects.toThrow('offline');
    expect((await store.accounts.list()).length).toBe(1);
  });

  it('clearMeridianKeys tolerates a missing storage area', () => {
    expect(() => clearMeridianKeys(null)).not.toThrow();
  });

  it('describes what goes in plain words', () => {
    expect(describeWhatGoes({ transactions: 1, accounts: 2, goals: 0, holdings: 3 })).toBe('1 transaction, 2 accounts, 0 goals and 3 holdings');
  });
});

describe('Delete everything on the Data page', () => {
  it('asks first, can be cancelled, then empties Meridian and says so', async () => {
    store = await createMemoryStore();
    await seed(store);
    render(<ToastProvider><StoreProvider boot={() => Promise.resolve(store!)}><MemoryRouter initialEntries={['/settings/data']}>
      <Routes><Route path="/settings/:section?" element={<StoreReady loading={<div>loading</div>} failed={(e) => <div>{e.message}</div>}><SettingsPage /></StoreReady>} /></Routes>
    </MemoryRouter></StoreProvider></ToastProvider>);
    const user = userEvent.setup();
    const section = await screen.findByRole('region', { name: 'Delete everything' });
    expect(within(section).getByText(/This cannot be undone/)).toBeTruthy();

    await user.click(within(section).getByRole('button', { name: 'Delete all data' }));
    let dialog = await screen.findByRole('alertdialog', { name: 'Delete all data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Keep my data' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Delete all data?' })).toBeNull());
    expect((await store.accounts.list()).length).toBe(1);

    await user.click(within(section).getByRole('button', { name: 'Delete all data' }));
    dialog = await screen.findByRole('alertdialog', { name: 'Delete all data?' });
    await waitFor(() => expect(dialog.textContent).toMatch(/1 transaction, 1 account/));
    await user.click(within(dialog).getByRole('button', { name: 'Delete all data' }));
    expect(await screen.findByText('All data deleted')).toBeTruthy();
    expect(await store.accounts.list()).toEqual([]);
    expect(await store.transactions.list()).toEqual([]);
  });
});
