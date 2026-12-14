/**
 * The Plan page (roadmap Stage 15) — long-term projections and scenarios,
 * inspired by ProjectionLab's scenario workflow but in Meridian's calm style.
 *
 * Results first, then the assumptions of the selected scenario, edited as text and
 * previewed live (the pure engine re-runs on every valid change; nothing is
 * saved until "Save plan"). Results show the starting position (from the ledger,
 * budget, goals and investments at market value), headline outcomes, the
 * projection chart with its low/high range and today's-money line, milestones,
 * and a comparison of every saved scenario.
 *
 * Every figure is the engine's exact `Money`; nothing here calculates money.
 * The page says plainly that a projection is arithmetic on assumptions, not a
 * prediction or advice.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router';
import { Copy, Plus, SlidersHorizontal, Trash2, Undo2, X } from 'lucide-react';
import type { Month } from '../../domain/budget/month';
import type { Money } from '../../domain/money/money';
import type { PlanCategoryChange, PlanScenario } from '../../domain/planning';
import { Badge, Button, Callout, EmptyState, ErrorNote, IconButton, InfoTip, MoneyText, Readout, ReadoutRow, ScrollRegion, SelectField, Skeleton, Table, TBody, TD, TextField, TH, THead, TR } from '../../components/ui';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import { ActionButton } from '../phone-ui/PhoneUi';
import { PhoneMilestones, PlanHero } from './PhonePlan';
import { ProjectionChart, type ProjectionPoint } from '../../components/charts';
import { formatMonthLabel } from '../budget/month-label';
import { basisPointsText } from '../../viz/format';
import {
  categoryChangeTotal,
  categoryPlanAmountText,
  formFromScenario,
  PlanInputError,
  scenarioFromForm,
  withCategoryAmount,
  withEvent,
  withoutEvent,
  type EventForm,
  type PlanField,
  type PlanForm,
} from './commands';
import { projectScenario, type PlanBaseline, type PlanModel, type PlanProjection, type SpendingSource } from './query';
import type { PlanData } from './usePlan';
import './PlanPage.css';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortMonth(m: Month | string): string {
  return `${MONTHS_SHORT[Number(m.slice(5, 7)) - 1] ?? ''} ${m.slice(0, 4)}`;
}

function yearsFrom(from: Month, to: Month): string {
  const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + (Number(to.slice(5, 7)) - Number(from.slice(5, 7)));
  if (months < 12) return `in ${months} month${months === 1 ? '' : 's'}`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return `in ${years} year${years === 1 ? '' : 's'}${rest > 0 ? ` ${rest} month${rest === 1 ? '' : 's'}` : ''}`;
}

const SPENDING_SOURCE_TEXT: Readonly<Record<SpendingSource, string>> = {
  trailing: 'average of recent months',
  budget: "this month's budget assignments",
  manual: 'your figure',
  'trailing-fallback': 'average of recent months (no budget assigned this month)',
};

const PHONE_SPENDING_SOURCE_TEXT: Readonly<Record<SpendingSource, string>> = {
  trailing: 'recent average',
  budget: "this month's budget",
  manual: 'your figure',
  'trailing-fallback': 'recent average',
};

function newId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? `plan-${crypto.randomUUID()}` : `plan-${Date.now().toString(36)}`;
}

function Field({ label, children }: { readonly label: string; readonly children: ReactNode }): ReactElement {
  return <fieldset className="plan-fieldset"><legend>{label}</legend>{children}</fieldset>;
}

type Errors = Partial<Record<PlanField, string>>;
const errorProps = (errors: Errors, field: PlanField) => (errors[field] === undefined ? {} : { error: errors[field], validation: 'invalid' as const });

function ScenarioBar({ model, data, busy, onRun }: {
  readonly model: PlanModel;
  readonly data: PlanData;
  readonly busy: boolean;
  readonly onRun: (action: () => Promise<void>, message: string, focusResult?: boolean) => void;
}): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const deleteRef = useRef<HTMLButtonElement | null>(null);
  const keepRef = useRef<HTMLButtonElement | null>(null);
  const returnFocus = useRef(false);
  // The safe choice (Keep) gets focus when the confirmation opens; Delete gets
  // it back on cancel.
  useEffect(() => {
    if (confirming) keepRef.current?.focus();
    else if (returnFocus.current) { returnFocus.current = false; deleteRef.current?.focus(); }
  }, [confirming]);
  const active = model.active.scenario;
  return (
    <div className="plan-scenarios" role="group" aria-label="Scenarios">
      <div className="plan-scenarios__list">
        {model.scenarios.map((scenario) => (
          <button
            key={scenario.id}
            type="button"
            className="plan-scenarios__item"
            aria-pressed={scenario.id === active.id && !model.isDraft}
            onClick={() => data.select(scenario.id)}
          >
            {scenario.name}
          </button>
        ))}
        {model.isDraft && <span className="plan-scenarios__item plan-scenarios__item--draft" aria-current="true">Default assumptions (not saved)</span>}
      </div>
      <div className="plan-scenarios__actions">
        {!model.isDraft && (
          <>
            <ActionButton icon={Copy} label="Duplicate" size="sm" disabled={busy} onClick={() => onRun(() => data.create(`${active.name} (copy)`, active), 'Scenario duplicated.')} />
            <ActionButton icon={Plus} word="New" label="New scenario" size="sm" disabled={busy} onClick={() => onRun(() => data.create(`Scenario ${model.scenarios.length + 1}`), 'Scenario created.')} />
            {!confirming
              ? <ActionButton ref={deleteRef} icon={Trash2} label="Delete" size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)} />
              : (
                <span className="plan-scenarios__confirm">
                  <Button size="sm" variant="destructive" disabled={busy} onClick={() => { setConfirming(false); onRun(() => data.remove(active.id), 'Scenario deleted.', true); }}>Delete “{active.name}”</Button>
                  <Button ref={keepRef} size="sm" variant="ghost" onClick={() => { returnFocus.current = true; setConfirming(false); }}>Keep</Button>
                </span>
              )}
          </>
        )}
      </div>
    </div>
  );
}

function EventsEditor({ scenario, onChange, cpfOn }: { readonly scenario: PlanScenario; readonly onChange: (next: PlanScenario) => void; readonly cpfOn: boolean }): ReactElement {
  const empty: EventForm = { label: '', month: '', direction: 'out', amount: '', recurrence: 'once', endMonth: '', payFromCpfFirst: false };
  const [form, setForm] = useState<EventForm>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const phone = useIsPhone();
  // On a phone the form opens from a + button.
  const [adding, setAdding] = useState(false);
  const add = (event: FormEvent): void => {
    event.preventDefault();
    try {
      onChange(withEvent(scenario, form));
      setForm(empty);
      setErrors({});
      setAdding(false);
    } catch (err) {
      if (err instanceof PlanInputError) setErrors(err.field === undefined ? {} : { [err.field]: err.message });
      else throw err;
    }
  };
  return (
    <section className="plan-events" aria-labelledby="plan-events-title">
      <div className="plan-events__head">
        <h3 id="plan-events-title">Planned events</h3>
        {phone && <IconButton icon={Plus} label="Add event" aria-expanded={adding} onClick={() => setAdding((v) => !v)} />}
      </div>
      {!phone && <p className="plan-note">One-off or repeating amounts, in the money of the day they happen (not inflated).</p>}
      {scenario.events.length === 0 ? <p className="plan-note">No events yet.</p> : (
        <ul className="plan-events__list">
          {scenario.events.map((e) => (
            <li key={e.id}>
              <span className="plan-events__label">{e.label}</span>
              <span className="plan-events__when">{shortMonth(e.month)}{e.recurrence !== 'once' && ` · ${e.recurrence}${e.endMonth !== undefined ? ` until ${shortMonth(e.endMonth)}` : ''}`}{e.payFromCpfFirst && ' · CPF OA first'}</span>
              <MoneyText value={e.amount} sign="signed" />
              <ActionButton icon={X} label={`Remove ${e.label}`} size="sm" variant="ghost" onClick={() => onChange(withoutEvent(scenario, e.id))}>Remove</ActionButton>
            </li>
          ))}
        </ul>
      )}
      {(!phone || adding) && <form className="plan-events__form" aria-label="Add a planned event" onSubmit={add}>
        <TextField label="Event" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} {...errorProps(errors, 'eventLabel')} />
        <TextField label="Month" type="month" value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} {...errorProps(errors, 'eventMonth')} />
        <SelectField label="Direction" value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value as 'in' | 'out' })} options={[{ value: 'out', label: 'Money out' }, { value: 'in', label: 'Money in' }]} />
        <TextField label="Amount" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} {...errorProps(errors, 'eventAmount')} />
        <SelectField label="Repeats" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value as EventForm['recurrence'] })} options={[{ value: 'once', label: 'Once' }, { value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Every year' }]} />
        {form.recurrence !== 'once' && <TextField label="Until (optional)" type="month" value={form.endMonth} onChange={(e) => setForm({ ...form, endMonth: e.target.value })} {...errorProps(errors, 'eventEndMonth')} />}
        {cpfOn && form.direction === 'out' && (
          <label className="plan-form__check plan-events__cpf">
            <input type="checkbox" checked={form.payFromCpfFirst === true} onChange={(e) => setForm({ ...form, payFromCpfFirst: e.target.checked })} /> Pay from CPF OA first
          </label>
        )}
        <Button type="submit">Add event</Button>
      </form>}
    </section>
  );
}

function AssumptionsForm({ form, setForm, errors, baseline, afterSpending }: {
  readonly form: PlanForm;
  readonly setForm: (next: PlanForm) => void;
  readonly errors: Errors;
  readonly baseline: PlanBaseline;
  /** Rendered directly below the spending basis (the per-category changes). */
  readonly afterSpending?: ReactNode;
}): ReactElement {
  const phone = useIsPhone();
  const set = <K extends keyof PlanForm>(key: K, value: PlanForm[K]): void => setForm({ ...form, [key]: value });
  return (
    <div className="plan-form">
      <TextField label="Scenario name" value={form.name} onChange={(e) => set('name', e.target.value)} {...errorProps(errors, 'name')} />
      <TextField label="Years to project" inputMode="numeric" value={form.horizonYears} onChange={(e) => set('horizonYears', e.target.value)} {...(phone ? {} : { helper: "1 to 60" })} {...errorProps(errors, 'horizonYears')} />
      <Field label="Returns and prices">
        <div className="plan-form__grid">
          <TextField label="Investment return (%/yr)" inputMode="decimal" value={form.expectedReturn} onChange={(e) => set('expectedReturn', e.target.value)} {...errorProps(errors, 'expectedReturn')} />
          <TextField label="Range ± (%)" inputMode="decimal" value={form.returnBand} onChange={(e) => set('returnBand', e.target.value)} {...(phone ? {} : { helper: "low/high runs" })} {...errorProps(errors, 'returnBand')} />
          <TextField label="Cash interest (%/yr)" inputMode="decimal" value={form.cashReturn} onChange={(e) => set('cashReturn', e.target.value)} {...errorProps(errors, 'cashReturn')} />
          <TextField label="Inflation (%/yr)" inputMode="decimal" value={form.inflation} onChange={(e) => set('inflation', e.target.value)} {...errorProps(errors, 'inflation')} />
        </div>
      </Field>
      <Field label="Income">
        <div className="plan-form__radios">
          <label><input type="radio" checked={form.incomeBasis === 'trailing'} onChange={() => set('incomeBasis', 'trailing')} /> Recent average (<MoneyText value={baseline.trailingIncome} />/mo)</label>
          <label><input type="radio" checked={form.incomeBasis === 'manual'} onChange={() => set('incomeBasis', 'manual')} /> My figure</label>
        </div>
        {form.incomeBasis === 'manual' && <TextField label="Monthly income" inputMode="decimal" value={form.monthlyIncome} onChange={(e) => set('monthlyIncome', e.target.value)} {...errorProps(errors, 'monthlyIncome')} />}
        <TextField label="Yearly raise (%)" inputMode="decimal" value={form.incomeGrowth} onChange={(e) => set('incomeGrowth', e.target.value)} {...errorProps(errors, 'incomeGrowth')} />
      </Field>
      <Field label="Spending">
        <div className="plan-form__radios">
          <label><input type="radio" checked={form.spendingBasis === 'trailing'} onChange={() => set('spendingBasis', 'trailing')} /> Recent average (<MoneyText value={baseline.trailingSpending} />/mo)</label>
          <label><input type="radio" checked={form.spendingBasis === 'budget'} onChange={() => set('spendingBasis', 'budget')} /> This month&apos;s budget {baseline.budgetSpending !== null ? <>(<MoneyText value={baseline.budgetSpending} />)</> : '(none assigned)'}</label>
          <label><input type="radio" checked={form.spendingBasis === 'manual'} onChange={() => set('spendingBasis', 'manual')} /> My figure</label>
        </div>
        {form.spendingBasis === 'manual' && <TextField label="Monthly spending" inputMode="decimal" value={form.monthlySpending} onChange={(e) => set('monthlySpending', e.target.value)} {...errorProps(errors, 'monthlySpending')} />}
      </Field>
      {afterSpending}
      <Field label="CPF Ordinary Account">
        <label className="plan-form__check"><input type="checkbox" checked={form.cpfOn} onChange={(e) => setForm({ ...form, cpfOn: e.target.checked, cpfStart: form.cpfStart === '' ? '0' : form.cpfStart, cpfContribution: form.cpfContribution === '' ? '0' : form.cpfContribution })} /> Include CPF OA</label>
        {form.cpfOn && (
          <>
            <TextField label="OA balance now" inputMode="decimal" value={form.cpfStart} onChange={(e) => set('cpfStart', e.target.value)} {...errorProps(errors, 'cpfStart')} />
            <TextField label="Monthly OA contribution" inputMode="decimal" value={form.cpfContribution} onChange={(e) => set('cpfContribution', e.target.value)}
              {...(phone ? {} : { helper: 'From your payslip or CPF statement. Rises with your income growth and stops at retirement.' })} {...errorProps(errors, 'cpfContribution')} />
            <TextField label="OA interest (% a year)" inputMode="decimal" value={form.cpfInterest} onChange={(e) => set('cpfInterest', e.target.value)} {...errorProps(errors, 'cpfInterest')} />
          </>
        )}
      </Field>
      <Field label="What happens to each month's surplus">
        <label className="plan-form__check"><input type="checkbox" checked={form.payDebtFirst} onChange={(e) => set('payDebtFirst', e.target.checked)} /> Pay off debt first</label>
        <label className="plan-form__check"><input type="checkbox" checked={form.fundGoals} onChange={(e) => set('fundGoals', e.target.checked)} /> Fund savings goals with a target month</label>
        <TextField label="Invested share of the rest (%)" inputMode="decimal" value={form.investShare} onChange={(e) => set('investShare', e.target.value)} {...(phone ? {} : { helper: "the remainder stays in cash" })} {...errorProps(errors, 'investShare')} />
      </Field>
      <Field label="Retirement and independence">
        <TextField label="Retirement month (optional)" type="month" value={form.retirementMonth} onChange={(e) => set('retirementMonth', e.target.value)} {...(phone ? {} : { helper: "working income stops" })} {...errorProps(errors, 'retirementMonth')} />
        <TextField label={phone ? "Income after retiring (today's money)" : "Monthly income after retiring"} inputMode="decimal" value={form.retirementIncome} onChange={(e) => set('retirementIncome', e.target.value)} {...(phone ? {} : { helper: "e.g. a pension, in today's money" })} {...errorProps(errors, 'retirementIncome')} />
        <TextField label="Safe withdrawal rate (%)" inputMode="decimal" value={form.withdrawalRate} onChange={(e) => set('withdrawalRate', e.target.value)} {...(phone ? {} : { helper: "sets the financial-independence target" })} {...errorProps(errors, 'withdrawalRate')} />
      </Field>
    </div>
  );
}

