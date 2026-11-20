/**
 * The projection engine (roadmap Stage 15) — a deterministic month-by-month
 * simulation of cash, investments and debt under one scenario.
 *
 * ## What it is (and is not)
 *
 * A projection is **arithmetic on assumptions**, never a forecast of what will
 * happen and never advice. It never reads or writes the ledger: the caller
 * supplies the starting position (from the authoritative read models) and the
 * scenario supplies every rate. The same inputs always produce the same
 * output, to the cent.
 *
 * ## Exactness
 *
 * All values are BigInt minor units. Each rate is applied as a nominal
 * monthly share (`balance × bp / 120 000`) or an annual step
 * (`value × (10 000 + bp) / 10 000`) with one documented rounding — half away
 * from zero — at each application. No floating point is used.
 *
 * ## One month, in order
 *
 *  1. Growth: invested balances earn `expectedReturn / 12`; positive cash earns
 *     `cashReturn / 12`; a CPF Ordinary Account (when the scenario has one)
 *     earns its own `cpf.interestBp / 12`.
 *  2. Flows: working income (raised by `incomeGrowth` every 12 months, zero from
 *     the retirement month) plus retirement income (indexed to inflation every
 *     12 months) minus spending (indexed to inflation every 12 months) plus any
 *     planned events that fall in the month. The result is the surplus.
 *     The CPF contribution (raised by `incomeGrowth` every 12 months, zero from
 *     the retirement month) goes straight into the CPF pot: it is NOT income and
 *     NOT part of the surplus. Each money-out event marked "pay from CPF first"
 *     takes `min(cpf, amount)` from the pot; only the remainder is an outflow in
 *     the surplus (the full amount still shows in `events`, the CPF share in
 *     `fromCpf`).
 *  3. A positive surplus pays debt first (optional), then reserves the monthly
 *     amount each dated savings goal still needs (optional, kept as cash), and
 *     the invested share of the remainder moves to investments; the rest stays
 *     cash.
 *  4. A deficit is drawn from cash, then investments, then becomes new debt.
 *
 * Milestones (financial independence, debt-free, each goal funded, cash or
 * investments running out, CPF too small for a CPF-first event) are recorded
 * the first month they occur.
 *
 * ## CPF and net worth
 *
 * CPF is the person's money, so it is part of `netWorth` (and its own `cpf`
 * line). It is NOT spendable: the financial-independence test looks at
 * investments only, never at CPF, and a deficit never draws on it. With no CPF
 * in the scenario every CPF figure is zero and the run is unchanged.
 */

import { shiftMonth, type Month } from '../budget/month';
import { Money } from '../money/money';
import { divideRoundHalfAway } from '../money/ratio';
import type { PlanEvent, PlanScenario } from './scenario';

/** A savings goal the projection may fund. */
export interface ProjectionGoal {
  readonly id: string;
  readonly name: string;
  /** Amount still to save (≥ 0). */
  readonly remaining: Money;
  /** Month the goal should be fully funded by; goals without one are not funded. */
  readonly targetMonth?: Month;
}

/** Where the projection starts — supplied from authoritative read models. */
export interface ProjectionStart {
  /** The last actual month; the first projected month is the month after it. */
  readonly asOfMonth: Month;
  /** Liquid money: checking, savings and cash accounts (signed). */
  readonly cash: Money;
  /** Investment accounts at market value where fully priced, else ledger balance. */
  readonly investments: Money;
  /** Credit cards and liabilities (signed; normally ≤ 0). */
  readonly debt: Money;
  /** Baseline monthly working income (≥ 0). */
  readonly monthlyIncome: Money;
  /** Baseline monthly spending magnitude (≥ 0). */
  readonly monthlySpending: Money;
  readonly goals: readonly ProjectionGoal[];
}

