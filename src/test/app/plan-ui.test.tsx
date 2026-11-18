// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  it('keeps the disclosure, lead result, readouts and chart before Adjust assumptions', async () => {
    await renderPlan();
    const lead = await screen.findByTestId('plan-final');
    const order = [
      screen.getByText(/not a prediction, and not financial advice/),
      lead,
      screen.getByTestId('plan-start'),
      screen.getByRole('figure', { name: /Projected net worth/ }),
      screen.getByRole('heading', { level: 2, name: 'Adjust assumptions' }),
      screen.getByLabelText('Scenario name'),
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.queryByTestId('projection-readout')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Milestones' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: 'Where this starts' })).toBeDefined();
  });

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

  it('changes the projection with a category amount, saves it, copies it and resets it', async () => {
    const user = userEvent.setup();
    const store = await renderPlan();
    await user.click(await screen.findByRole('button', { name: 'Save as my plan' }));
    await screen.findByText('Plan saved.');

    expect(screen.getByRole('heading', { name: 'Spending by category' })).toBeDefined();
    expect(screen.getByText(/Try spending more or less in a category/)).toBeDefined();
    const table = screen.getByRole('table', { name: /Average monthly spending over the last 12 months/ });
    expect(within(table).getByRole('columnheader', { name: 'Now (12-month average)' })).toBeDefined();
    expect(within(table).getByRole('columnheader', { name: 'In this plan' })).toBeDefined();
    expect(screen.queryByTestId('plan-cat-summary')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset all' })).toBeNull();

    // Every input is named after its category and starts at what is spent now.
    const groceries = screen.getByRole('textbox', { name: 'Groceries: monthly amount in this plan' }) as HTMLInputElement;
    expect(groceries.value).toBe('600.00');
    expect(screen.getByRole('textbox', { name: 'Dining: monthly amount in this plan' })).toBeDefined();

    const before = screen.getByTestId('plan-final-net-worth').textContent;
    await user.clear(groceries);
    await user.type(groceries, '400');
    const summary = await screen.findByTestId('plan-cat-summary');
    expect(summary.textContent).toContain('Category changes: −$200.00 a month →');
    expect(summary.textContent).toMatch(/\+\$[\d,]+\.\d{2} by \d{4} \(net worth\)/);
    expect(screen.getByTestId('plan-final-net-worth').textContent).not.toBe(before);
    expect(within(table).getByText('a month', { exact: false }).textContent).toContain('−$200.00');
    expect(screen.getByText('Unsaved')).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByText('Scenario saved.');
    const saved = (await store.planScenarios.list())[0]!;
    expect(saved.categoryChanges.map((c) => [c.categoryId, c.change.toDecimalString()])).toEqual([['groceries', '-200.00']]);

    // Duplicating copies the changes, and the comparison shows them.
    await user.click(screen.getByRole('button', { name: 'Duplicate' }));
    await screen.findByText('Scenario duplicated.');
    const copy = (await store.planScenarios.list())[1]!;
    expect(copy.categoryChanges.map((c) => c.change.toDecimalString())).toEqual(['-200.00']);
    const compare = await screen.findByTestId('plan-compare');
    expect(within(compare).getByRole('columnheader', { name: 'Category changes' })).toBeDefined();
    expect(within(compare).getAllByText('a month', { exact: false })).toHaveLength(2);

    // Reset all clears the rows and the summary; saving stores no changes.
    await user.click(screen.getByRole('button', { name: 'Reset all' }));
    expect((screen.getByRole('textbox', { name: 'Groceries: monthly amount in this plan' }) as HTMLInputElement).value).toBe('600.00');
    expect(screen.queryByTestId('plan-cat-summary')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await vi.waitFor(async () => expect((await store.planScenarios.list())[1]!.categoryChanges).toEqual([]));
  }, 20_000);

  it('flags an unreadable category amount and keeps the last good change', async () => {
    const user = userEvent.setup();
    await renderPlan();
    const dining = await screen.findByRole('textbox', { name: 'Dining: monthly amount in this plan' });
    await user.clear(dining);
    await user.type(dining, '150');
    expect((await screen.findByTestId('plan-cat-summary')).textContent).toContain('−$100.00 a month');
    await user.type(dining, 'x');
    expect(dining.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toMatch(/^Dining: enter an amount/);
    expect(screen.getByTestId('plan-cat-summary').textContent).toContain('−$100.00 a month');
  });

  it('says so when the category changes would take spending below zero', async () => {
    const user = userEvent.setup();
    await renderPlan();
    const groceries = await screen.findByRole('textbox', { name: 'Groceries: monthly amount in this plan' });
    await user.clear(groceries);
    await user.type(groceries, '0');
    expect((await screen.findByTestId('plan-cat-summary')).textContent).toContain('−$600.00 a month');
    expect(screen.getByTestId('plan-cat-summary').textContent).not.toContain('held at zero');
    // Changes sit on top of the chosen basis: with only $100 a month of spending, −$600 goes below zero.
    await user.click(screen.getAllByRole('radio', { name: 'My figure' })[1]!);
    const manual = screen.getByLabelText('Monthly spending');
    await user.type(manual, '100');
    expect(screen.getByTestId('plan-cat-summary').textContent).toContain('so it is held at zero');
  });

  it('includes a CPF OA, pays an event from it first, and saves it', async () => {
    const user = userEvent.setup();
    const store = await renderPlan();
    await user.click(await screen.findByRole('button', { name: 'Save as my plan' }));
    await screen.findByText('Plan saved.');
    expect(screen.queryByLabelText('OA balance now')).toBeNull();
    expect(screen.queryByTestId('plan-cpf-final')).toBeNull();

    await user.click(screen.getByRole('checkbox', { name: 'Include CPF OA' }));
    expect((screen.getByLabelText('OA interest (% a year)') as HTMLInputElement).value).toBe('2.5');
    expect(screen.getByText(/Rises with your income growth and stops at retirement/)).toBeDefined();
    await user.clear(screen.getByLabelText('OA balance now'));
    await user.type(screen.getByLabelText('OA balance now'), '10000');
    await user.clear(screen.getByLabelText('Monthly OA contribution'));
    await user.type(screen.getByLabelText('Monthly OA contribution'), '1000');
    expect(screen.getByTestId('plan-cpf-final').textContent).toMatch(/\$/);
    expect(screen.getByText(/shown separately and not counted toward financial independence/)).toBeDefined();
    expect(screen.queryByTestId('plan-cpf-short')).toBeNull();

    const form = screen.getByRole('form', { name: 'Add a planned event' });
    await user.type(within(form).getByLabelText('Event'), 'HDB downpayment');
    fireEvent.change(within(form).getByLabelText('Month'), { target: { value: '2028-06' } });
    await user.type(within(form).getByLabelText('Amount'), '500000');
    await user.click(within(form).getByRole('checkbox', { name: 'Pay from CPF OA first' }));
    await user.click(within(form).getByRole('button', { name: 'Add event' }));
    expect(screen.getByText(/Jun 2028 · CPF OA first/)).toBeDefined();
    expect((await screen.findByTestId('plan-cpf-short')).textContent).toMatch(/CPF OA runs short in Jun 2028; the rest comes from cash\./);
    // Money-in events cannot be paid from CPF.
    await user.selectOptions(within(form).getByLabelText('Direction'), 'in');
    expect(within(form).queryByRole('checkbox', { name: 'Pay from CPF OA first' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByText('Scenario saved.');
    const saved = (await store.planScenarios.list())[0]!;
    expect(saved.cpf?.startBalance.toDecimalString()).toBe('10000.00');
    expect(saved.cpf?.monthlyContribution.toDecimalString()).toBe('1000.00');
    expect(saved.cpf?.interestBp).toBe(250);
    expect(saved.events[0]!.payFromCpfFirst).toBe(true);

    // Switching it off removes the CPF from the plan.
    await user.click(screen.getByRole('checkbox', { name: 'Include CPF OA' }));
    expect(screen.queryByTestId('plan-cpf-final')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await vi.waitFor(async () => expect((await store.planScenarios.list())[0]!.cpf).toBeUndefined());
  }, 20_000);

  it('moves focus into and out of the inline delete confirmation', async () => {
    const user = userEvent.setup();
    const store = await renderPlan();
    await user.click(await screen.findByRole('button', { name: 'Save as my plan' }));
    await screen.findByText('Plan saved.');
    await user.click(screen.getByRole('button', { name: 'Duplicate' }));
    await screen.findByText('Scenario duplicated.');

    // Open: focus lands on the safe choice.
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const keep = screen.getByRole('button', { name: 'Keep' });
    expect(document.activeElement).toBe(keep);

    // Cancel: focus returns to the button that opened it, and nothing is deleted.
    await user.click(keep);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete' }));
    expect(await store.planScenarios.list()).toHaveLength(2);

    // Confirm: the button is gone; focus goes to the announced result.
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep' }));
    await user.click(screen.getByRole('button', { name: /^Delete “/ }));
    const status = await screen.findByText('Scenario deleted.');
    expect(status.getAttribute('role')).toBe('status');
    await vi.waitFor(() => expect(document.activeElement).toBe(status));
    expect(await store.planScenarios.list()).toHaveLength(1);
  });

  it('explains that there is nothing to project on an empty ledger', async () => {
    await renderPlan(false);
    expect(await screen.findByText('Nothing to project from yet')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Go to transactions' }).getAttribute('href')).toBe('/transactions');
    expect(document.querySelector('.meridian-readout')).toBeNull();
  });
});
