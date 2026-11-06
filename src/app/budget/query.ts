import { Budget, type CategoryMonthResult } from '../../domain/budget/budget';
import type { BudgetAssignment } from '../../domain/budget/assignment';
import { month, previousMonth, type Month } from '../../domain/budget/month';
import { availabilityPulse } from '../goals/availability';
import { usedShare } from '../overview/query';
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
  /** spent ÷ available in basis points; null when nothing is available. */
  readonly usedBp: bigint | null;
  /** Last month's assignment and signed spending, for the phone sheet's quick fills. */
  readonly previousAssigned?: Money | undefined;
  readonly previousSpent?: Money | undefined;
}

export interface BudgetMonthModel {
  readonly month: Month;
  readonly currency: string;
  readonly rows: readonly BudgetRow[];
  /** The authoritative ledger facts the rows were composed from (audit drill). */
  readonly transactions: readonly Transaction[];
  /** Goals' signed "Available to budget" for this month (the same `availabilityPulse`). */
  readonly readyToAssign: Money;
  /** Last month's assignments for categories with none this month (what "Copy" would add). */
  readonly copyable: readonly BudgetAssignment[];
}

/** Reads authoritative facts; all envelope equations remain in Budget. */
export async function loadBudgetMonth(store: Store, selectedMonth: string): Promise<BudgetMonthModel> {
  const selected = month(selectedMonth);
  const [accounts, transactions, assignments, categories, goals, contributions] = await Promise.all([
    store.accounts.list(), store.transactions.list(),
    store.budgetAssignments.list(), store.categories.list(),
    store.goals.list(), store.goalContributions.list(),
  ]);
  const ledger = Ledger.from(accounts, transactions);
  const budget = Budget.from(assignments, ledger);
  const { availableToBudget } = availabilityPulse({
    accounts, ledger, budgetRows: budget.monthResults(selected), goals, contributions, month: selected,
  });
  const previous = previousMonth(selected);
  const assignedNow = new Set(assignments.filter((a) => a.month === selected).map((a) => a.categoryId));
  const copyable = assignments
    .filter((a) => a.month === previous && !assignedNow.has(a.categoryId))
    .sort((a, b) => (a.categoryId < b.categoryId ? -1 : a.categoryId > b.categoryId ? 1 : 0));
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
      usedBp: usedShare(result.spent, result.available),
      previousAssigned: history.find((assignment) => assignment.month === previous)?.assigned,
      previousSpent: budget.categoryForMonth(categoryId, previous).spent,
    };
  });
  return { month: selected, currency: ledger.currency, rows, transactions, readyToAssign: availableToBudget, copyable };
}
