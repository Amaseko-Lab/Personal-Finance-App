// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { BudgetRoute } from '../../app/budget/BudgetRoute';
import { GoalsRoute } from '../../app/goals/GoalsRoute';
import { OverviewProvider } from '../../app/overview/OverviewProvider';
import { AppShell } from '../../app/shell/AppShell';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';

let store: Store;
afterEach(async () => {
  cleanup();
  await store.close();
});

it('Budget and Goals open on the rail month and keep one selection across navigation', async () => {
  store = await createMemoryStore();
  const user = userEvent.setup();
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/budget?month=2026-08']}>
        <OverviewProvider>
          <AppShell>
            <nav aria-label="Test pages"><Link to="/budget">Budget view</Link><Link to="/goals">Goals view</Link></nav>
            <StoreReady loading={<p>Loading</p>} failed={(error) => <p>{error.message}</p>}><Routes>
              <Route path="/budget" element={<BudgetRoute />} />
              <Route path="/goals" element={<GoalsRoute />} />
            </Routes></StoreReady>
          </AppShell>
        </OverviewProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
  const rail = screen.getByRole('group', { name: 'Key figures' });
  const assertMonth = async (label: string, railLabel: string) => {
    await screen.findByRole('button', { name: `Choose month, ${label}` });
    await waitFor(() => expect(rail.textContent).toContain(`Budget and cash flow for ${railLabel}`));
  };
  await assertMonth('August 2026', 'Aug 2026');
  await user.click(screen.getByRole('button', { name: 'Next month' }));
  await assertMonth('September 2026', 'Sep 2026');
  await user.click(within(screen.getByRole('navigation', { name: 'Test pages' })).getByText('Goals view'));
  await assertMonth('September 2026', 'Sep 2026');
  await user.click(screen.getByRole('button', { name: 'Previous month' }));
  await assertMonth('August 2026', 'Aug 2026');
  await user.click(within(screen.getByRole('navigation', { name: 'Test pages' })).getByText('Budget view'));
  await assertMonth('August 2026', 'Aug 2026');
});
