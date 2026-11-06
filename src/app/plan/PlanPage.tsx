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
import type { PlanScenario } from '../../domain/planning';
import { Badge, Button, Callout, EmptyState, ErrorNote, IconButton, InfoTip, MoneyText, Readout, ReadoutRow, ScrollRegion, SelectField, Skeleton, TextField } from '../../components/ui';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import { ActionButton, MoreFigures } from '../phone-ui/PhoneUi';
import { ProjectionChart, type ProjectionPoint } from '../../components/charts';
import { formatMonthLabel } from '../budget/month-label';
import { basisPointsText } from '../../viz/format';
import {
  formFromScenario,
  PlanInputError,
  scenarioFromForm,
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

function EventsEditor({ scenario, onChange }: { readonly scenario: PlanScenario; readonly onChange: (next: PlanScenario) => void }): ReactElement {
  const empty: EventForm = { label: '', month: '', direction: 'out', amount: '', recurrence: 'once', endMonth: '' };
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
              <span className="plan-events__when">{shortMonth(e.month)}{e.recurrence !== 'once' && ` · ${e.recurrence}${e.endMonth !== undefined ? ` until ${shortMonth(e.endMonth)}` : ''}`}</span>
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
        <Button type="submit">Add event</Button>
      </form>}
    </section>
  );
}

function AssumptionsForm({ form, setForm, errors, baseline }: {
  readonly form: PlanForm;
  readonly setForm: (next: PlanForm) => void;
  readonly errors: Errors;
  readonly baseline: PlanBaseline;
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

function Results({ projection, baseline }: { readonly projection: PlanProjection; readonly baseline: PlanBaseline }): ReactElement {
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
  })), [result]);
  const phone = useIsPhone();
  const startRows = (
    <dl className="plan-start">
      <div><dt>Cash (checking, savings, cash)</dt><dd><MoneyText value={baseline.cash} sign="auto" /></dd></div>
      <div><dt>Investments (at market value)</dt><dd><MoneyText value={baseline.investments} sign="auto" /></dd></div>
      <div><dt>Debt (cards, loans)</dt><dd><MoneyText value={baseline.debt} sign="auto" /></dd></div>
      <div><dt>Monthly income</dt><dd><MoneyText value={projection.start.monthlyIncome} /> <small>{projection.incomeSource === 'manual' ? 'your figure' : baseline.trailingMonths > 0 ? (phone ? `${baseline.trailingMonths}-month average` : `average of ${baseline.trailingMonths} month${baseline.trailingMonths === 1 ? '' : 's'}`) : (phone ? 'no history' : 'no history yet')}</small></dd></div>
      <div><dt>Monthly spending</dt><dd><MoneyText value={projection.start.monthlySpending} /> <small>{phone ? PHONE_SPENDING_SOURCE_TEXT[projection.spendingSource] : SPENDING_SOURCE_TEXT[projection.spendingSource]}</small></dd></div>
      <div><dt>Savings goals still to fund</dt><dd><MoneyText value={baseline.goalsRemaining} /> <small>{baseline.goals.filter((g) => g.remaining.isPositive()).length} goal(s)</small></dd></div>
    </dl>
  );
  return (
    <div className="plan-results">
      <ReadoutRow emphasis={true}>
        <Kpi label={`In ${scenario.horizonYears} years · ${shortMonth(final.month)}`} testId="plan-final" sub={<>
          <MoneyText value={final.realNetWorth} sign="auto" /> in today&apos;s money{!phone && <> · range <MoneyText value={result.low.final.netWorth} sign="auto" /> to <MoneyText value={result.high.final.netWorth} sign="auto" /></>}
        </>}>
          <MoneyText value={final.netWorth} sign="auto" testId="plan-final-net-worth" />
        </Kpi>
      </ReadoutRow>
      <ReadoutRow minWidth="10rem">
        <Kpi label="Net worth today" sub={phone ? undefined : 'cash + investments at market value + debt'} testId="plan-start">
          <MoneyText value={baseline.netWorth} sign="auto" />
        </Kpi>
        <Kpi label="Financial independence" testId="plan-fi" sub={phone ? undefined : <>target <MoneyText value={result.fiTarget} /> = yearly spending ÷ {basisPointsText(BigInt(scenario.withdrawalRateBp))}</>}>
          {fi !== undefined ? <>{shortMonth(fi.month)} <span className="plan-kpi__aside">{yearsFrom(baseline.asOfMonth, fi.month)}</span></> : `Not within ${scenario.horizonYears} years`}
        </Kpi>
        {firstMonth !== undefined && (
          <Kpi label="Monthly surplus now" testId="plan-surplus" sub={phone ? undefined : <>income <MoneyText value={firstMonth.income} /> − spending <MoneyText value={firstMonth.spending} /></>}>
            <MoneyText value={firstMonth.surplus} sign="signed" tone={firstMonth.surplus.isNegative() ? 'negative' : 'neutral'} />
          </Kpi>
        )}
      </ReadoutRow>

      <ProjectionChart points={points} currency={result.currency} title={`Projected net worth — ${scenario.name}`} tableId="plan-projection-table" tableHidden={phone} />

      <section className="plan-section" aria-labelledby="plan-milestones-title">
        <h2 id="plan-milestones-title">Milestones</h2>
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

      {phone ? (
        <MoreFigures label="Where this starts" className="plan-section">{startRows}</MoreFigures>
      ) : (
        <section className="plan-section" aria-labelledby="plan-start-title">
          <h2 id="plan-start-title">Where this starts</h2>
          {startRows}
          <p className="plan-note">
            Figures come from your ledger as of {formatMonthLabel(baseline.asOfMonth)}.{' '}
            <Link to="/investments" className="plan-link">Investments</Link> · <Link to="/goals" className="plan-link">Goals</Link> · <Link to="/budget" className="plan-link">Budget</Link>
          </p>
        </section>
      )}

      <details className="plan-section plan-how">
        <summary>How this is calculated</summary>
        <p>Each month, investments earn the expected return ÷ 12 and positive cash earns the cash interest ÷ 12. Income (raised yearly), minus spending (raised yearly with inflation), plus planned events, gives the surplus. A surplus pays debt first and funds dated goals if you chose to, then the invested share moves to investments and the rest stays cash. A shortfall draws on cash, then investments, then becomes debt. Every step is exact to the cent, rounded half away from zero. Today&apos;s money divides by the compounded inflation. The range re-runs the plan with the return lowered and raised by the range.</p>
      </details>
    </div>
  );
}

