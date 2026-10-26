// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AppShell } from '../../app/shell/AppShell';
import { OverviewProvider } from '../../app/overview/OverviewProvider';
import { StoreProvider } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';

let store: Store;
beforeEach(async () => { store = await createMemoryStore(); });
afterEach(async () => { cleanup(); await store.close(); });

function renderRail() {
  render(<StoreProvider boot={() => Promise.resolve(store)}>
    <MemoryRouter><OverviewProvider><AppShell><p>Content</p></AppShell></OverviewProvider></MemoryRouter>
  </StoreProvider>);
  return screen.getByRole('group', { name: 'Key figures' });
}

it('shows named no-data dashes after a brand-new ledger finishes loading', async () => {
  const rail = renderRail();
  await waitFor(() => expect(within(rail).queryByText('Loading…')).toBeNull());
  for (const label of ['Net worth', 'Left to spend', 'Cash flow']) {
    expect(within(rail).getByRole('group', { name: `${label}: no data yet` })).toBeTruthy();
  }
  expect(within(rail).getAllByText('—')).toHaveLength(3);
  expect(rail.textContent).not.toContain('$0.00');
});

it('keeps real zero balances when an account exists', async () => {
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  const rail = renderRail();
  await waitFor(() => expect(within(rail).getAllByText('$0.00')).toHaveLength(3));
  expect(within(rail).queryByText('—')).toBeNull();
});
