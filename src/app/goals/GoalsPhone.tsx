/**
 * The phone Goals screens in the approved board's look (meridian-ds/board/Goals, Goal, GoalNew,
 * GoalAddMoney and GoalDone .dc.html): a hero with what is saved toward active goals, Active and Done
 * tabs, goal cards that open a goal, the goal page with its ring, details and recent additions, the
 * new-goal form, the add-money screen and the "reached" screen. Wider screens keep GoalsPage's layout.
 */
import { ArrowLeft, Check, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { shiftMonth, type Month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';
import { Button, Callout, IconButton, SelectField, TextField, useFocusFirstFieldOnMount } from '../../components/ui';
import { plainAmount } from '../overview/MobileHome';
import { billTint } from '../recurring/UpcomingBills';
import { formatDate } from '../format/dates';
import type { GoalRow, GoalsModel } from './query';
import './GoalsPhone.css';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export function goalMonthLabel(value: string): string {
  const monthIndex = Number(value.slice(5, 7)) - 1;
  return `${MONTH_NAMES[monthIndex] ?? value} ${value.slice(0, 4)}`;
}

/** Whole months from one month to a later one (0 when the later one isn't later). */
function monthsBetween(from: string, to: string): number {
  const diff = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  return diff > 0 ? diff : 0;
}

/** A whole amount, rounded up, in the board's "SGD 425" form. */
function wholeUp(currency: string, value: Money): string {
  const minor = value.minorUnits < 0n ? -value.minorUnits : value.minorUnits;
  const whole = (minor + 99n) / 100n;
  return `${currency} ${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

function percentOf(row: GoalRow): number {
  const bps = row.result.progress.completionBps;
  return Math.max(0, Math.min(100, Math.floor(bps / 100)));
}

function isDone(row: GoalRow): boolean {
  return row.result.progress.isComplete && row.goal.target.isPositive();
}

/** Today's date in local time, as YYYY-MM-DD. */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The phone sub-page header: back, a centred title and up to two icon actions (board pattern). */
export function GoalsSubHeader({ title, backLabel, onBack, actions }: {
  readonly title: string;
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly actions?: ReactNode;
}): ReactElement {
  return (
    <div className="meridian-page-header meridian-page-header--detail goals-phone__header">
      <button type="button" className="meridian-page-header__back m-press goals-phone__back" aria-label={backLabel} onClick={onBack}>
        <ArrowLeft size={20} aria-hidden={true} />
      </button>
      <div className="meridian-page-header__text">
        <h1 className="meridian-page-header__title" tabIndex={-1}>{title}</h1>
      </div>
      <div className="meridian-page-header__actions">{actions}</div>
    </div>
  );
}

/* ---------- The Goals list ---------- */

export function PhoneGoalsHero({ model }: { readonly model: GoalsModel }): ReactElement {
  const active = model.goals.filter((row) => !isDone(row));
  const zero = Money.zero(model.currency);
  const saved = active.reduce((sum, row) => sum.plus(row.result.progress.saved), zero);
  const target = active.reduce((sum, row) => sum.plus(row.goal.target), zero);
  return (
    <section className="m-card m-card--hero goals-phone__hero" aria-label="All goals" data-testid="goals-hero">
      <span className="goals-phone__hero-label">Saved toward active goals</span>
      <span className="goals-phone__figure">
        <span className="goals-phone__currency">{model.currency}</span>
        <span className="goals-phone__amount">{saved.isNegative() ? '−' : ''}{plainAmount(saved)}</span>
      </span>
      <span className="goals-phone__hero-meta">
        of {model.currency} {plainAmount(target)} across {active.length} goal{active.length === 1 ? '' : 's'}
      </span>
    </section>
  );
}

function goalByLine(row: GoalRow): string {
  const parts: string[] = [];
  if (row.goal.targetMonth !== undefined) parts.push(`By ${goalMonthLabel(row.goal.targetMonth)}`);
  if (row.account !== undefined) parts.push(row.account.name);
  return parts.length === 0 ? 'No date set' : parts.join(' · ');
}

function monthlyLine(row: GoalRow, currency: string): string {
  const { planning, progress } = row.result;
  if (progress.isComplete) return 'Reached';
  if (planning.isOverdue) return 'Past its date';
  if (planning.requiredMonthlyContribution !== undefined && planning.requiredMonthlyContribution.isPositive()) {
    return `About ${wholeUp(currency, planning.requiredMonthlyContribution)} a month`;
  }
  return 'No date set';
}

function GoalTile({ row, done }: { readonly row: GoalRow; readonly done?: boolean }): ReactElement {
  return (
    <span className={`goals-phone__tile m-tint--${done === true ? 'green' : billTint(row.goal.name)}`} aria-hidden={true}>
      {done === true ? <Check size={20} /> : <Target size={20} />}
    </span>
  );
}

export function PhoneGoalCard({ row, currency, onOpen }: {
  readonly row: GoalRow;
  readonly currency: string;
  readonly onOpen: () => void;
}): ReactElement {
  const pct = percentOf(row);
  const { progress } = row.result;
  return (
    <article className="goals-phone__card" aria-labelledby={`goal-title-${row.goal.id}`}>
      <span className="goals-phone__card-head">
        <GoalTile row={row} />
        <span className="goals-phone__card-text">
          {/* The name is the card's one button; its hit area covers the whole card (board: the card is a link). */}
          <button type="button" className="goals-phone__card-open" onClick={onOpen} aria-label={`Open ${row.goal.name}`}>
            <span className="goals-phone__card-name" id={`goal-title-${row.goal.id}`}>{row.goal.name}</span>
          </button>
          <span className="goals-phone__card-sub">{goalByLine(row)}</span>
        </span>
        <span className="goals-phone__card-pct">{pct}%</span>
      </span>
      <span
        className="goals-phone__bar"
        role="progressbar"
        aria-label={`${row.goal.name} progress`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct}% saved`}
      >
        <span className="goals-phone__bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="goals-phone__card-foot">
        <span>{currency} {progress.saved.isNegative() ? '−' : ''}{plainAmount(progress.saved)} of {plainAmount(row.goal.target)}</span>
        <span className={row.result.planning.isOverdue ? 'goals-phone__warn' : undefined}>{monthlyLine(row, currency)}</span>
      </span>
    </article>
  );
}

