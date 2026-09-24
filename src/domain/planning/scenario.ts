/**
 * Planning scenarios (roadmap Stage 15) — the user's long-term assumptions.
 *
 * A scenario is an **assumption set**, never a financial fact: nothing in it
 * changes the ledger, a budget or a goal. Rates are integer basis points
 * (1 bp = 0.01 %), amounts are exact `Money`, months are timezone-free
 * `YYYY-MM`. Every field is validated here so a stored or restored scenario can
 * never feed the projection an out-of-range or ambiguous value.
 */

import { month as parseMonth, type Month } from '../budget/month';
import { assertValidCurrency, type CurrencyCode } from '../money/currency';
import { Money } from '../money/money';

export class InvalidScenarioError extends Error {
  readonly code = 'invalid_scenario';
  constructor(message: string) {
    super(message);
    this.name = 'InvalidScenarioError';
  }
}

/** Where the baseline monthly spending comes from. */
export type SpendingBasis = 'trailing' | 'budget' | 'manual';
export const SPENDING_BASES: readonly SpendingBasis[] = ['trailing', 'budget', 'manual'];

/** How often a planned event repeats. */
export type EventRecurrence = 'once' | 'monthly' | 'yearly';
export const EVENT_RECURRENCES: readonly EventRecurrence[] = ['once', 'monthly', 'yearly'];

/** A one-off or repeating future cash event (a car purchase, a bonus, school fees). */
export interface PlanEvent {
  readonly id: string;
  readonly label: string;
  /** First (or only) month the event happens. */
  readonly month: Month;
  /** Signed nominal amount: positive is money in, negative is money out. Never zero. */
  readonly amount: Money;
  readonly recurrence: EventRecurrence;
  /** Last month a repeating event happens (inclusive); absent means until the horizon. */
  readonly endMonth?: Month;
}

export interface PlanScenario {
  readonly id: string;
  readonly name: string;
  readonly currency: CurrencyCode;
  /** Years to project, 1–60. */
  readonly horizonYears: number;
  /** Nominal annual return on investments, −50 %…+50 %. */
  readonly expectedReturnBp: number;
  /** ± spread for the low/high sensitivity runs, 0…20 %. */
  readonly returnBandBp: number;
  /** Nominal annual interest on positive cash, −50 %…+50 %. */
  readonly cashReturnBp: number;
  /** Annual inflation, −20 %…+50 %; used for spending growth and today's-money values. */
  readonly inflationBp: number;
  /** Annual raise applied to working income on each anniversary, −50 %…+50 %. */
  readonly incomeGrowthBp: number;
  /** Baseline monthly income; absent means the trailing average of the ledger. */
  readonly monthlyIncome?: Money;
  readonly spendingBasis: SpendingBasis;
  /** Baseline monthly spending when `spendingBasis` is `manual`. */
  readonly monthlySpending?: Money;
  /** Share of each month's positive surplus that is invested (the rest stays cash), 0…100 %. */
  readonly investSurplusBp: number;
  /** Reserve surplus for savings goals with a target month before investing it. */
  readonly fundGoals: boolean;
  /** Put surplus toward debt (credit cards, loans) before anything else. */
  readonly payDebtFirst: boolean;
  /** Month working income stops (retirement); absent means it never stops. */
  readonly retirementMonth?: Month;
  /** Monthly income after retirement (e.g. a pension), in today's money, ≥ 0. */
  readonly retirementIncome: Money;
  /** Safe withdrawal rate for the financial-independence target, 1 %…10 %. */
  readonly withdrawalRateBp: number;
  readonly events: readonly PlanEvent[];
}

export interface CreatePlanScenarioInput {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly horizonYears: number;
  readonly expectedReturnBp: number;
  readonly returnBandBp?: number;
  readonly cashReturnBp: number;
  readonly inflationBp: number;
  readonly incomeGrowthBp: number;
  readonly monthlyIncome?: Money | undefined;
  readonly spendingBasis: SpendingBasis;
  readonly monthlySpending?: Money | undefined;
  readonly investSurplusBp: number;
  readonly fundGoals: boolean;
  readonly payDebtFirst: boolean;
  readonly retirementMonth?: string | undefined;
  readonly retirementIncome?: Money | undefined;
  readonly withdrawalRateBp: number;
  readonly events?: readonly CreatePlanEventInput[];
}

export interface CreatePlanEventInput {
  readonly id: string;
  readonly label: string;
  readonly month: string;
  readonly amount: Money;
  readonly recurrence?: EventRecurrence;
  readonly endMonth?: string | undefined;
}

function intInRange(value: number, min: number, max: number, what: string): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new InvalidScenarioError(`${what} must be a whole number from ${min} to ${max} (got ${String(value)})`);
  }
  return value;
}

function monthOf(value: string, what: string): Month {
  try {
    return parseMonth(value);
  } catch {
    throw new InvalidScenarioError(`${what} must be a month in YYYY-MM form (got '${value}')`);
  }
}

function moneyIn(value: Money, currency: string, what: string): Money {
  if (!(value instanceof Money)) throw new InvalidScenarioError(`${what} must be exact Money`);
  if (value.currency !== currency) throw new InvalidScenarioError(`${what} is in ${value.currency}, the plan is in ${currency}`);
  return value;
}

