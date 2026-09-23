// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { PlanPage } from '../../app/plan/PlanPage';
import { usePlan } from '../../app/plan/usePlan';
import { StoreProvider, StoreReady, useStore } from '../../app/store/StoreProvider';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { month } from '../../domain/budget/month';
import { createMemoryStore, type Store } from '../../store';

let stores: Store[] = [];
afterEach(async () => { cleanup(); await Promise.all(stores.map((s) => s.close())); stores = []; });

function Harness(): React.ReactElement {
  const data = usePlan(useStore(), month('2026-10'));
  return <PlanPage data={data} />;
}

async function renderPlan(seed = true): Promise<Store> {
  const store = await createMemoryStore(); stores.push(store);
  if (seed) await seedPortfolio(store);
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/plan']}>
        <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
          <Harness />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  return store;
}

describe('Plan page (roadmap Stage 15)', () => {
  it('previews default assumptions over the real starting point and saves them as a plan', async () => {
    const user = userEvent.setup();
    const store = await renderPlan();
    expect((await screen.findByTestId('plan-start')).textContent).toContain('$79,050.00');
    expect(screen.getByText(/Default assumptions \(not saved\)/)).toBeDefined();
    expect(screen.getByTestId('plan-surplus').textContent).toContain('+$3,000.00');
    expect(screen.getByRole('table', { name: /Projected net worth — Base plan, by year/ })).toBeDefined();
    expect(within(screen.getByTestId('plan-milestones')).getByText('Vacation fully funded')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Save as my plan' }));
    expect(await screen.findByText('Plan saved.')).toBeDefined();
    expect((await store.planScenarios.list()).map((s) => s.name)).toEqual(['Base plan']);
  });

  it('re-projects live as assumptions change, flags invalid input, and persists on save', async () => {
    const user = userEvent.setup();
    const store = await renderPlan();
    await user.click(await screen.findByRole('button', { name: 'Save as my plan' }));
    await screen.findByText('Plan saved.');
    const before = screen.getByTestId('plan-final-net-worth').textContent;
    const input = screen.getByLabelText('Investment return (%/yr)');
    await user.clear(input);
    await user.type(input, '9');
    expect(screen.getByTestId('plan-final-net-worth').textContent).not.toBe(before);
    expect(screen.getByText('Unsaved')).toBeDefined();
    await user.clear(input);
    await user.type(input, 'nine');
    expect(screen.getByText(/enter a percentage/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Save plan' }).hasAttribute('disabled')).toBe(true);
    await user.clear(input);
    await user.type(input, '7.25');
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByText('Scenario saved.');
    expect((await store.planScenarios.list())[0]!.expectedReturnBp).toBe(725);
  });

  it('adds a planned event, duplicates a scenario and compares them', async () => {
    const user = userEvent.setup();
    const store = await renderPlan();
    await user.click(await screen.findByRole('button', { name: 'Save as my plan' }));
    await screen.findByText('Plan saved.');
    const form = screen.getByRole('form', { name: 'Add a planned event' });
    await user.type(within(form).getByLabelText('Event'), 'New car');
    fireEvent.change(within(form).getByLabelText('Month'), { target: { value: '2028-06' } });
    await user.type(within(form).getByLabelText('Amount'), '25000');
    await user.click(within(form).getByRole('button', { name: 'Add event' }));
    expect(screen.getByText('New car')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByText('Scenario saved.');
    expect((await store.planScenarios.list())[0]!.events[0]!.amount.toDecimalString()).toBe('-25000.00');
    await user.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(await screen.findByTestId('plan-compare')).toBeDefined();
    expect((await store.planScenarios.list()).map((s) => s.name)).toEqual(['Base plan', 'Base plan (copy)']);
  });

  it('explains that there is nothing to project on an empty ledger', async () => {
    await renderPlan(false);
    expect(await screen.findByText('Nothing to project from yet')).toBeDefined();
  });
});