function reachedLine(row: GoalRow, currency: string): string {
  const last = [...row.contributions].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const amount = `${currency} ${plainAmount(row.goal.target)}`;
  return last === undefined ? `${amount} reached` : `${amount} reached in ${goalMonthLabel(last.date.slice(0, 7))}`;
}

export function PhoneGoalsList({ model, tab, onTab, onOpen, empty, after }: {
  readonly model: GoalsModel;
  readonly tab: 'active' | 'done';
  readonly onTab: (next: 'active' | 'done') => void;
  readonly onOpen: (goalId: string) => void;
  readonly empty: ReactNode;
  readonly after: ReactNode;
}): ReactElement {
  const active = model.goals.filter((row) => !isDone(row));
  const done = model.goals.filter(isDone);
  return (
    <div className="goals-phone">
      <PhoneGoalsHero model={model} />
      <div role="group" aria-label="Show goals" className="goals-phone__tabs">
        {(['active', 'done'] as const).map((key) => (
          <button key={key} type="button" aria-pressed={tab === key} className="goals-phone__tab m-press" onClick={() => onTab(key)}>
            {key === 'active' ? 'Active' : 'Done'}
          </button>
        ))}
      </div>
      {tab === 'active' ? (
        model.goals.length === 0 ? empty : (
          <section className="goals-list goals-phone__list" aria-label={`Savings goals for ${goalMonthLabel(model.month)}`}>
            {active.length === 0 && <p className="goals-phone__note">Every goal is reached. Start a new one with the plus button.</p>}
            {active.map((row) => (
              <PhoneGoalCard key={row.goal.id} row={row} currency={model.currency} onOpen={() => onOpen(row.goal.id)} />
            ))}
          </section>
        )
      ) : (
        <section className="goals-phone__list" aria-label="Reached goals">
          {done.map((row) => (
            <article key={row.goal.id} className="goals-phone__card goals-phone__card--done" aria-labelledby={`goal-done-${row.goal.id}`}>
              <span className="goals-phone__card-head">
                <GoalTile row={row} done />
                <span className="goals-phone__card-text">
                  <button type="button" className="goals-phone__card-open" onClick={() => onOpen(row.goal.id)} aria-label={`Open ${row.goal.name}`}>
                    <span className="goals-phone__card-name" id={`goal-done-${row.goal.id}`}>{row.goal.name}</span>
                  </button>
                  <span className="goals-phone__card-sub">{reachedLine(row, model.currency)}</span>
                </span>
              </span>
            </article>
          ))}
          <p className="goals-phone__note">Goals you finish move here, so you can look back on them.</p>
        </section>
      )}
      {after}
    </div>
  );
}

