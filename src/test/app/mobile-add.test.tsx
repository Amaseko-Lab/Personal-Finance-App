// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { TransactionsRoute } from '../../app/transactions/TransactionsRoute';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { createAccount } from '../../domain/ledger/account';
import { createMemoryStore, type Store } from '../../store';

let store: Store;
afterEach(async () => { cleanup(); await store?.close(); });

async function mount(): Promise<void> {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  function Harness(): React.ReactElement {
    const [request, setRequest] = useState('first');
    const [, refresh] = useState(0);
    return <>
      <button onClick={() => refresh((n) => n + 1)}>Render again</button>
      <button onClick={() => setRequest('second')}>New request</button>
      <TransactionsPage addRequest={request} />
    </>;
  }
  render(<MemoryRouter><StoreProvider boot={() => Promise.resolve(store)}>
    <StoreReady loading={<p>Loading</p>} failed={(e) => <p>{e.message}</p>}>
      <ToastProvider><Harness /></ToastProvider>
    </StoreReady>
  </StoreProvider></MemoryRouter>);
}

it('opens add-by-typing once per request key', async () => {
  const user = userEvent.setup();
  await mount();
  await screen.findByRole('heading', { name: 'Add transaction' });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(screen.getByRole('button', { name: 'Render again' }));
  expect(screen.queryByRole('heading', { name: 'Add transaction' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'New request' }));
  expect(await screen.findByRole('heading', { name: 'Add transaction' })).toBeDefined();
});

it('switches from typing to scanning and back with focus in the form', async () => {
  const user = userEvent.setup();
  await mount();
  await user.click(await screen.findByRole('button', { name: 'Scan a receipt instead' }));
  const scanner = screen.getByRole('dialog', { name: 'Scan a receipt' });
  expect(screen.queryByRole('heading', { name: 'Add transaction' })).toBeNull();
  await user.click(within(scanner).getByRole('button', { name: 'Type' }));
  expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Add transaction' })).toBeDefined();
  expect(document.querySelector('.txn-form-host')?.contains(document.activeElement)).toBe(true);
  // A cancelled scanner can be opened again from the form, with its first step reset.
  await user.click(screen.getByRole('button', { name: 'Scan a receipt instead' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.activeElement).not.toBe(document.body);
});

it('the route opens the add form from the Add request, then drops the request from history', async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  function Where(): React.ReactElement {
    const location = useLocation();
    return <p data-testid="where">{location.pathname}{location.search}:{JSON.stringify(location.state)}</p>;
  }
  render(<MemoryRouter initialEntries={[{ pathname: '/transactions', search: '?status=cleared', state: { addTransaction: true } }]}>
    <StoreProvider boot={() => Promise.resolve(store)}>
      <StoreReady loading={<p>Loading</p>} failed={(e) => <p>{e.message}</p>}>
        <ToastProvider><Routes><Route path="/transactions" element={<><TransactionsRoute /><Where /></>} /></Routes></ToastProvider>
      </StoreReady>
    </StoreProvider>
  </MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Add transaction' })).toBeDefined();
  // Replaced in place: same page and filters, no request left for a reload or Back to replay.
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/transactions?status=cleared:null'));
  expect(screen.getByRole('heading', { name: 'Add transaction' })).toBeDefined();
});