function CategorySpendingEditor({ baseline, changes, onChange, projection, withoutChanges }: {
  readonly baseline: PlanBaseline;
  readonly changes: readonly PlanCategoryChange[];
  readonly onChange: (next: readonly PlanCategoryChange[]) => void;
  /** The projection with the changes, and the same plan without them. */
  readonly projection: PlanProjection;
  readonly withoutChanges: PlanProjection;
}): ReactElement {
  // Text being typed per category; a row not in here shows its saved value.
  const [texts, setTexts] = useState<Readonly<Record<string, string>>>({});
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const changeFor = (categoryId: string): Money | undefined => changes.find((entry) => entry.categoryId === categoryId)?.change;
  const total = categoryChangeTotal(changes, baseline.currency);
  const final = projection.result.base.final;
  const difference = final.netWorth.minus(withoutChanges.result.base.final.netWorth);
  const finalYear = final.month.slice(0, 4);

  const edit = (categoryId: string, name: string, now: Money, text: string): void => {
    setTexts((current) => ({ ...current, [categoryId]: text }));
    try {
      onChange(withCategoryAmount(changes, categoryId, name, now, text));
      setErrors((current) => { const { [categoryId]: _gone, ...rest } = current; return rest; });
    } catch (err) {
      if (!(err instanceof PlanInputError)) throw err;
      setErrors((current) => ({ ...current, [categoryId]: err.message }));
    }
  };
  const reset = (): void => {
    setTexts({});
    setErrors({});
    onChange([]);
    headingRef.current?.focus();
  };

  return (
    <section className="plan-cat" aria-labelledby="plan-cat-title">
      <div className="plan-cat__head">
        <h3 id="plan-cat-title" ref={headingRef} tabIndex={-1}>Spending by category</h3>
        {changes.length > 0 && <Button size="sm" variant="ghost" onClick={reset}>Reset all</Button>}
      </div>
      <p className="plan-note">Try spending more or less in a category. Changes stay in today&apos;s money and rise with inflation.</p>
      {baseline.trailingMonths === 0 ? (
        <p className="plan-note" role="note">
          Categories appear here once you have a full month of spending to compare against.
          {changes.length > 0 && ' Your saved category changes are kept.'}
        </p>
      ) : (
        <Table className="plan-cat__table" caption={`Average monthly spending over the last ${baseline.trailingMonths} month${baseline.trailingMonths === 1 ? '' : 's'}`}>
          <THead>
            <TR>
              <TH scope="col">Category</TH>
              <TH scope="col" numeric>Now ({baseline.trailingMonths}-month average)</TH>
              <TH scope="col" numeric>In this plan</TH>
              <TH scope="col" numeric>Change</TH>
            </TR>
          </THead>
          <TBody>
            {baseline.categorySpending.map((row) => {
              const change = changeFor(row.categoryId);
              const error = errors[row.categoryId];
              const inputId = `plan-cat-${row.categoryId}`;
              return (
                <TR key={row.categoryId}>
                  <TH scope="row" className="plan-cat__name">{row.name}{row.archived && ' (archived)'}</TH>
                  <TD numeric data-label="Now"><MoneyText value={row.monthly} sign="auto" /></TD>
                  <TD numeric data-label="In this plan">
                    <input
                      id={inputId}
                      className="meridian-input plan-cat__input"
                      inputMode="decimal"
                      aria-label={`${row.name}: monthly amount in this plan`}
                      aria-invalid={error !== undefined || undefined}
                      aria-describedby={error !== undefined ? `${inputId}-error` : undefined}
                      value={texts[row.categoryId] ?? categoryPlanAmountText(row.monthly, change)}
                      onChange={(event) => edit(row.categoryId, row.name, row.monthly, event.target.value)}
                    />
                    {error !== undefined && <small id={`${inputId}-error`} className="plan-cat__error" role="alert">{error}</small>}
                  </TD>
                  <TD numeric data-label="Change">
                    {change === undefined ? '—' : <span><MoneyText value={change} sign="signed" /> a month</span>}
                  </TD>
                </TR>
              );
            })}
            {!baseline.uncategorizedSpending.isZero() && (
              <TR>
                <TH scope="row" className="plan-cat__name">Uncategorized</TH>
                <TD numeric data-label="Now"><MoneyText value={baseline.uncategorizedSpending} sign="auto" /></TD>
                <TD numeric data-label="In this plan"><span className="plan-note">Give these a category to plan them</span></TD>
                <TD numeric data-label="Change">—</TD>
              </TR>
            )}
          </TBody>
        </Table>
      )}
      {changes.length > 0 && (
        <p className="plan-cat__summary" data-testid="plan-cat-summary" role="status">
          Category changes: <MoneyText value={total} sign="signed" /> a month → <MoneyText value={difference} sign="signed" /> by {finalYear} (net worth).
          {projection.spendingClamped && ' Your changes would take monthly spending below zero, so it is held at zero.'}
        </p>
      )}
    </section>
  );
}