/* ---------- One goal ---------- */

function ProgressRing({ pct }: { readonly pct: number }): ReactElement {
  const r = 78;
  const c = 2 * Math.PI * r;
  return (
    <svg className="goals-phone__ring-svg" viewBox="0 0 180 180" width="180" height="180" aria-hidden={true}>
      <defs>
        <linearGradient id="goal-ring-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" style={{ stopColor: 'var(--m-tint-indigo)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--m-accent-strong)' }} />
        </linearGradient>
      </defs>
      <circle cx="90" cy="90" r={r} fill="none" stroke="var(--m-border)" strokeWidth="12" />
      <circle
        cx="90" cy="90" r={r} fill="none" stroke="url(#goal-ring-gradient)" strokeWidth="12" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform="rotate(-90 90 90)"
        className="goals-phone__ring-arc"
      />
    </svg>
  );
}

function detailFacts(row: GoalRow, model: GoalsModel): readonly (readonly [string, string])[] {
  const { planning, progress } = row.result;
  const onTrack = progress.isComplete
    ? 'Reached'
    : planning.isOverdue
      ? 'Past its date'
      : planning.requiredMonthlyContribution !== undefined && planning.requiredMonthlyContribution.isPositive()
        ? `${wholeUp(model.currency, planning.requiredMonthlyContribution)} a month`
        : 'No date set';
  const sorted = [...row.contributions].sort((a, b) => (a.date < b.date ? -1 : 1));
  const first = sorted[0];
  let average = 'Nothing yet';
  if (first !== undefined && progress.saved.isPositive()) {
    const months = monthsBetween(first.date.slice(0, 7), model.month) + 1;
    average = `${wholeUp(model.currency, Money.fromMinorUnits(progress.saved.minorUnits / BigInt(months), model.currency))} a month`;
  }
  return [
    ['To stay on track', onTrack],
    ['Kept in', row.account?.name ?? 'Not set'],
    ['Started', first === undefined ? 'Not yet' : goalMonthLabel(first.date.slice(0, 7))],
    ['Average so far', average],
  ];
}

