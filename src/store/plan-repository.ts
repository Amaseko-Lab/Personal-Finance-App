/**
 * Planning scenario persistence (roadmap Stage 15, schema v8).
 *
 * A scenario and its events are written together inside one SQLite
 * transaction: `save` replaces the scenario row and ALL of its events, so a
 * scenario is never stored half-edited. Values are revalidated through the
 * domain factory on read, so a corrupted row surfaces as an explicit error.
 */

import { month as parseMonth } from '../domain/budget/month';
import { Money } from '../domain/money/money';
import { createPlanScenario, type PlanScenario } from '../domain/planning/scenario';
import type { SqliteConnection, SqlRow } from '../persistence/connection';
import { InvalidStoredValueError } from '../persistence/errors';
import { assertStorableMinorUnits } from '../persistence/int64';
import { minorUnitsColumn, nullableTextColumn, textColumn } from './row-mapping';

export interface PlanScenarioRepository {
  /** Every scenario with its events, in the user's order. */
  list(): Promise<PlanScenario[]>;
  get(id: string): Promise<PlanScenario | undefined>;
  /** INSERT or REPLACE the scenario and all of its events atomically. */
  save(scenario: PlanScenario): Promise<void>;
  /** DELETE the scenario (its events cascade). No error if absent. */
  delete(id: string): Promise<void>;
}

const SCENARIO_COLS = [
  'id', 'name', 'currency', 'horizon_years', 'expected_return_bp', 'return_band_bp', 'cash_return_bp',
  'inflation_bp', 'income_growth_bp', 'monthly_income_cents', 'spending_basis', 'monthly_spending_cents',
  'invest_surplus_bp', 'fund_goals', 'pay_debt_first', 'retirement_month', 'retirement_income_cents',
  'withdrawal_rate_bp', 'sort_order',
] as const;

function intColumn(row: SqlRow, column: string): number {
  const value = row[column];
  const n = typeof value === 'bigint' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n)) {
    throw new InvalidStoredValueError(`plan column '${column}' is not an integer`);
  }
  return n;
}

function optionalMoney(row: SqlRow, column: string, currency: string): Money | undefined {
  return row[column] === null || row[column] === undefined ? undefined : Money.fromMinorUnits(minorUnitsColumn(row, column), currency);
}