function Kpi({ label, children, sub, testId }: { readonly label: string; readonly children: ReactNode; readonly sub?: ReactNode; readonly testId?: string }): ReactElement {
  return (
    <Readout
      label={label}
      value={children}
      {...(sub !== undefined ? { note: sub } : {})}
      {...(testId !== undefined ? { testId } : {})}
    />
  );
}

function Results({ projection, baseline, onEditAssumptions, assumptionsOpen = false }: { readonly projection: PlanProjection; readonly baseline: PlanBaseline; readonly onEditAssumptions?: () => void; readonly assumptionsOpen?: boolean }): ReactElement {
  const { result, scenario } = projection;
  const final = result.base.final;
  const fi = result.base.milestones.find((m) => m.kind === 'financial-independence');
  const firstMonth = result.base.months[0];
  const points = useMemo<ProjectionPoint[]>(() => result.base.yearly.map((snap, i) => ({
    id: `y${snap.year}`,
    label: snap.year === 0 ? `Now · ${shortMonth(snap.month)}` : `Year ${snap.year} · ${shortMonth(snap.month)}`,
    base: snap.netWorth,
    real: snap.realNetWorth,
    low: result.low.yearly[i]!.netWorth,
    high: result.high.yearly[i]!.netWorth,
    ...(scenario.cpf !== undefined ? { cpf: snap.cpf } : {}),
  })), [result, scenario.cpf]);
  const cpfShort = result.base.milestones.find((m) => m.kind === 'cpf-short');
  const phone = useIsPhone();
  const startRows = (
    <dl className="plan-start">
      <div><dt>Cash (checking, savings, cash)</dt><dd><MoneyText value={baseline.cash} sign="auto" /></dd></div>
      <div><dt>Investments (at market value)</dt><dd><MoneyText value={baseline.investments} sign="auto" /></dd></div>
      <div><dt>Debt (cards, loans)</dt><dd><MoneyText value={baseline.debt} sign="auto" /></dd></div>
      <div><dt>Monthly income</dt><dd><MoneyText value={projection.start.monthlyIncome} /> <small>{projection.incomeSource === 'manual' ? 'your figure' : baseline.trailingMonths > 0 ? (phone ? `${baseline.trailingMonths}-month average` : `average of ${baseline.trailingMonths} month${baseline.trailingMonths === 1 ? '' : 's'}`) : (phone ? 'no history' : 'no history yet')}</small></dd></div>
      <div><dt>Monthly spending</dt><dd><MoneyText value={projection.start.monthlySpending} /> <small>{phone ? PHONE_SPENDING_SOURCE_TEXT[projection.spendingSource] : SPENDING_SOURCE_TEXT[projection.spendingSource]}</small></dd></div>
      {scenario.cpf !== undefined && <div><dt>CPF OA balance</dt><dd><MoneyText value={scenario.cpf.startBalance} /> <small>not counted toward independence</small></dd></div>}
      <div><dt>Savings goals still to fund</dt><dd><MoneyText value={baseline.goalsRemaining} /> <small>{baseline.goals.filter((g) => g.remaining.isPositive()).length} goal(s)</small></dd></div>
    </dl>
  );
  const lead = (
    <ReadoutRow emphasis={true}>
      <Kpi label={`In ${scenario.horizonYears} years · ${shortMonth(final.month)}`} testId="plan-final" sub={<>
        <MoneyText value={final.realNetWorth} sign="auto" /> in today&apos;s money{!phone && <> · range <MoneyText value={result.low.final.netWorth} sign="auto" /> to <MoneyText value={result.high.final.netWorth} sign="auto" /></>}
      </>}>
        <MoneyText value={final.netWorth} sign="auto" testId="plan-final-net-worth" />
      </Kpi>
    </ReadoutRow>
  );
  const secondary = (
    <ReadoutRow minWidth="10rem">
      <Kpi label="Net worth today" testId="plan-start" {...(scenario.cpf !== undefined ? { sub: 'includes your CPF OA' } : {})}>
        <MoneyText value={result.start.netWorth} sign="auto" />
      </Kpi>
      <Kpi label="Financial independence" testId="plan-fi" sub={phone ? undefined : <>target <MoneyText value={result.fiTarget} /> = yearly spending ÷ {basisPointsText(BigInt(scenario.withdrawalRateBp))}</>}>
        {fi !== undefined ? <>{shortMonth(fi.month)} <span className="plan-kpi__aside">{yearsFrom(baseline.asOfMonth, fi.month)}</span></> : `Not within ${scenario.horizonYears} years`}
      </Kpi>
      {scenario.cpf !== undefined && (
        <Kpi label={`CPF OA in ${scenario.horizonYears} years`} testId="plan-cpf-final" sub={phone ? undefined : 'in the net worth above, not counted toward independence'}>
          <MoneyText value={final.cpf} sign="auto" />
        </Kpi>
      )}
      {firstMonth !== undefined && (
        <Kpi label="Monthly surplus now" testId="plan-surplus">
          <MoneyText value={firstMonth.surplus} sign="signed" tone={firstMonth.surplus.isNegative() ? 'negative' : 'neutral'} />
        </Kpi>
      )}
    </ReadoutRow>
  );
  const cpfNote = scenario.cpf !== undefined && (
    <p className="plan-note">CPF can usually only be used for housing and certain other purposes, so it&apos;s shown separately and not counted toward financial independence. Check exact limits with HDB and CPF.</p>
  );
  const cpfCallout = cpfShort !== undefined && (
    <Callout tone="attention" role="note" testId="plan-cpf-short">CPF OA runs short in {shortMonth(cpfShort.month)}; the rest comes from cash.</Callout>
  );
  const chart = <ProjectionChart points={points} currency={result.currency} title={`Projected net worth — ${scenario.name}`} tableId="plan-projection-table" tableHidden={phone} />;
  // Section headings drop a level inside the phone's one details area.
  const Heading = phone ? 'h3' : 'h2';
  const milestones = (
    <section className="plan-section m-card" aria-labelledby="plan-milestones-title">
      <Heading id="plan-milestones-title">Milestones</Heading>
      {result.base.milestones.length === 0 ? <p className="plan-note">No milestones within the horizon.</p> : (
        <ol className="plan-milestones" data-testid="plan-milestones">
          {result.base.milestones.map((m) => (
            <li key={`${m.kind}-${m.goalId ?? ''}`} data-kind={m.kind}>
              <span className="plan-milestones__when">{shortMonth(m.month)}</span>
              <span>{m.label}</span>
              <small>{yearsFrom(baseline.asOfMonth, m.month)}</small>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
  const method = (
    <p className="plan-how__text">Each month, investments earn the expected return ÷ 12 and positive cash earns the cash interest ÷ 12. Income (raised yearly), minus spending (raised yearly with inflation), plus planned events, gives the surplus. A surplus pays debt first and funds dated goals if you chose to, then the invested share moves to investments and the rest stays cash. A shortfall draws on cash, then investments, then becomes debt. If you include a CPF Ordinary Account, it earns its own interest and your monthly contribution goes straight into it (the contribution is not income, and it rises with your income growth and stops at retirement); events marked "pay from CPF OA first" take what the account holds and only the rest comes from cash. CPF is added to net worth but never counted toward financial independence. Every step is exact to the cent, rounded half away from zero. Today&apos;s money divides by the compounded inflation. The range re-runs the plan with the return lowered and raised by the range.</p>
  );

  if (phone) {
    // The board's forecast card (with the projection chart inside it), the way into the assumptions,
    // then the milestones as the board's list rows. Everything else is behind one named area.
    const phoneMilestones = result.base.milestones.map((m) => ({
      key: `${m.kind}-${m.goalId ?? ''}`,
      kind: m.kind,
      when: shortMonth(m.month),
      label: m.label,
      sub: yearsFrom(baseline.asOfMonth, m.month),
    }));
    return (
      <div className="plan-results">
        <PlanHero
          years={scenario.horizonYears}
          finalMonth={shortMonth(final.month)}
          currency={result.currency}
          finalNetWorth={final.netWorth}
          todayNetWorth={result.start.netWorth}
          realNetWorth={final.realNetWorth}
          independence={fi === undefined ? null : `Independent by ${shortMonth(fi.month)}, ${yearsFrom(baseline.asOfMonth, fi.month)}`}
          chart={chart}
        />
        {onEditAssumptions !== undefined && (
          <div className="plan-edit">
            <Button variant="secondary" aria-expanded={assumptionsOpen} aria-controls="plan-assumptions-panel" onClick={onEditAssumptions}>Edit assumptions</Button>
          </div>
        )}
        {cpfCallout}
        <PhoneMilestones milestones={phoneMilestones} />
        <details className="plan-section plan-how plan-details m-card">
          <summary>More figures and how this is calculated</summary>
          <div className="plan-details__body">
            {secondary}
            {cpfNote}
            <section className="plan-section m-card" aria-labelledby="plan-start-title">
              <Heading id="plan-start-title">Where this starts</Heading>
              {startRows}
            </section>
            <section className="plan-section m-card" aria-labelledby="plan-how-title">
              <Heading id="plan-how-title">How this is calculated</Heading>
              {method}
            </section>
          </div>
        </details>
      </div>
    );
  }
  return (
    <div className="plan-results">
      {lead}
      {secondary}
      {cpfCallout}
      {cpfNote}
      {chart}
      {milestones}
      <section className="plan-section m-card" aria-labelledby="plan-start-title">
        <h2 id="plan-start-title">Where this starts</h2>
        {startRows}
        <p className="plan-note">
          Figures come from your ledger as of {formatMonthLabel(baseline.asOfMonth)}.{' '}
          <Link to="/investments" className="plan-link">Investments</Link> · <Link to="/goals" className="plan-link">Goals</Link> · <Link to="/budget" className="plan-link">Budget</Link>
        </p>
      </section>
      <details className="plan-section plan-how m-card">
        <summary>How this is calculated</summary>
        {method}
      </details>
    </div>
  );
}

function Compare({ model }: { readonly model: PlanModel }): ReactElement | null {
  const phone = useIsPhone();
  if (model.comparisons.length < 2) return null;
  return (
    <section className="plan-section m-card" aria-labelledby="plan-compare-title">
      <h2 id="plan-compare-title">Compare scenarios</h2>
      <ScrollRegion className="plan-table-wrap" label="Plan table, scrolls sideways">
        <table className="meridian-chart__table" data-testid="plan-compare" {...(phone ? { 'aria-labelledby': 'plan-compare-title' } : {})}>
          {!phone && <caption>Every saved scenario at the end of its own horizon</caption>}
          <thead><tr><th scope="col">Scenario</th>{!phone && <th scope="col" className="meridian-chart__cell--numeric">Years</th>}<th scope="col" className="meridian-chart__cell--numeric">Final net worth</th>{!phone && <th scope="col" className="meridian-chart__cell--numeric">Today&apos;s money</th>}{!phone && <th scope="col" className="meridian-chart__cell--numeric">Category changes</th>}<th scope="col">Financial independence</th></tr></thead>
          <tbody>
            {model.comparisons.map((row) => (
              <tr key={row.scenario.id} aria-current={row.scenario.id === model.active.scenario.id ? 'true' : undefined}>
                <th scope="row">{row.scenario.name}</th>
                {!phone && <td className="meridian-chart__cell--numeric">{row.scenario.horizonYears}</td>}
                <td className="meridian-chart__cell--numeric"><MoneyText value={row.finalNetWorth} sign="auto" /></td>
                {!phone && <td className="meridian-chart__cell--numeric"><MoneyText value={row.finalRealNetWorth} sign="auto" /></td>}
                {!phone && <td className="meridian-chart__cell--numeric">{row.scenario.categoryChanges.length === 0 ? '—' : <><MoneyText value={categoryChangeTotal(row.scenario.categoryChanges, row.scenario.currency)} sign="signed" /> a month</>}</td>}
                <td>{row.fiMonth === null ? '—' : shortMonth(row.fiMonth)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}

function scenarioSignature(scenario: PlanScenario): string {
  return JSON.stringify({
    form: formFromScenario(scenario),
    events: scenario.events.map((e) => [e.id, e.label, e.month, e.amount.toDecimalString(), e.recurrence, e.endMonth ?? null, e.payFromCpfFirst]),
    categoryChanges: scenario.categoryChanges.map((c) => [c.categoryId, c.change.toDecimalString()]),
  });
}

interface RunStatus {
  readonly busy: boolean;
  readonly message: string | null;
  readonly failure: string | null;
  /** Move focus to the status message once the action succeeds (the button that started it is gone). */
  readonly focusResult: boolean;
}

/**
 * Save/duplicate/delete status lives above the keyed Workspace: saving a draft
 * or duplicating selects a different scenario, which remounts the editor, and
 * the confirmation must survive that.
 */
function useRunStatus(): { status: RunStatus; run: (action: () => Promise<void>, success: string, focusResult?: boolean) => void } {
  const [status, setStatus] = useState<RunStatus>({ busy: false, message: null, failure: null, focusResult: false });
  const run = useCallback((action: () => Promise<void>, success: string, focusResult = false): void => {
    setStatus({ busy: true, message: null, failure: null, focusResult: false });
    void action()
      .then(() => setStatus({ busy: false, message: success, failure: null, focusResult }))
      .catch((err: unknown) => setStatus({ busy: false, message: null, failure: err instanceof Error ? err.message : String(err), focusResult: false }));
  }, []);
  return { status, run };
}

function Workspace({ model, data, status, run, statusRef }: {
  readonly model: PlanModel;
  readonly data: PlanData;
  readonly status: RunStatus;
  readonly run: (action: () => Promise<void>, success: string, focusResult?: boolean) => void;
  readonly statusRef: RefObject<HTMLParagraphElement | null>;
}): ReactElement {
  const active = model.active.scenario;
  const [form, setForm] = useState<PlanForm>(() => formFromScenario(active));
  const [events, setEvents] = useState(active.events);
  const [categoryChanges, setCategoryChanges] = useState(active.categoryChanges);
  // Bumped when the editor is reset from outside, so typed text is dropped.
  const [editorKey, setEditorKey] = useState(0);
  const [dirty, setDirty] = useState(model.isDraft);
  const { busy, message, failure } = status;
  const phone = useIsPhone();
  // On a phone the assumption fields open from a SlidersHorizontal button.
  const [showAssumptions, setShowAssumptions] = useState(false);
  // "Edit assumptions" (beside the projection) opens the editor and moves focus to it.
  const [focusPanel, setFocusPanel] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!focusPanel || panelRef.current === null) return;
    setFocusPanel(false);
    panelRef.current.focus();
    if (typeof panelRef.current.scrollIntoView === 'function') panelRef.current.scrollIntoView({ block: 'start' });
  }, [focusPanel, showAssumptions]);

  // A reload that changes the scenario's saved content resets the editor. A
  // reload that returns the same content (e.g. the second read after a save)
  // must not, or it would discard what the person is typing.
  const signature = scenarioSignature(active);
  const applied = useRef(signature);
  useEffect(() => {
    if (applied.current === signature) return;
    applied.current = signature;
    setForm(formFromScenario(active));
    setEvents(active.events);
    setCategoryChanges(active.categoryChanges);
    setEditorKey((n) => n + 1);
    setDirty(model.isDraft);
  }, [signature, active, model.isDraft]);

  const draft = useMemo<{ scenario: PlanScenario | null; errors: Errors; general: string | null }>(() => {
    try {
      return { scenario: scenarioFromForm(form, { id: active.id, currency: active.currency, events, categoryChanges }), errors: {}, general: null };
    } catch (err) {
      if (err instanceof PlanInputError) {
        return { scenario: null, errors: err.field === undefined ? {} : { [err.field]: err.message }, general: err.field === undefined ? err.message : null };
      }
      throw err;
    }
  }, [form, events, categoryChanges, active.id, active.currency]);
  const preview = useMemo(() => (draft.scenario === null ? model.active : projectScenario(model.baseline, draft.scenario)), [draft.scenario, model]);

  // The same plan with and without its category changes, for the summary line.
  const scenarioNow = draft.scenario ?? { ...active, events, categoryChanges };
  const withChanges = useMemo(
    () => (draft.scenario === null ? projectScenario(model.baseline, scenarioNow) : preview),
    [draft.scenario, preview, model.baseline, scenarioNow],
  );
  const withoutChanges = useMemo(
    () => (categoryChanges.length === 0 ? withChanges : projectScenario(model.baseline, { ...scenarioNow, categoryChanges: [] })),
    [categoryChanges.length, withChanges, model.baseline, scenarioNow],
  );

  const save = (): void => {
    if (draft.scenario === null) return;
    const toSave = model.isDraft ? { ...draft.scenario, id: newId() } : draft.scenario;
    run(async () => { await data.save(toSave); setDirty(false); }, model.isDraft ? 'Plan saved.' : 'Scenario saved.');
  };

  return (
    <>
      <ScenarioBar model={model} data={data} busy={busy} onRun={run} />
      {message !== null && <p ref={statusRef} tabIndex={-1} role="status" className="plan-status">{message}</p>}
      {failure !== null && <ErrorNote title="That change did not save" detail={failure} />}
      <div className="plan-layout">
        <div className="plan-layout__results">
          {draft.scenario === null && <p className="plan-note" role="status">{phone ? 'Fix the highlighted field.' : 'Showing the last valid assumptions — fix the highlighted field to update the projection.'}</p>}
          <Results projection={preview} baseline={model.baseline} {...(phone ? { onEditAssumptions: () => { setShowAssumptions(true); setFocusPanel(true); }, assumptionsOpen: showAssumptions } : {})} />
          <Compare model={model} />
        </div>
        <aside className="plan-layout__assumptions" aria-label="Assumptions">
          <div className="plan-layout__head">
            <h2>{phone ? 'Assumptions' : 'Adjust assumptions'}</h2>
            {dirty && <Badge tone="attention">Unsaved</Badge>}
            {phone && (
              <IconButton icon={SlidersHorizontal} label="Adjust assumptions" aria-expanded={showAssumptions}
                aria-controls="plan-assumptions-panel" onClick={() => setShowAssumptions((v) => !v)} />
            )}
          </div>
          {model.isDraft && !phone && (
            <Callout tone="info" role="note">
              You&apos;re previewing sensible default assumptions over your real numbers. Adjust anything, then <strong>save it as your plan</strong>.
            </Callout>
          )}
          {(!phone || showAssumptions) && (
            <div id="plan-assumptions-panel" ref={panelRef} tabIndex={-1} role="group" aria-label="Assumptions editor">
              <AssumptionsForm
                form={form}
                setForm={(next) => { setForm(next); setDirty(true); }}
                errors={draft.errors}
                baseline={model.baseline}
                afterSpending={(
                  <CategorySpendingEditor
                    key={editorKey}
                    baseline={model.baseline}
                    changes={categoryChanges}
                    onChange={(next) => { setCategoryChanges(next); setDirty(true); }}
                    projection={withChanges}
                    withoutChanges={withoutChanges}
                  />
                )}
              />
            </div>
          )}
          {draft.general !== null && <Callout tone="negative" role="alert">{draft.general}</Callout>}
          <EventsEditor
            scenario={draft.scenario ?? { ...active, events }}
            cpfOn={form.cpfOn}
            onChange={(next) => { setEvents(next.events); setDirty(true); }}
          />
          <div className="plan-layout__actions">
            <Button variant="primary" disabled={busy || draft.scenario === null || !dirty} onClick={save}>{phone ? 'Save' : model.isDraft ? 'Save as my plan' : 'Save plan'}</Button>
            {dirty && !model.isDraft && <ActionButton icon={Undo2} label="Discard changes" variant="ghost" disabled={busy} onClick={() => { setForm(formFromScenario(active)); setEvents(active.events); setCategoryChanges(active.categoryChanges); setEditorKey((n) => n + 1); setDirty(false); }} />}
          </div>
        </aside>
      </div>
    </>
  );
}

export function PlanPage({ data }: { readonly data: PlanData }): ReactElement {
  const { status, run } = useRunStatus();
  const statusRef = useRef<HTMLParagraphElement | null>(null);
  // Lives here, not in the keyed Workspace, so it fires once per finished
  // action and a later remount never steals focus.
  useEffect(() => {
    if (status.focusResult && status.message !== null) statusRef.current?.focus();
  }, [status]);
  const phone = useIsPhone();
  const aboutPlan = 'Long-term projections from your real starting point. A projection is arithmetic on the assumptions you choose — not a prediction, and not financial advice.';
  const header = phone ? (
    <>
      <PageHeader title="Plan" back="more" />
      <div className="meridian-with-info plan-disclaimer">
        <p className="plan-note">Not financial advice.</p>
        <InfoTip label="this plan">{aboutPlan}</InfoTip>
      </div>
    </>
  ) : (
    <PageHeader title="Plan" description={aboutPlan} />
  );
  if (data.error !== null && data.model === null) {
    return (
      <>
        {header}
        <div className="plan-page">
        <ErrorNote title="Your plan could not be loaded" detail={data.error.message} />
        <div><Button onClick={data.retry}>Try again</Button></div>
        </div>
      </>
    );
  }
  if (data.model === null) {
    return (
      <>
        {header}
        <div className="plan-page" aria-busy="true">
          <Skeleton width="100%" height={280} />
          <Skeleton width="100%" height={160} />
        </div>
      </>
    );
  }
  const model = data.model;
  return (
    <>
    {header}
    <div className="plan-page">
      {!model.baseline.hasAnyFacts && model.scenarios.length === 0 ? (
        <EmptyState
          title="Nothing to project from yet"
          guidance={phone ? 'Add transactions to build a plan.' : 'A plan starts from your balances and recent income and spending. Record or import transactions to build your starting point.'}
          action={<Link className="plan-link" to="/transactions">Go to transactions</Link>}
        />
      ) : (
        <Workspace key={`${model.active.scenario.id}:${model.isDraft ? 'draft' : 'saved'}`} model={model} data={data} status={status} run={run} statusRef={statusRef} />
      )}
    </div>
    </>
  );
}
