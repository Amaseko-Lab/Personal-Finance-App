/**
 * The data slice an external model may see (roadmap Stage 18).
 *
 * Minimal by design (AI_ARCHITECTURE "never-less scopes"): monthly
 * aggregates only. No account names, institution names, transaction memos,
 * payees or dates of individual transactions ever leave the device. The names
 * the person typed for categories, goals and the plan do (`spendingByCategory`,
 * `budget`, `goals`, `plan`), and the consent text says so: keep the two in
 * step. The UI shows this exact object before anything is sent, and the
 * provider sends exactly its JSON.
 */

import type { Money } from '../../domain/money/money';
import { basisPointsText } from '../../viz/format';
import type { OverviewModel } from '../overview/query';

const m = (value: Money): string => value.toDecimalString();

export interface DataSlice {
  readonly currency: string;
  readonly month: string;
  /**
   * F-M2c: two explicitly scoped figures. `endOfMonth` is book net worth
   * through the selected month's last day; `today` is over every cleared date,
   * with investments at their latest prices.
   */
  readonly netWorth: {
    readonly endOfMonth: { readonly date: string; readonly bookValue: string };
    readonly today: { readonly bookValue: string; readonly atMarketValue: string | null };
  };
  /** Cleared balances today (every cleared date), not at the selected month-end. */
  readonly balancesByAccountTypeToday: Readonly<Record<string, string>>;
  readonly thisMonth: {
    readonly income: string;
    readonly spending: string;
    readonly kept: string;
    readonly savingsRate: string | null;
  };
  readonly recentMonths: readonly { readonly month: string; readonly income: string; readonly spending: string }[];
  readonly spendingByCategory: readonly { readonly category: string; readonly byMonth: readonly string[] }[];
  readonly budget: readonly { readonly category: string; readonly available: string; readonly spent: string; readonly remaining: string }[];
  readonly availableToBudget: string;
  readonly goals: readonly { readonly name: string; readonly saved: string; readonly target: string; readonly targetMonth: string | null; readonly neededPerMonth: string | null }[];
  readonly investments: { readonly value: string; readonly netContributions: string; readonly gain: string } | null;
  readonly plan: { readonly name: string; readonly horizonYears: number; readonly projectedNetWorth: string; readonly inTodaysMoney: string; readonly financialIndependence: string | null } | null;
}

export function buildDataSlice(model: OverviewModel): DataSlice {
  const byType = new Map<string, Money>();
  for (const row of model.accounts) {
    const type = row.account.type;
    const prev = byType.get(type);
    byType.set(type, prev === undefined ? row.clearedBalance : prev.plus(row.clearedBalance));
  }
  return {
    currency: model.currency,
    month: model.month,
    netWorth: {
      endOfMonth: { date: String(model.asOfDate), bookValue: m(model.monthEndNetWorth) },
      today: {
        bookValue: m(model.netWorth),
        atMarketValue: model.investments !== null && model.market.marketAccountCount > 0 ? m(model.market.marketNetWorth) : null,
      },
    },
    balancesByAccountTypeToday: Object.fromEntries([...byType.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([type, value]) => [type, m(value)])),
    thisMonth: {
      income: m(model.monthFlow.income),
      spending: m(model.monthFlow.spending),
      kept: m(model.monthFlow.ordinaryNet),
      savingsRate: model.savingsRateBp === null ? null : basisPointsText(model.savingsRateBp),
    },
    recentMonths: model.recentFlow.periods.map((p) => ({ month: p.month, income: m(p.income), spending: m(p.spending) })),
    spendingByCategory: model.categoryHistory.rows.map((row) => ({ category: row.label, byMonth: row.values.map(m) })),
    budget: model.budgetRows.map((row) => ({ category: row.name, available: m(row.available), spent: m(row.spent), remaining: m(row.remaining) })),
    availableToBudget: m(model.goalPulse.availableToBudget),
    goals: model.goalRows.map((g) => ({
      name: g.name,
      saved: m(g.saved),
      target: m(g.target),
      targetMonth: g.targetMonth ?? null,
      neededPerMonth: g.requiredMonthly === undefined ? null : m(g.requiredMonthly),
    })),
    investments: model.investments === null ? null : {
      value: m(model.investments.marketValue),
      netContributions: m(model.investments.netContributions),
      gain: m(model.investments.gain),
    },
    plan: model.plan === null ? null : {
      name: model.plan.name,
      horizonYears: model.plan.horizonYears,
      projectedNetWorth: m(model.plan.finalNetWorth),
      inTodaysMoney: m(model.plan.finalRealNetWorth),
      financialIndependence: model.plan.fiMonth,
    },
  };
}

/** The exact text sent as data (pretty-printed so the preview is readable). */
export function dataSliceJson(slice: DataSlice): string {
  return JSON.stringify(slice, null, 2);
}