function scenarioFromRows(row: SqlRow, eventRows: readonly SqlRow[]): PlanScenario {
  try {
    const currency = textColumn(row, 'currency');
    const monthlyIncome = optionalMoney(row, 'monthly_income_cents', currency);
    const monthlySpending = optionalMoney(row, 'monthly_spending_cents', currency);
    const retirementMonth = nullableTextColumn(row, 'retirement_month');
    return createPlanScenario({
      id: textColumn(row, 'id'),
      name: textColumn(row, 'name'),
      currency,
      horizonYears: intColumn(row, 'horizon_years'),
      expectedReturnBp: intColumn(row, 'expected_return_bp'),
      returnBandBp: intColumn(row, 'return_band_bp'),
      cashReturnBp: intColumn(row, 'cash_return_bp'),
      inflationBp: intColumn(row, 'inflation_bp'),
      incomeGrowthBp: intColumn(row, 'income_growth_bp'),
      ...(monthlyIncome !== undefined ? { monthlyIncome } : {}),
      spendingBasis: textColumn(row, 'spending_basis') as PlanScenario['spendingBasis'],
      ...(monthlySpending !== undefined ? { monthlySpending } : {}),
      investSurplusBp: intColumn(row, 'invest_surplus_bp'),
      fundGoals: intColumn(row, 'fund_goals') === 1,
      payDebtFirst: intColumn(row, 'pay_debt_first') === 1,
      ...(retirementMonth !== undefined ? { retirementMonth } : {}),
      retirementIncome: Money.fromMinorUnits(minorUnitsColumn(row, 'retirement_income_cents'), currency),
      withdrawalRateBp: intColumn(row, 'withdrawal_rate_bp'),
      events: eventRows.map((event) => {
        const endMonth = nullableTextColumn(event, 'end_month');
        return {
          id: textColumn(event, 'id'),
          label: textColumn(event, 'label'),
          month: textColumn(event, 'month'),
          amount: Money.fromMinorUnits(minorUnitsColumn(event, 'amount_cents'), textColumn(event, 'currency')),
          recurrence: textColumn(event, 'recurrence') as PlanScenario['events'][number]['recurrence'],
          ...(endMonth !== undefined ? { endMonth } : {}),
        };
      }),
    });
  } catch (err) {
    if (err instanceof InvalidStoredValueError) throw err;
    throw new InvalidStoredValueError(`stored plan scenario failed to map: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export class SqlitePlanScenarioRepository implements PlanScenarioRepository {
  constructor(private readonly conn: SqliteConnection) {}

  async list(): Promise<PlanScenario[]> {
    const rows = await this.conn.all(`SELECT ${SCENARIO_COLS.join(', ')} FROM plan_scenarios ORDER BY sort_order, id`);
    const events = await this.conn.all('SELECT * FROM plan_events ORDER BY scenario_id, month, id');
    const byScenario = new Map<string, SqlRow[]>();
    for (const event of events) {
      const key = String(event.scenario_id);
      const list = byScenario.get(key) ?? [];
      list.push(event);
      byScenario.set(key, list);
    }
    return rows.map((row) => scenarioFromRows(row, byScenario.get(String(row.id)) ?? []));
  }

  async get(id: string): Promise<PlanScenario | undefined> {
    const row = await this.conn.get(`SELECT ${SCENARIO_COLS.join(', ')} FROM plan_scenarios WHERE id = ?`, [id]);
    if (row === undefined) return undefined;
    const events = await this.conn.all('SELECT * FROM plan_events WHERE scenario_id = ? ORDER BY month, id', [id]);
    return scenarioFromRows(row, events);
  }

  async save(scenario: PlanScenario): Promise<void> {
    // Revalidate so no caller can persist an unchecked value.
    const valid = createPlanScenario({
      ...scenario,
      events: scenario.events.map((e) => ({ ...e, month: String(e.month), ...(e.endMonth !== undefined ? { endMonth: String(e.endMonth) } : {}) })),
      ...(scenario.retirementMonth !== undefined ? { retirementMonth: String(scenario.retirementMonth) } : {}),
    });
    for (const event of valid.events) {
      parseMonth(event.month);
      assertStorableMinorUnits(event.amount.minorUnits);
    }
    await this.conn.transaction(async () => {
      const existing = await this.conn.get('SELECT sort_order FROM plan_scenarios WHERE id = ?', [valid.id]);
      const order = existing !== undefined
        ? intColumn(existing, 'sort_order')
        : intColumn((await this.conn.get('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM plan_scenarios'))!, 'next');
      await this.conn.run('DELETE FROM plan_events WHERE scenario_id = ?', [valid.id]);
      await this.conn.run('DELETE FROM plan_scenarios WHERE id = ?', [valid.id]);
      await this.conn.run(
        `INSERT INTO plan_scenarios (${SCENARIO_COLS.join(', ')}) VALUES (${SCENARIO_COLS.map(() => '?').join(', ')})`,
        [
          valid.id,
          valid.name,
          valid.currency,
          valid.horizonYears,
          valid.expectedReturnBp,
          valid.returnBandBp,
          valid.cashReturnBp,
          valid.inflationBp,
          valid.incomeGrowthBp,
          valid.monthlyIncome === undefined ? null : assertStorableMinorUnits(valid.monthlyIncome.minorUnits),
          valid.spendingBasis,
          valid.monthlySpending === undefined ? null : assertStorableMinorUnits(valid.monthlySpending.minorUnits),
          valid.investSurplusBp,
          valid.fundGoals ? 1 : 0,
          valid.payDebtFirst ? 1 : 0,
          valid.retirementMonth ?? null,
          assertStorableMinorUnits(valid.retirementIncome.minorUnits),
          valid.withdrawalRateBp,
          order,
        ],
      );
      for (const event of valid.events) {
        await this.conn.run(
          'INSERT INTO plan_events (id, scenario_id, label, month, amount_cents, currency, recurrence, end_month) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [event.id, valid.id, event.label, event.month, event.amount.minorUnits, event.amount.currency, event.recurrence, event.endMonth ?? null],
        );
      }
    });
  }

  async delete(id: string): Promise<void> {
    await this.conn.run('DELETE FROM plan_scenarios WHERE id = ?', [id]);
  }
}
