// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { OverviewProvider, useOverview } from '../../app/overview/OverviewProvider';
import * as overviewQuery from '../../app/overview/query';
import { AppShell } from '../../app/shell/AppShell';
import { StoreProvider } from '../../app/store/StoreProvider';
import { addTransaction } from '../../app/transactions/commands';
import { createAccount } from '../../domain/ledger/account';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

let store: Store;

beforeEach(async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await addTransaction(store, {
    accountId: 'checking', date: '2026-08-01', amount: Money.fromDecimalString('1000.00', 'USD'),
    kind: 'income', status: 'cleared',
  });
  await store.budgetAssignments.upsert(createBudgetAssignment({
    categoryId: 'groceries', month: '2026-08', assigned: Money.fromDecimalString('200.00', 'USD'), rollover: 'none',
  }));
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await store.close();
});

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}

/**
 * The three app-level figures the shell's rail showed until design round 4,
 * read straight from the one Overview model, so a same-page write is seen
 * without a route change.
 */
function Figures() {
  const { model } = useOverview();
  if (model === null) return null;
  return (
    <dl aria-label="Model figures">
      <div><dt>Net worth</dt><dd>{model.netWorth.toDecimalString()}</dd></div>
      <div><dt>Left to spend</dt><dd>{model.budgetPulse.remaining.toDecimalString()}</dd></div>
      <div><dt>Cash flow</dt><dd>{model.monthFlow.ordinaryNet.toDecimalString()}</dd></div>
    </dl>
  );
}

function renderShell() {
  return render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/transactions?month=2026-08']}>
        <OverviewProvider><AppShell><Figures /><Location /></AppShell></OverviewProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
}

function reading(label: string): string | null {
  const figures = within(screen.getByLabelText('Model figures'));
  return figures.getByText(label).parentElement!.textContent;
}

async function saveExpense(): Promise<void> {
  await addTransaction(store, {
    accountId: 'checking', date: '2026-08-02', amount: Money.fromDecimalString('-10.00', 'USD'),
    kind: 'expense', status: 'cleared', categoryId: 'groceries',
  });
}

async function waitForInitialFigures(): Promise<void> {
  await waitFor(() => expect(reading('Net worth')).toBe('Net worth1000.00'));
  expect(reading('Left to spend')).toBe('Left to spend200.00');
  expect(reading('Cash flow')).toBe('Cash flow1000.00');
}

describe('Overview store-change refresh (issue #22)', () => {
  it('updates all app-level figures after saving a transaction on the same page', async () => {
    renderShell();
    await waitForInitialFigures();
    await act(saveExpense);
    await waitFor(() => expect(reading('Net worth')).toBe('Net worth990.00'));
    expect(reading('Left to spend')).toBe('Left to spend190.00');
    expect(reading('Cash flow')).toBe('Cash flow990.00');
    expect(screen.getByTestId('location').textContent).toBe('/transactions?month=2026-08');
  });

  it('coalesces a burst of writes into one background refresh after the last write', async () => {
    const load = vi.spyOn(overviewQuery, 'loadOverview');
    renderShell();
    await waitForInitialFigures();
    expect(load).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();

    // Spread writes over more than one debounce window: each write restarts it.
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await saveExpense();
        await vi.advanceTimersByTimeAsync(50);
      });
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(149); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(reading('Net worth')).toBe('Net worth1000.00');
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(load).toHaveBeenCalledTimes(2);
    expect(reading('Net worth')).toBe('Net worth900.00');
    expect(reading('Left to spend')).toBe('Left to spend100.00');
    expect(reading('Cash flow')).toBe('Cash flow900.00');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('unsubscribes and cancels a pending refresh when unmounted', async () => {
    const offChange = vi.fn();
    const onChange = store.onChange.bind(store);
    vi.spyOn(store, 'onChange').mockImplementation((listener) => {
      const unsubscribe = onChange(listener);
      return () => { offChange(); unsubscribe(); };
    });
    const load = vi.spyOn(overviewQuery, 'loadOverview');
    const view = renderShell();
    await waitForInitialFigures();
    vi.useFakeTimers();
    await act(saveExpense);
    view.unmount();
    expect(offChange).toHaveBeenCalledTimes(1);
    await saveExpense();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(load).toHaveBeenCalledTimes(1);
  });
});