export function createPlanEvent(input: CreatePlanEventInput, currency: string): PlanEvent {
  if (typeof input.id !== 'string' || input.id.length === 0) throw new InvalidScenarioError('a plan event requires an id');
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (label.length === 0) throw new InvalidScenarioError(`plan event '${input.id}' requires a label`);
  const amount = moneyIn(input.amount, currency, `plan event '${label}' amount`);
  if (amount.isZero()) throw new InvalidScenarioError(`plan event '${label}' amount must not be zero`);
  const recurrence = input.recurrence ?? 'once';
  if (!EVENT_RECURRENCES.includes(recurrence)) throw new InvalidScenarioError(`plan event '${label}' has an unknown recurrence`);
  const start = monthOf(input.month, `plan event '${label}' month`);
  let endMonth: Month | undefined;
  if (input.endMonth !== undefined && input.endMonth !== '') {
    if (recurrence === 'once') throw new InvalidScenarioError(`plan event '${label}' happens once and cannot have an end month`);
    endMonth = monthOf(input.endMonth, `plan event '${label}' end month`);
    if (endMonth < start) throw new InvalidScenarioError(`plan event '${label}' ends before it starts`);
  }
  return { id: input.id, label, month: start, amount, recurrence, ...(endMonth !== undefined ? { endMonth } : {}) };
}

/** Validate and construct a {@link PlanScenario}; throws {@link InvalidScenarioError}. */
export function createPlanScenario(input: CreatePlanScenarioInput): PlanScenario {
  if (typeof input.id !== 'string' || input.id.length === 0) throw new InvalidScenarioError('a scenario requires an id');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length === 0) throw new InvalidScenarioError('give the scenario a name');
  let currency: CurrencyCode;
  try {
    currency = assertValidCurrency(input.currency);
  } catch {
    throw new InvalidScenarioError(`invalid currency '${String(input.currency)}'`);
  }
  if (!SPENDING_BASES.includes(input.spendingBasis)) throw new InvalidScenarioError(`unknown spending basis '${String(input.spendingBasis)}'`);
  const monthlyIncome = input.monthlyIncome === undefined ? undefined : moneyIn(input.monthlyIncome, currency, 'monthly income');
  if (monthlyIncome !== undefined && monthlyIncome.isNegative()) throw new InvalidScenarioError('monthly income must not be negative');
  const monthlySpending = input.monthlySpending === undefined ? undefined : moneyIn(input.monthlySpending, currency, 'monthly spending');
  if (monthlySpending !== undefined && monthlySpending.isNegative()) throw new InvalidScenarioError('monthly spending must not be negative');
  if (input.spendingBasis === 'manual' && monthlySpending === undefined) throw new InvalidScenarioError('enter the monthly spending to use');
  if (input.spendingBasis !== 'manual' && monthlySpending !== undefined) throw new InvalidScenarioError('monthly spending is only stored for the manual basis');
  const retirementIncome = moneyIn(input.retirementIncome ?? Money.zero(currency), currency, 'retirement income');
  if (retirementIncome.isNegative()) throw new InvalidScenarioError('retirement income must not be negative');
  if (typeof input.fundGoals !== 'boolean' || typeof input.payDebtFirst !== 'boolean') {
    throw new InvalidScenarioError('goal funding and debt payoff must be yes or no');
  }
  const events = (input.events ?? []).map((event) => createPlanEvent(event, currency));
  const eventIds = new Set<string>();
  for (const event of events) {
    if (eventIds.has(event.id)) throw new InvalidScenarioError(`duplicate plan event id '${event.id}'`);
    eventIds.add(event.id);
  }
  const retirementMonth = input.retirementMonth === undefined || input.retirementMonth === ''
    ? undefined
    : monthOf(input.retirementMonth, 'retirement month');
  return {
    id: input.id,
    name,
    currency,
    horizonYears: intInRange(input.horizonYears, 1, 60, 'horizon (years)'),
    expectedReturnBp: intInRange(input.expectedReturnBp, -5000, 5000, 'expected return (bp)'),
    returnBandBp: intInRange(input.returnBandBp ?? 200, 0, 2000, 'return band (bp)'),
    cashReturnBp: intInRange(input.cashReturnBp, -5000, 5000, 'cash return (bp)'),
    inflationBp: intInRange(input.inflationBp, -2000, 5000, 'inflation (bp)'),
    incomeGrowthBp: intInRange(input.incomeGrowthBp, -5000, 5000, 'income growth (bp)'),
    ...(monthlyIncome !== undefined ? { monthlyIncome } : {}),
    spendingBasis: input.spendingBasis,
    ...(monthlySpending !== undefined ? { monthlySpending } : {}),
    investSurplusBp: intInRange(input.investSurplusBp, 0, 10_000, 'invested share of surplus (bp)'),
    fundGoals: input.fundGoals,
    payDebtFirst: input.payDebtFirst,
    ...(retirementMonth !== undefined ? { retirementMonth } : {}),
    retirementIncome,
    withdrawalRateBp: intInRange(input.withdrawalRateBp, 100, 1000, 'withdrawal rate (bp)'),
    events,
  };
}

/** Sensible starting assumptions for a new scenario (all editable). */
export function defaultScenarioInput(id: string, currency: string, name = 'Base plan'): CreatePlanScenarioInput {
  return {
    id,
    name,
    currency,
    horizonYears: 30,
    expectedReturnBp: 600,
    returnBandBp: 200,
    cashReturnBp: 150,
    inflationBp: 250,
    incomeGrowthBp: 300,
    spendingBasis: 'trailing',
    investSurplusBp: 7000,
    fundGoals: true,
    payDebtFirst: true,
    withdrawalRateBp: 400,
    events: [],
  };
}
