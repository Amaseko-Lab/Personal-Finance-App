// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { answerLocally } from '../../app/assistant/engine';
import { BudgetMeters } from '../../app/overview/DashboardSections';
import { loadOverview, type OverviewModel } from '../../app/overview/query';
import { createCategory } from '../../domain/categorization/category';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

// Budget uses signed net spending (#65), so a category whose refunds outweigh
// its charges has a negative `spent`. The Overview meters and the built-in
// assistant must say so in words, never "−25.00% used" or "spent −$20.00".

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let store: Store | null = null;
afterEach(async () => {
  cleanup();
  await store?.close();
  store = null;
});

/** Groceries: charge $30, refund $50 (net refund $20), $200 assigned. Dining: $100 assigned, nothing spent. */
async function netRefundMonth(extraDiningCharge?: string): Promise<OverviewModel> {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'a', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'groceries', name: 'Groceries' }));
  await store.categories.create(createCategory({ id: 'dining', name: 'Dining' }));
  const expense = (id: string, date: string, amount: string, categoryId: string) =>
    createTransaction({ id, accountId: 'a', date, amount: usd(amount), kind: 'expense', categoryId });
  await store.transactions.saveMany([
    expense('charge', '2026-08-03', '-30.00', 'groceries'),
    expense('refund', '2026-08-10', '50.00', 'groceries'),
    ...(extraDiningCharge !== undefined ? [expense('dine', '2026-08-12', extraDiningCharge, 'dining')] : []),
  ]);
  await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'groceries', month: '2026-08', assigned: usd('200.00'), rollover: 'none' }));
  await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'dining', month: '2026-08', assigned: usd('100.00'), rollover: 'none' }));
  return loadOverview(store, '2026-08');
}

describe('net refund in the Overview budget rows', () => {
  it('has used none of the envelope, not a negative share', async () => {
    const model = await netRefundMonth('-40.00');
    const groceries = model.budgetRows.find((row) => row.categoryId === 'groceries')!;
    expect(groceries.spent.minorUnits).toBe(-2000n);
    expect(groceries.remaining.minorUnits).toBe(22000n);
    expect(groceries.usedBp).toBe(0n);
    const dining = model.budgetRows.find((row) => row.categoryId === 'dining')!;
    expect(dining.usedBp).toBe(4000n);
  });

  it('shows "Refunded" and a 0% meter', async () => {
    const model = await netRefundMonth('-40.00');
    render(<BudgetMeters model={model} />);
    const row = screen.getByText('Groceries').closest('li')!;
    expect(row.textContent).toContain('Refunded $20.00');
    expect(row.textContent).not.toContain('−');
    expect(within(row).getByRole('progressbar').getAttribute('aria-valuetext')).toBe('0.00% used');
  });
});

describe('net refund in the built-in assistant', () => {
  it('answers for one category without "spent −$20.00"', async () => {
    const model = await netRefundMonth('-40.00');
    const text = answerLocally('Am I over budget on groceries?', model).text.join(' ');
    expect(text).toContain('No: Groceries has $220.00 left.');
    expect(text).toContain('Refunds outweighed spending by $20.00, against $200.00 available (0.00% used).');
    expect(text).not.toContain('spent −');
  });

  it('keeps the ordinary wording when spending outweighs refunds', async () => {
    const model = await netRefundMonth('-40.00');
    const text = answerLocally('Am I over budget on dining?', model).text.join(' ');
    expect(text).toContain('You spent $40.00 of $100.00 (40.00% used).');
  });

  it('answers the overall budget when refunds outweigh all spending', async () => {
    const model = await netRefundMonth();
    expect(model.budgetPulse.spent.minorUnits).toBe(-2000n);
    const text = answerLocally('Am I on budget?', model).text.join(' ');
    expect(text).toContain('you assigned $300.00 and refunds outweighed spending by $20.00 in budgeted categories, leaving +$320.00.');
    expect(text).not.toContain('spent −');
  });
});
