/**
 * Plan commands (roadmap Stage 15).
 *
 * Turn the assumptions form (plain text) into a validated `PlanScenario` with
 * strict parsers — percentages to integer basis points, amounts to exact
 * `Money` — and persist it through the Store. Problems surface as
 * {@link PlanInputError} naming the field. No arithmetic on money happens here.
 */

import { Money } from '../../domain/money/money';
import {
  createPlanScenario,
  defaultScenarioInput,
  InvalidScenarioError,
  type CreatePlanEventInput,
  type EventRecurrence,
  type PlanScenario,
  type SpendingBasis,
} from '../../domain/planning';
import type { Store } from '../../store';

export type PlanField =
  | 'name' | 'horizonYears' | 'expectedReturn' | 'returnBand' | 'cashReturn' | 'inflation' | 'incomeGrowth'
  | 'monthlyIncome' | 'monthlySpending' | 'investShare' | 'retirementMonth' | 'retirementIncome' | 'withdrawalRate'
  | 'eventLabel' | 'eventMonth' | 'eventAmount' | 'eventEndMonth';

export class PlanInputError extends Error {
  readonly field: PlanField | undefined;
  constructor(field: PlanField | undefined, message: string) {
    super(message);
    this.name = 'PlanInputError';
    this.field = field;
  }
}

/** The assumptions form, as text. */
export interface PlanForm {
  readonly name: string;
  readonly horizonYears: string;
  readonly expectedReturn: string;
  readonly returnBand: string;
  readonly cashReturn: string;
  readonly inflation: string;
  readonly incomeGrowth: string;
  /** 'trailing' or 'manual'. */
  readonly incomeBasis: 'trailing' | 'manual';
  readonly monthlyIncome: string;
  readonly spendingBasis: SpendingBasis;
  readonly monthlySpending: string;
  readonly investShare: string;
  readonly fundGoals: boolean;
  readonly payDebtFirst: boolean;
  readonly retirementMonth: string;
  readonly retirementIncome: string;
  readonly withdrawalRate: string;
}

const PERCENT_RE = /^-?\d{1,3}(\.\d{1,2})?$/;

/** "6.5" → 650 bp. Up to two decimals; never rounded. */
export function parsePercent(text: string, field: PlanField, label: string): number {
  const value = text.trim().replace(/%$/, '').trim();
  if (!PERCENT_RE.test(value)) throw new PlanInputError(field, `${label}: enter a percentage like 6 or 6.5 (up to 2 decimals).`);
  const negative = value.startsWith('-');
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  const bp = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return negative ? -bp : bp;
}

