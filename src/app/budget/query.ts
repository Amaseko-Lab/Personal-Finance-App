import { Budget, type CategoryMonthResult } from '../../domain/budget/budget';
import type { BudgetAssignment } from '../../domain/budget/assignment';
import { month, type Month } from '../../domain/budget/month';
import type { Transaction } from '../../domain/ledger/transaction';
import { Ledger } from '../../domain/ledger/ledger';
import type { Money } from '../../domain/money/money';
import type { Store } from '../../store';

export interface BudgetRow extends CategoryMonthResult {
  /** Presentation magnitude; `spent` retains its authoritative signed value. */
  readonly spentMagnitude: Money;
  readonly name: string;
  readonly archived: boolean;
  readonly assignment: BudgetAssignment | undefined;
  readonly policySourceMonth: Month | undefined;
}

export interface BudgetMonthModel {
  readonly month: Month;
  readonly currency: string;
  readonly rows: readonly BudgetRow[];
  /** The authoritative ledger facts the rows were composed from (audit drill). */
  readonly transactions: readonly Transaction[];
}

/** Reads authoritative facts; all envelope equations remain in Budget. */
export async function loadBudgetMonth(store: Store, selectedMonth: string): Promise<BudgetMonthModel> {
  const selected = month(selectedMonth);
  const [accounts, transactions, assignments, categories] = await Promise.all([
    store.accounts.list(), store.transactions.list(),
    store.budgetAssignments.list(), store.categories.list(),
  ]);
  const ledger = Ledger.from(accounts, transactions);
  const budget = Budget.from(assignments, ledger);
  const byId = new Map(categories.map((category) => [category.id, category]));
  const ids = new Set([...byId.keys(), ...budget.monthResults(selected).map((row) => row.categoryId)]);
  const rows = [...ids].sort().map((categoryId): BudgetRow => {
    const category = byId.get(categoryId);
    const history = assignments.filter((assignment) =>
      assignment.categoryId === categoryId && assignment.month <= selected,
    ).sort((a, b) => a.month < b.month ? -1 : a.month > b.month ? 1 : 0);
    const result = budget.categoryForMonth(categoryId, selected);
    return {
      ...result,
      spentMagnitude: result.spent.abs(),
      name: category?.name ?? categoryId,
      archived: category?.archived ?? false,
      assignment: history.find((assignment) => assignment.month === selected),
      policySourceMonth: history.at(-1)?.month,
    };
  });
  return { month: selected, currency: ledger.currency, rows, transactions };
}
