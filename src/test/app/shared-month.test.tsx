// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { BudgetRoute } from '../../app/budget/BudgetRoute';
import { GoalsRoute } from '../../app/goals/GoalsRoute';
import { OverviewProvider, useOverview } from '../../app/overview/OverviewProvider';
import { AppShell } from '../../app/shell/AppShell';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';

let store: Store;

/** The month of the one app-level Overview model (the shell's figure rail showed it until design round 4). */
function ModelMonth(): React.ReactElement {
  const { model } = useOverview();
  return <output data-testid="model-month">{model === null ? '' : String(model.month)}</output>;
}
afterEach(async () => {
  cleanup();
  await store.close();
});

it('Budget, Goals and the app-level Overview model keep one month selection across navigation', async () => {
  store = await createMemoryStore();
  const user = userEvent.setup();
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/budget?month=2026-08']}>
        <OverviewProvider>
          <AppShell>
            <ModelMonth />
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
  const assertMonth = async (label: string, modelMonth: string) => {
    await screen.findByRole('button', { name: `Choose month, ${label}` });
    await waitFor(() => expect(screen.getByTestId('model-month').textContent).toBe(modelMonth));
  };
  await assertMonth('August 2026', '2026-08');
  await user.click(screen.getByRole('button', { name: 'Next month' }));
  await assertMonth('September 2026', '2026-09');
  await user.click(within(screen.getByRole('navigation', { name: 'Test pages' })).getByText('Goals view'));
  await assertMonth('September 2026', '2026-09');
  await user.click(screen.getByRole('button', { name: 'Previous month' }));
  await assertMonth('August 2026', '2026-08');
  await user.click(within(screen.getByRole('navigation', { name: 'Test pages' })).getByText('Budget view'));
  await assertMonth('August 2026', '2026-08');
});