export interface ProjectionMonth {
  readonly month: Month;
  /** 1-based index of the projected month. */
  readonly index: number;
  readonly income: Money;
  readonly spending: Money;
  readonly events: Money;
  /** income − spending + events (signed). */
  readonly surplus: Money;
  readonly toDebt: Money;
  readonly toGoals: Money;
  readonly invested: Money;
  /** Positive: drawn from investments to cover a deficit. */
  readonly withdrawn: Money;
  readonly growth: Money;
  /** The part of CPF-first events paid from the CPF pot this month (≥ 0). */
  readonly fromCpf: Money;
  /** CPF Ordinary Account balance (zero without CPF). */
  readonly cpf: Money;
  readonly cash: Money;
  readonly investments: Money;
  readonly debt: Money;
  readonly netWorth: Money;
  /** Net worth in today's money (deflated by the scenario's inflation). */
  readonly realNetWorth: Money;
}

export type MilestoneKind =
  | 'financial-independence'
  | 'debt-free'
  | 'goal-funded'
  | 'cash-depleted'
  | 'investments-depleted'
  | 'cpf-short'
  | 'net-worth-positive';

export interface Milestone {
  readonly kind: MilestoneKind;
  readonly month: Month;
  readonly label: string;
  /** The goal, when `kind` is `goal-funded`. */
  readonly goalId?: string;
}

export interface ProjectionSnapshot {
  readonly month: Month;
  /** Years since the start (0 for the starting position). */
  readonly year: number;
  readonly cash: Money;
  readonly investments: Money;
  readonly debt: Money;
  /** CPF Ordinary Account balance (zero without CPF); included in `netWorth`. */
  readonly cpf: Money;
  readonly netWorth: Money;
  readonly realNetWorth: Money;
}

export interface ProjectionRun {
  readonly expectedReturnBp: number;
  readonly months: readonly ProjectionMonth[];
  /** The starting position plus one snapshot at the end of every projected year. */
  readonly yearly: readonly ProjectionSnapshot[];
  readonly milestones: readonly Milestone[];
  readonly final: ProjectionSnapshot;
}

export interface ProjectionResult {
  readonly scenarioId: string;
  readonly currency: string;
  readonly start: ProjectionSnapshot;
  /** Annual spending × 10 000 / withdrawal rate, at today's spending. */
  readonly fiTarget: Money;
  readonly base: ProjectionRun;
  /** The same scenario with the return lowered / raised by the band. */
  readonly low: ProjectionRun;
  readonly high: ProjectionRun;
}

const PRICE_SCALE = 1_000_000_000_000n;

const monthlyShare = (amount: bigint, bp: bigint): bigint => divideRoundHalfAway(amount * bp, 120_000n);
const annualStep = (amount: bigint, bp: bigint): bigint => divideRoundHalfAway(amount * (10_000n + bp), 10_000n);
const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);

/** The events that fall in `month`. */
function activeEvents(events: readonly PlanEvent[], month: Month): PlanEvent[] {
  return events.filter((event) => {
    if (month < event.month) return false;
    if (event.endMonth !== undefined && month > event.endMonth) return false;
    if (event.recurrence === 'once' && month !== event.month) return false;
    if (event.recurrence === 'yearly' && month.slice(5, 7) !== event.month.slice(5, 7)) return false;
    return true;
  });
}

/** Signed sum of the events that fall in `month`. */
export function eventsInMonth(events: readonly PlanEvent[], month: Month): bigint {
  return activeEvents(events, month).reduce((total, event) => total + event.amount.minorUnits, 0n);
}

/** Whole months from `from` to `to` (positive when `to` is later). */
export function monthsBetween(from: Month, to: Month): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + (Number(to.slice(5, 7)) - Number(from.slice(5, 7)));
}