export function PhoneGoalDetail({ row, model, onAdd, onEditContribution }: {
  readonly row: GoalRow;
  readonly model: GoalsModel;
  readonly onAdd: () => void;
  readonly onEditContribution: (id: string) => void;
}): ReactElement {
  const pct = percentOf(row);
  const { progress, planning } = row.result;
  const cur = model.currency;
  const toGo = progress.isComplete
    ? progress.overfunded.isPositive() ? `Reached, ${cur} ${plainAmount(progress.overfunded)} over` : 'Reached'
    : `${cur} ${plainAmount(progress.remaining)} to go${row.goal.targetMonth !== undefined ? ` by ${goalMonthLabel(row.goal.targetMonth)}` : ''}`;
  const recent = [...row.contributions].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return (
    <div className="goals-phone goals-phone--detail">
      <section className="m-card m-card--hero goals-phone__progress" aria-label="Progress">
        <span className="goals-phone__ring">
          <ProgressRing pct={pct} />
          <span className="goals-phone__ring-text">
            <span className="goals-phone__ring-pct">{pct}%</span>
            <span className="goals-phone__ring-sub">saved</span>
          </span>
        </span>
        <span className="goals-phone__progress-main" data-testid={`goal-figures-${row.goal.id}`}>
          {cur} {progress.saved.isNegative() ? '−' : ''}{plainAmount(progress.saved)} of {plainAmount(row.goal.target)}
        </span>
        <span className="goals-phone__progress-sub" data-testid={`goal-status-${row.goal.id}`}>
          {toGo}{planning.isOverdue && <> · <span className="goals-phone__warn">past its target month</span></>}
        </span>
      </section>

      <section className="goals-phone__facts" aria-label="Details">
        {detailFacts(row, model).map(([label, value]) => (
          <span key={label} className="goals-phone__fact">
            <span className="goals-phone__fact-label">{label}</span>
            <span className="goals-phone__fact-value">{value}</span>
          </span>
        ))}
      </section>

      {row.deadlineWarning !== undefined && (
        <Callout tone="attention" role="status" aria-label={`Deadline warning for ${row.goal.name}`} title="Not enough available for this deadline" />
      )}

      <section className="goals-phone__adds" aria-labelledby="goal-adds-h">
        <h2 id="goal-adds-h" className="goals-phone__h2">Recent additions</h2>
        {recent.length === 0 ? (
          <p className="goals-phone__note">No money added yet.</p>
        ) : (
          <ul className="goals-phone__add-list">
            {recent.map((c) => (
              <li key={c.id}>
                <button type="button" className="goals-phone__add-row m-press" aria-label={`Change ${c.amount.isNegative() ? 'withdrawal' : 'addition'} from ${formatDate(c.date)}`} onClick={() => onEditContribution(c.id)}>
                  <span className="goals-phone__add-text">
                    <span className="goals-phone__add-what">{c.amount.isNegative() ? 'Took money out' : 'Added money'}</span>
                    <span className="goals-phone__add-when">{formatDate(c.date)}</span>
                  </span>
                  <span className={c.amount.isNegative() ? 'goals-phone__add-amt goals-phone__add-amt--out' : 'goals-phone__add-amt'}>
                    {c.amount.isNegative() ? '−' : '+'} {cur} {plainAmount(c.amount)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="goals-phone__footer">
        <button type="button" className="goals-phone__cta m-press" onClick={onAdd}>
          <Plus size={20} aria-hidden={true} />Add money
        </button>
      </div>
    </div>
  );
}

/* ---------- New or edit goal ---------- */

export interface PhoneGoalFormValue {
  readonly id: string | null;
  readonly name: string;
  readonly target: string;
  readonly targetMonth: string;
  readonly accountId: string;
  readonly categoryId: string;
}

function parseAmount(value: string, currency: string): Money | null {
  try {
    return Money.fromDecimalString(value.replace(/,/g, '').trim(), currency);
  } catch {
    return null;
  }
}

export function PhoneGoalForm({ form, model, row, nowMonth, busy, error, formRef, errorRef, onChange, onSubmit }: {
  readonly form: PhoneGoalFormValue;
  readonly model: GoalsModel;
  readonly row: GoalRow | undefined;
  readonly nowMonth: Month;
  readonly busy: boolean;
  readonly error: string | null;
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly errorRef: RefObject<HTMLDivElement | null>;
  readonly onChange: (next: PhoneGoalFormValue) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): ReactElement {
  useFocusFirstFieldOnMount(formRef);
  const set = (patch: Partial<PhoneGoalFormValue>): void => onChange({ ...form, ...patch });
  const field = (key: keyof PhoneGoalFormValue) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>): void => set({ [key]: event.target.value });
  const whens: { label: string; value: string }[] = [3, 6, 12, 24].map((n) => ({
    label: n === 12 ? 'In 1 year' : n === 24 ? 'In 2 years' : `In ${n} months`,
    value: String(shiftMonth(nowMonth, n)),
  }));
  if (form.targetMonth !== '' && !whens.some((w) => w.value === form.targetMonth)) {
    whens.unshift({ label: `By ${goalMonthLabel(form.targetMonth)}`, value: form.targetMonth });
  }
  whens.push({ label: 'No date', value: '' });
  const accounts = model.accounts.filter((a) => !a.archived || a.id === form.accountId);
  const target = parseAmount(form.target, model.currency);
  const saved = row?.result.progress.saved ?? Money.zero(model.currency);
  const remaining = target === null ? null : target.minus(saved);
  const months = form.targetMonth === '' ? 0 : Math.max(1, monthsBetween(String(nowMonth), form.targetMonth));
  let monthly = 'Enter an amount';
  let fit = 'We will work it out as you type.';
  if (target !== null && target.isPositive() && remaining !== null) {
    if (!remaining.isPositive()) {
      monthly = 'Nothing more to save';
      fit = 'What you have saved already covers this amount.';
    } else if (form.targetMonth === '') {
      monthly = 'Pick a date';
      fit = 'Choose when you want it by to see a monthly amount.';
    } else {
      const per = Money.fromMinorUnits((remaining.minorUnits + BigInt(months) - 1n) / BigInt(months), model.currency);
      monthly = `${wholeUp(model.currency, per)} a month`;
      const free = model.availableCapacity;
      fit = per.compareTo(free) > 0
        ? `That is more than the ${model.currency} ${plainAmount(free)} free for goals right now.`
        : `You have ${model.currency} ${plainAmount(free)} free for goals, so this fits.`;
    }
  }
  return (
    <form ref={formRef} className="goals-phone goals-phone__form" aria-label="Goal form" onSubmit={onSubmit} noValidate>
      <TextField id="goal-name" label="What are you saving for?" placeholder="For example, New laptop" value={form.name} onChange={field('name')} autoComplete="off" required />
      <TextField id="goal-target" label={`Amount (${model.currency})`} placeholder="0" value={form.target} onChange={field('target')} inputMode="decimal" autoComplete="off" required />
      <div className="goals-phone__choice">
        <span className="goals-phone__choice-label" id="goal-when-label">By when?</span>
        <div role="group" aria-labelledby="goal-when-label" className="goals-phone__chips">
          {whens.map((w) => (
            <button key={w.label} type="button" aria-pressed={form.targetMonth === w.value} className="goals-phone__tab m-press" onClick={() => set({ targetMonth: w.value })}>{w.label}</button>
          ))}
        </div>
      </div>
      <div className="goals-phone__choice">
        <span className="goals-phone__choice-label" id="goal-account-label">Keep the money in</span>
        <div role="group" aria-labelledby="goal-account-label" className="goals-phone__chips">
          {accounts.map((a) => (
            <button key={a.id} type="button" aria-pressed={form.accountId === a.id} className="goals-phone__tab m-press" onClick={() => set({ accountId: form.accountId === a.id ? '' : a.id })}>{a.name}</button>
          ))}
          <button type="button" aria-pressed={form.accountId === ''} className="goals-phone__tab m-press" onClick={() => set({ accountId: '' })}>Not set</button>
        </div>
      </div>
      <details className="goals-phone__more">
        <summary>More options</summary>
        <TextField id="goal-target-month" label="Target month" type="month" value={form.targetMonth} onChange={field('targetMonth')} />
        <SelectField
          id="goal-category"
          label="Linked budget category"
          options={[{ value: '', label: 'No linked category' }, ...model.categories.map((c) => ({ value: c.id, label: `${c.name}${c.archived ? ' (archived)' : ''}` }))]}
          value={form.categoryId}
          onChange={field('categoryId')}
        />
      </details>
      <section className="m-card m-card--hero goals-phone__plan" aria-live="polite">
        <span className="goals-phone__hero-label">To get there in time, put aside</span>
        <span className="goals-phone__plan-amount">{monthly}</span>
        <span className="goals-phone__hero-meta">{fit}</span>
      </section>
      <div className="goals-phone__footer">
        <button type="submit" className="goals-phone__cta m-press" disabled={busy}>
          {busy ? 'Saving…' : form.id === null ? 'Create goal' : 'Save changes'}
        </button>
        {error !== null && <div ref={errorRef} className="goals-phone__error" role="alert" tabIndex={-1}>{error}</div>}
      </div>
    </form>
  );
}

/* ---------- Add money ---------- */

export interface PhoneContributionValue {
  readonly id: string | null;
  readonly goalId: string;
  readonly date: string;
  readonly amount: string;
}

export function PhoneAddMoney({ form, row, model, busy, error, formRef, errorRef, onChange, onSubmit, onDelete }: {
  readonly form: PhoneContributionValue;
  readonly row: GoalRow;
  readonly model: GoalsModel;
  readonly busy: boolean;
  readonly error: string | null;
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly errorRef: RefObject<HTMLDivElement | null>;
  readonly onChange: (next: PhoneContributionValue) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onDelete: (() => void) | null;
}): ReactElement {
  useFocusFirstFieldOnMount(formRef);
  const [out, setOut] = useState(form.amount.trim().startsWith('-'));
  const shown = form.amount.trim().replace(/^-/, '');
  const write = (value: string, takeOut: boolean): void => {
    const clean = value.replace(/^-/, '');
    onChange({ ...form, amount: takeOut && clean !== '' ? `-${clean}` : clean });
  };
  const cur = model.currency;
  const { progress, planning } = row.result;
  const amount = parseAmount(shown, cur);
  let hint = progress.isComplete ? 'This goal is already reached' : `${cur} ${plainAmount(progress.remaining)} left to reach the goal`;
  let hintWarn = false;
  if (amount !== null && amount.isPositive() && !out && !progress.isComplete) {
    if (amount.compareTo(progress.remaining) >= 0) hint = 'This reaches your goal';
    else hint = `${cur} ${plainAmount(progress.remaining.minus(amount))} left after this`;
  }
  if (amount !== null && out && amount.compareTo(progress.saved) > 0) {
    hint = `That is more than the ${cur} ${plainAmount(progress.saved)} saved`;
    hintWarn = true;
  }
  const chips: { label: string; value: string }[] = [];
  if (!progress.isComplete && planning.requiredMonthlyContribution !== undefined && planning.requiredMonthlyContribution.isPositive()) {
    const monthly = (planning.requiredMonthlyContribution.minorUnits + 99n) / 100n;
    chips.push({ label: `${monthly} · monthly`, value: monthly.toString() });
  }
  if (!progress.isComplete && progress.remaining.isPositive()) {
    chips.push({ label: `${plainAmount(progress.remaining)} · finish it`, value: progress.remaining.toDecimalString() });
  }
  const verb = out ? 'Take out' : 'Add';
  return (
    <form ref={formRef} className="goals-phone goals-phone__money" aria-label={`Contribution for ${row.goal.name}`} onSubmit={onSubmit} noValidate>
      <div role="group" aria-label="Add or take out" className="goals-phone__tabs goals-phone__tabs--center">
        <button type="button" aria-pressed={!out} className="goals-phone__tab m-press" onClick={() => { setOut(false); write(shown, false); }}>Add</button>
        <button type="button" aria-pressed={out} className="goals-phone__tab m-press" onClick={() => { setOut(true); write(shown, true); }}>Take out</button>
      </div>
      <div className="goals-phone__big">
        <label className="goals-phone__big-label" htmlFor={`contribution-amount-${form.goalId}`}>{out ? 'Amount to take out' : 'Amount to add'}</label>
        <span className="goals-phone__big-row">
          <span className="goals-phone__big-cur" aria-hidden={true}>{cur}</span>
          <input
            id={`contribution-amount-${form.goalId}`}
            className="goals-phone__big-input"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={shown}
            aria-describedby={`contribution-hint-${form.goalId}`}
            onChange={(event) => write(event.target.value, out)}
          />
        </span>
        <span id={`contribution-hint-${form.goalId}`} className={hintWarn ? 'goals-phone__big-hint goals-phone__warn' : 'goals-phone__big-hint'} aria-live="polite">{hint}</span>
      </div>
      {!out && chips.length > 0 && (
        <div className="goals-phone__quick">
          {chips.map((chip) => (
            <button key={chip.label} type="button" className="goals-phone__quick-chip m-press" onClick={() => write(chip.value, false)}>{chip.label}</button>
          ))}
        </div>
      )}
      {row.account !== undefined && <span className="goals-phone__from">Kept in {row.account.name}</span>}
      <TextField id={`contribution-date-${form.goalId}`} label="Date" type="date" value={form.date} onChange={(event) => onChange({ ...form, date: event.target.value })} required />
      <div className="goals-phone__footer">
        <button type="submit" className="goals-phone__cta m-press" disabled={busy}>
          {busy ? 'Saving…' : form.id !== null ? 'Save change' : amount !== null && amount.isPositive() ? `${verb} ${cur} ${plainAmount(amount)}` : out ? 'Take money out' : 'Add money'}
        </button>
        {onDelete !== null && (
          <Button variant="ghost" type="button" onClick={onDelete} className="goals-phone__delete">
            <Trash2 size={18} aria-hidden={true} />Delete this {form.amount.trim().startsWith('-') ? 'withdrawal' : 'addition'}
          </Button>
        )}
        {error !== null && <div ref={errorRef} className="goals-phone__error" role="alert" tabIndex={-1}>{error}</div>}
      </div>
    </form>
  );
}

/* ---------- Reached ---------- */

const CONFETTI = [
  [15, 14, 'var(--m-tint-indigo)', 20], [77, 12, 'var(--m-tint-green)', 0], [23, 27, 'var(--m-tint-amber)', 40], [74, 26, 'var(--m-tint-rose)', -30],
  [10, 39, 'var(--m-tint-teal)', 0], [85, 38, 'var(--m-tint-violet)', 15], [44, 9, 'var(--m-tint-amber)', 45], [59, 18, 'var(--m-tint-indigo)', -20],
] as const;

export function PhoneGoalDone({ name, saved, targetMonth, nowMonth, onGoals, onGoal }: {
  readonly name: string;
  readonly saved: string;
  readonly targetMonth: string | undefined;
  readonly nowMonth: Month;
  readonly onGoals: () => void;
  readonly onGoal: () => void;
}): ReactElement {
  const early = targetMonth === undefined ? 0 : monthsBetween(String(nowMonth), targetMonth);
  const words = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const earlyText = early === 0 || targetMonth === undefined
    ? ''
    : `, ${words[early] ?? String(early)} month${early === 1 ? '' : 's'} before ${goalMonthLabel(targetMonth)}`;
  return (
    <div className="goals-phone goals-phone__reached" role="status">
      <div className="goals-phone__burst">
        {CONFETTI.map(([left, top, color, turn], index) => (
          <span key={index} aria-hidden={true} className="goals-phone__confetti" style={{ left: `${left}%`, top: `${top}%`, background: color, transform: `rotate(${turn}deg)`, animationDelay: `${100 + index * 30}ms` }} />
        ))}
        <span className="goals-phone__badge" aria-hidden={true}><Check size={44} /></span>
        <h1 className="goals-phone__reached-title" tabIndex={-1}>{name} reached</h1>
        <p className="goals-phone__reached-text">You saved {saved}{earlyText}.</p>
      </div>
      <div className="goals-phone__footer">
        <button type="button" className="goals-phone__cta m-press" onClick={onGoals}>See my goals</button>
        <Button variant="ghost" type="button" onClick={onGoal}>Open {name}</Button>
      </div>
    </div>
  );
}

/** Edit and Delete for one goal, as the board's right-hand icons. */
export function GoalDetailActions({ name, onEdit, onDelete }: {
  readonly name: string;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}): ReactElement {
  return (
    <>
      <IconButton icon={Pencil} label={`Edit ${name}`} variant="ghost" onClick={onEdit} />
      <IconButton icon={Trash2} label={`Delete ${name}`} variant="ghost" onClick={onDelete} />
    </>
  );
}