function Compare({ model }: { readonly model: PlanModel }): ReactElement | null {
  const phone = useIsPhone();
  if (model.comparisons.length < 2) return null;
  return (
    <section className="plan-section" aria-labelledby="plan-compare-title">
      <h2 id="plan-compare-title">Compare scenarios</h2>
      <ScrollRegion className="plan-table-wrap" label="Plan table, scrolls sideways">
        <table className="meridian-chart__table" data-testid="plan-compare" {...(phone ? { 'aria-labelledby': 'plan-compare-title' } : {})}>
          {!phone && <caption>Every saved scenario at the end of its own horizon</caption>}
          <thead><tr><th scope="col">Scenario</th>{!phone && <th scope="col" className="meridian-chart__cell--numeric">Years</th>}<th scope="col" className="meridian-chart__cell--numeric">Final net worth</th>{!phone && <th scope="col" className="meridian-chart__cell--numeric">Today&apos;s money</th>}<th scope="col">Financial independence</th></tr></thead>
          <tbody>
            {model.comparisons.map((row) => (
              <tr key={row.scenario.id} aria-current={row.scenario.id === model.active.scenario.id ? 'true' : undefined}>
                <th scope="row">{row.scenario.name}</th>
                {!phone && <td className="meridian-chart__cell--numeric">{row.scenario.horizonYears}</td>}
                <td className="meridian-chart__cell--numeric"><MoneyText value={row.finalNetWorth} sign="auto" /></td>
                {!phone && <td className="meridian-chart__cell--numeric"><MoneyText value={row.finalRealNetWorth} sign="auto" /></td>}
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
    events: scenario.events.map((e) => [e.id, e.label, e.month, e.amount.toDecimalString(), e.recurrence, e.endMonth ?? null]),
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
  const [dirty, setDirty] = useState(model.isDraft);
  const { busy, message, failure } = status;
  const phone = useIsPhone();
  // On a phone the assumption fields open from a SlidersHorizontal button.
  const [showAssumptions, setShowAssumptions] = useState(false);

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
    setDirty(model.isDraft);
  }, [signature, active, model.isDraft]);

  const draft = useMemo<{ scenario: PlanScenario | null; errors: Errors; general: string | null }>(() => {
    try {
      return { scenario: scenarioFromForm(form, { id: active.id, currency: active.currency, events }), errors: {}, general: null };
    } catch (err) {
      if (err instanceof PlanInputError) {
        return { scenario: null, errors: err.field === undefined ? {} : { [err.field]: err.message }, general: err.field === undefined ? err.message : null };
      }
      throw err;
    }
  }, [form, events, active.id, active.currency]);
  const preview = useMemo(() => (draft.scenario === null ? model.active : projectScenario(model.baseline, draft.scenario)), [draft.scenario, model]);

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
          <Results projection={preview} baseline={model.baseline} />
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
            <div id="plan-assumptions-panel">
              <AssumptionsForm form={form} setForm={(next) => { setForm(next); setDirty(true); }} errors={draft.errors} baseline={model.baseline} />
            </div>
          )}
          {draft.general !== null && <Callout tone="negative" role="alert">{draft.general}</Callout>}
          <EventsEditor
            scenario={draft.scenario ?? { ...active, events }}
            onChange={(next) => { setEvents(next.events); setDirty(true); }}
          />
          <div className="plan-layout__actions">
            <Button variant="primary" disabled={busy || draft.scenario === null || !dirty} onClick={save}>{phone ? 'Save' : model.isDraft ? 'Save as my plan' : 'Save plan'}</Button>
            {dirty && !model.isDraft && <ActionButton icon={Undo2} label="Discard changes" variant="ghost" disabled={busy} onClick={() => { setForm(formFromScenario(active)); setEvents(active.events); setDirty(false); }} />}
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
      <PageHeader title="Plan" />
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
          title={phone ? 'Add transactions to build a plan.' : 'Nothing to project from yet'}
          {...(phone ? {} : { guidance: 'A plan starts from your balances and recent income and spending. Record or import transactions to build your starting point.' })}
          action={<Link className="plan-link" to="/transactions">Go to transactions</Link>}
        />
      ) : (
        <Workspace key={`${model.active.scenario.id}:${model.isDraft ? 'draft' : 'saved'}`} model={model} data={data} status={status} run={run} statusRef={statusRef} />
      )}
    </div>
    </>
  );
}