function runOnce(scenario: PlanScenario, start: ProjectionStart, expectedReturnBp: number): ProjectionRun {
  const currency = scenario.currency;
  const money = (v: bigint): Money => Money.fromMinorUnits(v, currency);
  const totalMonths = scenario.horizonYears * 12;
  const ret = BigInt(expectedReturnBp);
  const cashRet = BigInt(scenario.cashReturnBp);
  const infl = BigInt(scenario.inflationBp);
  const incomeGrowth = BigInt(scenario.incomeGrowthBp);

  let cash = start.cash.minorUnits;
  let investments = start.investments.minorUnits;
  let debt = start.debt.minorUnits;
  let workIncome = start.monthlyIncome.minorUnits;
  let retirementIncome = scenario.retirementIncome.minorUnits;
  let spending = start.monthlySpending.minorUnits;
  const cpfInterest = BigInt(scenario.cpf?.interestBp ?? 0);
  let cpf = scenario.cpf?.startBalance.minorUnits ?? 0n;
  let cpfContribution = scenario.cpf?.monthlyContribution.minorUnits ?? 0n;
  let priceIndex = PRICE_SCALE;
  const goals = [...start.goals]
    .filter((goal) => goal.targetMonth !== undefined && goal.remaining.isPositive())
    .sort((a, b) => (a.targetMonth! === b.targetMonth! ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.targetMonth! < b.targetMonth! ? -1 : 1))
    .map((goal) => ({ goal, remaining: goal.remaining.minorUnits }));

  const months: ProjectionMonth[] = [];
  const milestones: Milestone[] = [];
  const reached = new Set<string>();
  const mark = (kind: MilestoneKind, month: Month, label: string, goalId?: string): void => {
    const key = goalId === undefined ? kind : `${kind}:${goalId}`;
    if (reached.has(key)) return;
    reached.add(key);
    milestones.push({ kind, month, label, ...(goalId !== undefined ? { goalId } : {}) });
  };
  const startedInDebt = debt < 0n;
  const startedNegative = cash + investments + debt + cpf < 0n;
  const snapshot = (month: Month, year: number): ProjectionSnapshot => {
    const netWorth = cash + investments + debt + cpf;
    return {
      month,
      year,
      cash: money(cash),
      investments: money(investments),
      debt: money(debt),
      cpf: money(cpf),
      netWorth: money(netWorth),
      realNetWorth: money(divideRoundHalfAway(netWorth * PRICE_SCALE, priceIndex)),
    };
  };
  const yearly: ProjectionSnapshot[] = [snapshot(start.asOfMonth, 0)];

  for (let index = 1; index <= totalMonths; index += 1) {
    const month = shiftMonth(start.asOfMonth, index);
    // Annual steps happen at the start of every 13th, 25th, … month.
    if (index > 1 && (index - 1) % 12 === 0) {
      workIncome = annualStep(workIncome, incomeGrowth);
      retirementIncome = annualStep(retirementIncome, infl);
      spending = annualStep(spending, infl);
      cpfContribution = annualStep(cpfContribution, incomeGrowth);
    }
    priceIndex = divideRoundHalfAway(priceIndex * (120_000n + infl), 120_000n);

    // 1. Growth.
    const investGrowth = monthlyShare(investments, ret);
    const cashGrowth = cash > 0n ? monthlyShare(cash, cashRet) : 0n;
    const cpfGrowth = monthlyShare(cpf, cpfInterest);
    investments += investGrowth;
    cash += cashGrowth;
    cpf += cpfGrowth;

    // 2. Flows.
    const retired = scenario.retirementMonth !== undefined && month >= scenario.retirementMonth;
    const income = (retired ? 0n : workIncome) + (retired ? retirementIncome : 0n);
    const active = activeEvents(scenario.events, month);
    const events = active.reduce((total, event) => total + event.amount.minorUnits, 0n);
    // CPF: the contribution is separate money; CPF-first events draw on it.
    if (!retired) cpf += cpfContribution;
    let fromCpf = 0n;
    for (const event of active) {
      if (!event.payFromCpfFirst) continue;
      const owed = -event.amount.minorUnits;
      const taken = min(cpf, owed);
      cpf -= taken;
      fromCpf += taken;
      if (taken < owed && scenario.cpf !== undefined) {
        mark('cpf-short', month, 'CPF OA runs short; the rest of a planned payment comes from cash');
      }
    }
    let surplus = income - spending + events + fromCpf;
    const surplusRecorded = surplus;

    let toDebt = 0n;
    let toGoals = 0n;
    let invested = 0n;
    let withdrawn = 0n;
    if (surplus >= 0n) {
      // 3a. Debt first.
      if (scenario.payDebtFirst && debt < 0n) {
        toDebt = min(surplus, -debt);
        debt += toDebt;
        surplus -= toDebt;
      }
      // 3b. Dated goals take what they still need this month (kept as cash).
      if (scenario.fundGoals) {
        for (const entry of goals) {
          if (entry.remaining <= 0n || surplus <= 0n) continue;
          const monthsLeft = BigInt(Math.max(1, monthsBetween(month, entry.goal.targetMonth!) + 1));
          const need = (entry.remaining + monthsLeft - 1n) / monthsLeft; // ceiling
          const contribution = min(surplus, min(need, entry.remaining));
          entry.remaining -= contribution;
          surplus -= contribution;
          toGoals += contribution;
          if (entry.remaining === 0n) mark('goal-funded', month, `${entry.goal.name} fully funded`, entry.goal.id);
        }
      }
      // 3c. Invest the chosen share of what is left; the rest stays cash.
      invested = divideRoundHalfAway(surplus * BigInt(scenario.investSurplusBp), 10_000n);
      investments += invested;
      cash += surplus - invested + toGoals;
    } else {
      // 4. Deficit: cash, then investments, then new debt.
      let deficit = -surplus;
      const fromCash = cash > 0n ? min(cash, deficit) : 0n;
      cash -= fromCash;
      deficit -= fromCash;
      if (deficit > 0n) {
        withdrawn = investments > 0n ? min(investments, deficit) : 0n;
        investments -= withdrawn;
        deficit -= withdrawn;
        if (fromCash > 0n || cash <= 0n) mark('cash-depleted', month, 'Cash runs out; the deficit draws on investments');
      }
      if (deficit > 0n) {
        debt -= deficit;
        mark('investments-depleted', month, 'Cash and investments are exhausted; the shortfall becomes debt');
      }
    }

    if (startedInDebt && debt >= 0n) mark('debt-free', month, 'Debt paid off');
    if (startedNegative && cash + investments + debt + cpf >= 0n) mark('net-worth-positive', month, 'Net worth turns positive');
    const annualSpending = spending * 12n;
    if (annualSpending > 0n && investments * BigInt(scenario.withdrawalRateBp) >= annualSpending * 10_000n) {
      mark('financial-independence', month, `Investments could fund spending at a ${Number(scenario.withdrawalRateBp) / 100}% withdrawal rate`);
    }

    // Financial independence counts investments only: CPF is not spendable.
    const netWorth = cash + investments + debt + cpf;
    months.push({
      month,
      index,
      income: money(income),
      spending: money(spending),
      events: money(events),
      surplus: money(surplusRecorded),
      toDebt: money(toDebt),
      toGoals: money(toGoals),
      invested: money(invested),
      withdrawn: money(withdrawn),
      growth: money(investGrowth + cashGrowth + cpfGrowth),
      fromCpf: money(fromCpf),
      cpf: money(cpf),
      cash: money(cash),
      investments: money(investments),
      debt: money(debt),
      netWorth: money(netWorth),
      realNetWorth: money(divideRoundHalfAway(netWorth * PRICE_SCALE, priceIndex)),
    });
    if (index % 12 === 0) yearly.push(snapshot(month, index / 12));
  }

  return { expectedReturnBp, months, yearly, milestones, final: yearly[yearly.length - 1]! };
}