/** 650 → "6.5", 700 → "7", -125 → "-1.25". Exact. */
export function formatPercentInput(bp: number): string {
  const negative = bp < 0;
  const abs = Math.abs(bp);
  const whole = Math.trunc(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction === '' ? '' : `.${fraction}`}`;
}

function parseAmount(text: string, currency: string, field: PlanField, label: string): Money {
  const value = text.trim().replace(/,/g, '');
  try {
    return Money.fromDecimalString(value, currency);
  } catch {
    throw new PlanInputError(field, `${label}: enter an amount like 2500 or 2500.50.`);
  }
}

function parseYears(text: string): number {
  const value = text.trim();
  if (!/^\d{1,2}$/.test(value)) throw new PlanInputError('horizonYears', 'Horizon: enter whole years from 1 to 60.');
  return Number(value);
}

/** The form for an existing scenario. */
export function formFromScenario(scenario: PlanScenario): PlanForm {
  return {
    name: scenario.name,
    horizonYears: String(scenario.horizonYears),
    expectedReturn: formatPercentInput(scenario.expectedReturnBp),
    returnBand: formatPercentInput(scenario.returnBandBp),
    cashReturn: formatPercentInput(scenario.cashReturnBp),
    inflation: formatPercentInput(scenario.inflationBp),
    incomeGrowth: formatPercentInput(scenario.incomeGrowthBp),
    incomeBasis: scenario.monthlyIncome !== undefined ? 'manual' : 'trailing',
    monthlyIncome: scenario.monthlyIncome?.toDecimalString() ?? '',
    spendingBasis: scenario.spendingBasis,
    monthlySpending: scenario.monthlySpending?.toDecimalString() ?? '',
    investShare: formatPercentInput(scenario.investSurplusBp),
    fundGoals: scenario.fundGoals,
    payDebtFirst: scenario.payDebtFirst,
    retirementMonth: scenario.retirementMonth ?? '',
    retirementIncome: scenario.retirementIncome.isZero() ? '' : scenario.retirementIncome.toDecimalString(),
    withdrawalRate: formatPercentInput(scenario.withdrawalRateBp),
  };
}

/** Validate the form into a scenario that keeps `base`'s id, currency and events. */
export function scenarioFromForm(form: PlanForm, base: Pick<PlanScenario, 'id' | 'currency' | 'events'>): PlanScenario {
  const currency = base.currency;
  const input = {
    id: base.id,
    name: form.name,
    currency,
    horizonYears: parseYears(form.horizonYears),
    expectedReturnBp: parsePercent(form.expectedReturn, 'expectedReturn', 'Expected return'),
    returnBandBp: parsePercent(form.returnBand, 'returnBand', 'Return range'),
    cashReturnBp: parsePercent(form.cashReturn, 'cashReturn', 'Cash interest'),
    inflationBp: parsePercent(form.inflation, 'inflation', 'Inflation'),
    incomeGrowthBp: parsePercent(form.incomeGrowth, 'incomeGrowth', 'Income growth'),
    monthlyIncome: form.incomeBasis === 'manual' ? parseAmount(form.monthlyIncome, currency, 'monthlyIncome', 'Monthly income') : undefined,
    spendingBasis: form.spendingBasis,
    monthlySpending: form.spendingBasis === 'manual' ? parseAmount(form.monthlySpending, currency, 'monthlySpending', 'Monthly spending') : undefined,
    investSurplusBp: parsePercent(form.investShare, 'investShare', 'Invested share'),
    fundGoals: form.fundGoals,
    payDebtFirst: form.payDebtFirst,
    retirementMonth: form.retirementMonth.trim() === '' ? undefined : form.retirementMonth.trim(),
    retirementIncome: form.retirementIncome.trim() === '' ? Money.zero(currency) : parseAmount(form.retirementIncome, currency, 'retirementIncome', 'Retirement income'),
    withdrawalRateBp: parsePercent(form.withdrawalRate, 'withdrawalRate', 'Withdrawal rate'),
    events: base.events.map((event) => ({ ...event, month: String(event.month), ...(event.endMonth !== undefined ? { endMonth: String(event.endMonth) } : {}) })),
  };
  try {
    return createPlanScenario(input);
  } catch (err) {
    if (err instanceof InvalidScenarioError) throw new PlanInputError(fieldFor(err.message), sentence(err.message));
    throw err;
  }
}

function sentence(message: string): string {
  return message.charAt(0).toUpperCase() + message.slice(1) + (message.endsWith('.') ? '' : '.');
}

function fieldFor(message: string): PlanField | undefined {
  if (/name/.test(message)) return 'name';
  if (/horizon/.test(message)) return 'horizonYears';
  if (/expected return/.test(message)) return 'expectedReturn';
  if (/return band/.test(message)) return 'returnBand';
  if (/cash return/.test(message)) return 'cashReturn';
  if (/inflation/.test(message)) return 'inflation';
  if (/income growth/.test(message)) return 'incomeGrowth';
  if (/monthly income/.test(message)) return 'monthlyIncome';
  if (/monthly spending/.test(message)) return 'monthlySpending';
  if (/invested share/.test(message)) return 'investShare';
  if (/retirement month/.test(message)) return 'retirementMonth';
  if (/retirement income/.test(message)) return 'retirementIncome';
  if (/withdrawal/.test(message)) return 'withdrawalRate';
  return undefined;
}

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export async function saveScenario(store: Store, scenario: PlanScenario): Promise<PlanScenario> {
  await store.planScenarios.save(scenario);
  return scenario;
}

/** Persist a new scenario with the default assumptions (or a copy of `from`). */
export async function createScenario(store: Store, currency: string, name: string, from?: PlanScenario): Promise<PlanScenario> {
  const id = newId('plan');
  const scenario = from === undefined
    ? createPlanScenario(defaultScenarioInput(id, currency, name))
    : createPlanScenario({
        ...from,
        id,
        name,
        ...(from.retirementMonth !== undefined ? { retirementMonth: String(from.retirementMonth) } : {}),
        // Event ids are globally unique: a copy gets fresh ones.
        events: from.events.map((event) => ({
          ...event,
          id: newId('event'),
          month: String(event.month),
          ...(event.endMonth !== undefined ? { endMonth: String(event.endMonth) } : {}),
        })),
      });
  await store.planScenarios.save(scenario);
  return scenario;
}

export async function deleteScenario(store: Store, id: string): Promise<void> {
  await store.planScenarios.delete(id);
}

export interface EventForm {
  readonly label: string;
  readonly month: string;
  readonly direction: 'in' | 'out';
  readonly amount: string;
  readonly recurrence: EventRecurrence;
  readonly endMonth: string;
}

/** A scenario with one more planned event (validated), ready to save. */
export function withEvent(scenario: PlanScenario, form: EventForm): PlanScenario {
  if (form.label.trim() === '') throw new PlanInputError('eventLabel', 'Give the event a name.');
  if (!/^\d{4}-\d{2}$/.test(form.month.trim())) throw new PlanInputError('eventMonth', 'Choose the month the event happens.');
  const magnitude = parseAmount(form.amount, scenario.currency, 'eventAmount', 'Amount');
  if (magnitude.isNegative() || magnitude.isZero()) throw new PlanInputError('eventAmount', 'Enter a positive amount and choose money in or out.');
  const event: CreatePlanEventInput = {
    id: newId('event'),
    label: form.label,
    month: form.month.trim(),
    amount: form.direction === 'out' ? magnitude.negated() : magnitude,
    recurrence: form.recurrence,
    ...(form.recurrence !== 'once' && form.endMonth.trim() !== '' ? { endMonth: form.endMonth.trim() } : {}),
  };
  try {
    return createPlanScenario({
      ...scenario,
      ...(scenario.retirementMonth !== undefined ? { retirementMonth: String(scenario.retirementMonth) } : {}),
      events: [
        ...scenario.events.map((e) => ({ ...e, month: String(e.month), ...(e.endMonth !== undefined ? { endMonth: String(e.endMonth) } : {}) })),
        event,
      ],
    });
  } catch (err) {
    if (err instanceof InvalidScenarioError) {
      throw new PlanInputError(/end month|ends before/.test(err.message) ? 'eventEndMonth' : 'eventMonth', sentence(err.message));
    }
    throw err;
  }
}

export function withoutEvent(scenario: PlanScenario, eventId: string): PlanScenario {
  return { ...scenario, events: scenario.events.filter((e) => e.id !== eventId) };
}
