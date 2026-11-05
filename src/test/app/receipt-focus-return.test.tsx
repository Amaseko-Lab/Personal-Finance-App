// @vitest-environment jsdom
/** Where focus lands when the receipt scan closes: the phone bar's Add, the header Add, or More. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AppShell } from '../../app/shell/AppShell';
import { OverviewProvider } from '../../app/overview/OverviewProvider';
import { TransactionsRoute } from '../../app/transactions/TransactionsRoute';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { ToastProvider } from '../../components/ui';
import { createAccount } from '../../domain/ledger/account';
import { createMemoryStore, type Store } from '../../store';

let store: Store | undefined;
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await store?.close(); });

async function mount(phone: boolean, addRequest = false): Promise<ReturnType<typeof userEvent.setup>> {
  vi.stubGlobal('matchMedia', () => ({ matches: phone, addEventListener: () => undefined, removeEventListener: () => undefined }));
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'acc', name: 'Checking', type: 'checking' }));
  const boot = store;
  render(<MemoryRouter initialEntries={[{ pathname: '/transactions', state: addRequest ? { addTransaction: true } : null }]}>
    <StoreProvider boot={() => Promise.resolve(boot)}>
      <StoreReady loading={<p>Loading</p>} failed={(e) => <p>{e.message}</p>}>
        <ToastProvider><OverviewProvider><AppShell>
          <Routes><Route path="/transactions" element={<TransactionsRoute />} /></Routes>
        </AppShell></OverviewProvider></ToastProvider>
      </StoreReady>
    </StoreProvider>
  </MemoryRouter>);
  await screen.findByLabelText('Search');
  return userEvent.setup();
}

describe('receipt scan focus return', () => {
  // The phone reaches this form from the Add screen's "Transfer or split", which sends the add request.
  it.each(['Escape', 'Cancel'])('phone: returns to the bar Add after the form scan closes (%s)', async (how) => {
    const user = await mount(true, true);
    const barAdd = document.querySelector<HTMLElement>('.meridian-nav__add');
    expect(barAdd).not.toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Scan a receipt instead' }));
    const scanner = screen.getByRole('dialog', { name: 'Scan a receipt' });
    if (how === 'Cancel') await user.click(within(scanner).getByRole('button', { name: 'Cancel' }));
    else await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(barAdd));
  });

  it('desktop: returns to the header Add', async () => {
    const user = await mount(false);
    const headerAdd = screen.getByRole('button', { name: 'Add transaction' });
    await user.click(headerAdd);
    await user.click(await screen.findByRole('button', { name: 'Scan a receipt instead' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(headerAdd));
  });

  it('phone: Scan receipt from More still returns to More', async () => {
    const user = await mount(true);
    const more = screen.getAllByRole('button', { name: 'More' }).find((b) => b.classList.contains('txn-more'))!;
    await user.click(more);
    await user.click(within(screen.getByRole('dialog', { name: 'More actions' })).getByRole('button', { name: 'Scan receipt' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(more));
  });
});