/** Project a scenario from a starting position: the base run plus the low/high sensitivity runs. */
export function project(scenario: PlanScenario, start: ProjectionStart): ProjectionResult {
  for (const value of [start.cash, start.investments, start.debt, start.monthlyIncome, start.monthlySpending]) {
    if (value.currency !== scenario.currency) {
      throw new Error(`projection inputs must be in the plan currency ${scenario.currency} (got ${value.currency})`);
    }
  }
  if (start.monthlyIncome.isNegative() || start.monthlySpending.isNegative()) {
    throw new Error('baseline income and spending must not be negative');
  }
  const band = scenario.returnBandBp;
  const base = runOnce(scenario, start, scenario.expectedReturnBp);
  const low = runOnce(scenario, start, Math.max(-5000, scenario.expectedReturnBp - band));
  const high = runOnce(scenario, start, Math.min(5000, scenario.expectedReturnBp + band));
  const annualSpending = start.monthlySpending.minorUnits * 12n;
  return {
    scenarioId: scenario.id,
    currency: scenario.currency,
    start: base.yearly[0]!,
    fiTarget: Money.fromMinorUnits(divideRoundHalfAway(annualSpending * 10_000n, BigInt(scenario.withdrawalRateBp)), scenario.currency),
    base,
    low,
    high,
  };
}
