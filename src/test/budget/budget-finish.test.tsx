// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BudgetPage } from '../../app/budget/BudgetPage';
import type { BudgetData } from '../../app/budget/useBudget';
import type { BudgetRow } from '../../app/budget/query';
import { month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';
import { createBudgetAssignment } from '../../domain/budget/assignment';

afterEach(cleanup);
const usd = (value: string) => Money.fromDecimalString(value, 'USD');
const selected = month('2026-09');

function setup(overrides: Partial<BudgetRow> = {}, writeError: BudgetData['writeError'] = null) {
  const zero = usd('0.00');
  const row: BudgetRow = {
    categoryId: 'salary', name: 'Salary', month: selected, archived: false,
    assignment: undefined, policySourceMonth: undefined, assigned: zero,
    carryIn: zero, available: zero, spent: zero, spentMagnitude: zero,
    remaining: zero, isOverspent: false, overspent: zero, rollover: 'none', usedBp: null,
    ...overrides,
  };
  const setAssignment = vi.fn<BudgetData['setAssignment']>().mockResolvedValue(true);
  const clearAssignment = vi.fn<BudgetData['clearAssignment']>().mockResolvedValue(true);
  const noop = () => undefined;
  render(<BudgetPage data={{
    selected, model: { month: selected, currency: 'USD', rows: [row], transactions: [], readyToAssign: zero, copyable: [] },
    loading: false, error: null, writeError, drillCategoryId: null,
    setAssignment, clearAssignment, gotoPreviousMonth: noop, gotoNextMonth: noop,
    gotoMonth: noop, openDrill: noop, closeDrill: noop, reload: async () => undefined,
    coverOverspend: async () => null, copyPreviousMonth: async () => null,
  }} />);
  return { user: userEvent.setup(), input: screen.getByRole('textbox'), setAssignment, clearAssignment };
}

const assignment = createBudgetAssignment({ categoryId: 'salary', month: selected, assigned: usd('50.00'), rollover: 'none' });

it.each(['Enter', 'Tab'])('saves a changed trimmed assignment on %s', async (key) => {
  const { user, input, setAssignment } = setup();
  await user.type(input, ' 120.00 ');
  await user.keyboard(`{${key}}`);
  expect(setAssignment).toHaveBeenCalledExactlyOnceWith('salary', usd('120.00'), 'none');
});

it.each(['', '   ', ' 50.00 '])('does not save empty or unchanged input %j on blur', async (value) => {
  const { user, input, setAssignment } = setup({ assignment, assigned: usd('50.00') });
  await user.clear(input);
  if (value) await user.type(input, value);
  await user.tab();
  expect(setAssignment).not.toHaveBeenCalled();
});

it.each(['Enter', 'Tab'])('does not duplicate an Enter save when focus leaves (%s)', async (key) => {
  const { user, input, setAssignment } = setup();
  let resolve!: (saved: boolean) => void;
  setAssignment.mockImplementation(() => new Promise<boolean>((done) => { resolve = done; }));
  await user.type(input, '20.00');
  await user.keyboard(`{Enter}{${key}}`);
  expect(setAssignment).toHaveBeenCalledTimes(1);
  resolve(true);
});

it.each(['Enter', 'Tab'])('validates negative and inexact values on %s with the existing accessible error', async (key) => {
  const { user, input, setAssignment } = setup();
  for (const [value, message] of [
    ['-1.00', 'Assignments cannot be negative.'],
    ['1.001', 'Enter an exact amount like 120.00 (no symbols).'],
    ['$12', 'Enter an exact amount like 120.00 (no symbols).'],
  ]) {
    await user.clear(input);
    await user.type(input, value!);
    await user.keyboard(`{${key}}`);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(message);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
  }
  expect(setAssignment).not.toHaveBeenCalled();
});

it('keeps store write errors wired to the assignment input', () => {
  const { input } = setup({}, { categoryId: 'salary', message: 'Could not save. Try again.' });
  expect(screen.getByRole('alert').textContent).toBe('Could not save. Try again.');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
});

it.each([false, true])('offers Clear only with an assignment (%s) and returns focus to its input', async (assigned) => {
  const { user, input, clearAssignment } = setup(assigned ? { assignment } : {});
  await user.click(screen.getByRole('button', { name: /Unspent money for Salary/ }));
  const menu = screen.getByRole('menu');
  expect(within(menu).getAllByRole('menuitem')).toHaveLength(assigned ? 4 : 3);
  if (assigned) {
    expect(within(menu).getByRole('separator')).toBeDefined();
    await user.click(within(menu).getByRole('menuitem', { name: /Clear assignment/ }));
    expect(clearAssignment).toHaveBeenCalledExactlyOnceWith('salary');
    await waitFor(() => expect(document.activeElement).toBe(input));
  } else expect(within(menu).queryByRole('menuitem', { name: /Clear assignment/ })).toBeNull();
});

it.each([8999n, 9000n, 9999n, 10000n])('tones the meter at %s basis points, with no status badge', (usedBp) => {
  setup({ assignment, assigned: usd('50.00'), spent: usd('45.00'), remaining: usedBp === 10000n ? usd('0.00') : usd('5.00'), usedBp });
  const attention = usedBp >= 9000n && usedBp < 10000n;
  const row = screen.getByText('Salary').closest('tr')!;
  const meter = within(row).getByRole('progressbar');
  expect(meter.classList.contains(`meridian-meter--${attention ? 'attention' : 'meter'}`)).toBe(true);
  expect(row.querySelectorAll('.meridian-badge')).toHaveLength(0);
});

it('shows unsigned zero in rows, totals and summary, and a muted dash for unused income', async () => {
  const { user } = setup();
  expect(document.querySelector('.meridian-budget')?.textContent).not.toContain('+$0.00');
  const row = screen.getByText('Salary').closest('tr')!;
  expect(row.querySelector('[data-budget-cell="remaining"]')?.textContent).toBe('$0.00');
  expect(row.querySelector('[data-budget-cell="used"]')?.textContent).toBe('—');
  expect(row.querySelector('[data-budget-cell="used"] .meridian-budget__unused')).not.toBeNull();
  await user.click(within(row).getByRole('button', { name: /Unspent money/ }));
  expect(screen.getAllByRole('menuitem')).toHaveLength(3);
});
