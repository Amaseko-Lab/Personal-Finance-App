import { useState, type ChangeEvent, type FormEvent, type ReactElement } from 'react';
import { month, type Month } from '../../domain/budget/month';
import type { CreateGoalContributionInput, CreateGoalInput, Goal } from '../../domain/goals';
import type { Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import { Badge, Button, EmptyState, ErrorNote, MoneyText, PercentageText, SelectField, Skeleton, TextField, useConfirm, useEditorFocus } from '../../components/ui';
import type { GoalRow, GoalsModel } from './query';
import type { GoalsData } from './useGoals';
import './GoalsPage.css';

interface GoalFormState {
  readonly id: string | null;
  readonly name: string;
  readonly target: string;
  readonly targetMonth: string;
  readonly accountId: string;
  readonly categoryId: string;
}

interface ContributionFormState {
  readonly id: string | null;
  readonly goalId: string;
  readonly date: string;
  readonly amount: string;
}

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function monthLabel(value: Month): string {
  const names = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ] as const;
  const year = value.slice(0, 4);
  const monthIndex = Number(value.slice(5, 7)) - 1;
  return `${names[monthIndex] ?? value} ${year}`;
}

function inputValue(money: Money): string {
  return money.toDecimalString();
}

function optionalValue(value: string): string | undefined {
  return value === '' ? undefined : value;
}

function accountLabel(account: Account): string {
  return `${account.name} · ${account.type}${account.archived ? ' (archived)' : ''}`;
}

function categoryLabel(category: Category): string {
  return `${category.name}${category.archived ? ' (archived)' : ''}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The value is not valid.';
}

function emptyGoalForm(): GoalFormState {
  return { id: null, name: '', target: '', targetMonth: '', accountId: '', categoryId: '' };
}

function editGoalForm(goal: Goal): GoalFormState {
  return {
    id: goal.id,
    name: goal.name,
    target: inputValue(goal.target),
    targetMonth: goal.targetMonth === undefined ? '' : String(goal.targetMonth),
    accountId: goal.accountId ?? '',
    categoryId: goal.categoryId ?? '',
  };
}

function emptyContributionForm(goalId: string): ContributionFormState {
  return { id: null, goalId, date: '', amount: '' };
}

function editContributionForm(row: GoalRow, id: string): ContributionFormState {
  const contribution = row.contributions.find((item) => item.id === id);
  if (contribution === undefined) return emptyContributionForm(row.goal.id);
  return {
    id: contribution.id,
    goalId: contribution.goalId,
    date: contribution.date,
    amount: inputValue(contribution.amount),
  };
}

function GoalEditor({
  form,
  model,
  busy,
  error,
  onChange,
  onSubmit,
  onCancel,
}: {
  readonly form: GoalFormState;
  readonly model: GoalsModel;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onChange: (next: GoalFormState) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onCancel: () => void;
}): ReactElement {
  const headingRef = useEditorFocus<HTMLHeadingElement>();
  const update = (key: keyof GoalFormState) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>): void => {
    onChange({ ...form, [key]: event.target.value });
  };
  const accountOptions = [
    { value: '', label: 'No linked account' },
    ...model.accounts.map((account) => ({ value: account.id, label: accountLabel(account) })),
  ];
  const categoryOptions = [
    { value: '', label: 'No linked category' },
    ...model.categories.map((category) => ({ value: category.id, label: categoryLabel(category) })),
  ];
  return (
    <form className="goals-form" aria-label="Goal form" onSubmit={onSubmit}>
      <div className="goals-form__header">
        <h2 ref={headingRef} tabIndex={-1}>{form.id === null ? 'Create a goal' : 'Edit goal'}</h2>
        <p>Targets and links are planning metadata. Progress comes only from explicit contributions.</p>
      </div>
      <div className="goals-form__grid">
        <TextField id="goal-name" label="Goal name" value={form.name} onChange={update('name')} autoComplete="off" required />
        <TextField
          id="goal-target"
          label="Target amount"
          helper={`Exact ${model.currency} amount; enter a signed-free non-negative target.`}
          value={form.target}
          onChange={update('target')}
          inputMode="decimal"
          autoComplete="off"
          min="0"
          required
        />
        <TextField
          id="goal-target-month"
          label="Target month"
          helper="Optional month deadline."
          type="month"
          value={form.targetMonth}
          onChange={update('targetMonth')}
        />
        <SelectField id="goal-account" label="Linked account" options={accountOptions} value={form.accountId} onChange={update('accountId')} />
        <SelectField id="goal-category" label="Linked budget category" options={categoryOptions} value={form.categoryId} onChange={update('categoryId')} />
      </div>
      {error !== null && <div className="goals-form__error" role="alert">{error}</div>}
      <div className="goals-form__actions">
        <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save goal'}</Button>
        <Button type="button" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function ContributionEditor({
  form,
  model,
  busy,
  error,
  goalName,
  onChange,
  onSubmit,
  onCancel,
}: {
  readonly form: ContributionFormState;
  readonly model: GoalsModel;
  readonly busy: boolean;
  readonly error: string | null;
  readonly goalName: string;
  readonly onChange: (next: ContributionFormState) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onCancel: () => void;
}): ReactElement {
  const formRef = useEditorFocus<HTMLFormElement>();
  const update = (key: keyof ContributionFormState) => (event: ChangeEvent<HTMLInputElement>): void => {
    onChange({ ...form, [key]: event.target.value });
  };
  return (
    <form ref={formRef} tabIndex={-1} className="goals-contribution-form" aria-label={`Contribution for ${goalName}`} onSubmit={onSubmit}>
      <TextField
        id={`contribution-amount-${form.goalId}`}
        label="Contribution amount"
        helper={`Signed ${model.currency}; negative amounts are withdrawals or reallocations.`}
        value={form.amount}
        onChange={update('amount')}
        inputMode="decimal"
        autoComplete="off"
        required
      />
      <TextField
        id={`contribution-date-${form.goalId}`}
        label="Contribution date"
        type="date"
        value={form.date}
        onChange={update('date')}
        required
      />
      {error !== null && <div className="goals-form__error" role="alert">{error}</div>}
      <div className="goals-form__actions">
        <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save contribution'}</Button>
        <Button type="button" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function goalStatus(row: GoalRow): { readonly label: string; readonly tone: 'neutral' | 'positive' | 'negative' | 'attention' } {
  if (row.result.progress.isComplete) return { label: 'Complete', tone: 'positive' };
  if (row.deadlineWarning !== undefined) return { label: 'Deadline needs more capacity', tone: 'negative' };
  if (row.result.planning.isOverdue) return { label: 'Overdue', tone: 'attention' };
  if (row.goal.targetMonth === undefined) return { label: 'No deadline', tone: 'neutral' };
  return { label: 'On track', tone: 'neutral' };
}

function GoalCard({
  row,
  model,
  busy,
  contributionForm,
  formError,
  onEdit,
  onDelete,
  onAddContribution,
  onEditContribution,
  onDeleteContribution,
  onContributionChange,
  onContributionSubmit,
  onContributionCancel,
}: {
  readonly row: GoalRow;
  readonly model: GoalsModel;
  readonly busy: boolean;
  readonly contributionForm: ContributionFormState | null;
  readonly formError: string | null;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
  readonly onAddContribution: () => void;
  readonly onEditContribution: (id: string) => void;
  readonly onDeleteContribution: (id: string) => void;
  readonly onContributionChange: (next: ContributionFormState) => void;
  readonly onContributionSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onContributionCancel: () => void;
}): ReactElement {
  const status = goalStatus(row);
  return (
    <article className="goal-card" aria-labelledby={`goal-title-${row.goal.id}`}>
      <div className="goal-card__header">
        <div>
          <h2 id={`goal-title-${row.goal.id}`}>{row.goal.name}</h2>
          <div className="goal-card__metadata">
            {row.account !== undefined && <span>Account: {row.account.name}</span>}
            {row.category !== undefined && <span>Category: {row.category.name}</span>}
            {row.goal.targetMonth !== undefined && <span>Deadline: {monthLabel(row.goal.targetMonth)}</span>}
          </div>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      <div className="goal-card__progress">
        <div className="goal-card__metric">
          <span>Saved</span>
          <strong><MoneyText value={row.result.progress.saved} sign="signed" /></strong>
        </div>
        <div className="goal-card__metric">
          <span>Target</span>
          <strong><MoneyText value={row.goal.target} /></strong>
        </div>
        <div className="goal-card__metric">
          <span>{row.result.progress.overfunded.isPositive() ? 'Over target' : 'Remaining'}</span>
          <strong>
            <MoneyText
              value={row.result.progress.overfunded.isPositive() ? row.result.progress.overfunded : row.result.progress.remaining}
              tone={row.result.progress.overfunded.isPositive() ? 'positive' : 'neutral'}
            />
          </strong>
        </div>
        <div className="goal-card__metric">
          <span>Progress</span>
          <strong><PercentageText basisPoints={row.result.progress.completionBps} /></strong>
        </div>
      </div>

      {row.result.planning.requiredMonthlyContribution !== undefined && (
        <div className="goal-card__planning">
          <div>
            <span>Required monthly</span>
            <strong><MoneyText value={row.result.planning.requiredMonthlyContribution} /></strong>
          </div>
          <div>
            <span>Suggested from capacity</span>
            <strong><MoneyText value={row.suggestedMonthlyContribution!} /></strong>
          </div>
          <span className="goal-card__planning-note">
            {row.result.planning.monthsRemaining} full month{row.result.planning.monthsRemaining === 1 ? '' : 's'} remaining.
          </span>
        </div>
      )}

      {row.deadlineWarning !== undefined && (
        <div className="goals-warning" role="alert" aria-label={`Deadline warning for ${row.goal.name}`}>
          <strong>Not enough available capacity</strong>
          <span>
            This deadline requires <MoneyText value={row.deadlineWarning.required} /> per month, but current available capacity is <MoneyText value={row.deadlineWarning.capacity} />.
            The exact requirement and contribution history are unchanged.
          </span>
        </div>
      )}

      <div className="goal-card__actions">
        <Button size="sm" onClick={onEdit}>Edit {row.goal.name}</Button>
        <Button size="sm" onClick={onAddContribution}>Add contribution to {row.goal.name}</Button>
        <Button size="sm" variant="destructive" onClick={onDelete}>Delete {row.goal.name}</Button>
      </div>

      <section className="goal-card__contributions" aria-labelledby={`contributions-title-${row.goal.id}`}>
        <div className="goal-card__section-heading">
          <h3 id={`contributions-title-${row.goal.id}`}>Contribution history</h3>
          <span>Planning allocations · not automatically linked to ledger transactions</span>
        </div>
        {row.contributions.length === 0 ? (
          <p className="goal-card__empty">No contributions yet</p>
        ) : (
          <ul className="goal-card__history">
            {row.contributions.map((contribution) => (
              <li key={contribution.id}>
                <span>{contribution.date}</span>
                <MoneyText value={contribution.amount} sign="signed" />
                <span className="goal-card__history-actions">
                  <Button size="sm" onClick={() => onEditContribution(contribution.id)} aria-label={`Edit contribution from ${contribution.date}`}>Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => onDeleteContribution(contribution.id)} aria-label={`Delete contribution from ${contribution.date}`}>Delete</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {contributionForm !== null && (
          <ContributionEditor
            form={contributionForm}
            model={model}
            busy={busy}
            error={formError}
            goalName={row.goal.name}
            onChange={onContributionChange}
            onSubmit={onContributionSubmit}
            onCancel={onContributionCancel}
          />
        )}
      </section>
    </article>
  );
}

function Summary({ model }: { readonly model: GoalsModel }): ReactElement {
  const signedTone = model.availableToBudget.isNegative() ? 'negative' : 'positive';
  return (
    <section className="goals-summary" aria-labelledby="available-heading">
      <div className="goals-summary__lead">
        <span id="available-heading">Available to budget</span>
        <strong><MoneyText value={model.availableToBudget} sign="signed" tone={signedTone} testId="available-to-budget" /></strong>
        <span>Uncontracted after this month’s budget envelopes and explicit goal allocations.</span>
      </div>
      {model.availableToBudget.isNegative() && (
        <div className="goals-summary__warning" role="status">
          <strong>Reservations exceed cleared liquid funds.</strong>
          <span>
            Existing budget and goal reservations are greater than the currently available cleared liquid funds. Signed availability remains visible; available capacity is zero for additional-allocation guidance.
          </span>
        </div>
      )}
      <div className="goals-summary__metric">
        <span>Available capacity</span>
        <strong><MoneyText value={model.availableCapacity} /></strong>
        <small>Guidance never hides a negative signed value.</small>
      </div>
      <div className="goals-summary__metric">
        <span>Cleared liquid balances</span>
        <strong><MoneyText value={model.liquidCleared} /></strong>
        <small>Checking, savings, and cash; active accounts only.</small>
      </div>
      <div className="goals-summary__metric">
        <span>Budget remaining</span>
        <strong><MoneyText value={model.budgetRemaining} sign="signed" /></strong>
        <small>Selected month, including signed overspend.</small>
      </div>
      <div className="goals-summary__metric">
        <span>Goal allocations</span>
        <strong><MoneyText value={model.allocatedToGoals} sign="signed" /></strong>
        <small>Signed explicit contribution totals.</small>
      </div>
      <details className="goals-summary__details">
        <summary>How availability is calculated</summary>
        <p>liquid cleared balances − budget remaining − signed goal allocations = available to budget.</p>
        <p>Pending, archived, credit/liability, and investment balances are not counted as liquid planning capacity. Goal metadata does not fabricate ledger transactions.</p>
      </details>
    </section>
  );
}

function MonthControl({ data }: { readonly data: GoalsData }): ReactElement {
  const selectMonth = (event: ChangeEvent<HTMLInputElement>): void => {
    if (event.target.value === '') return;
    try {
      data.gotoMonth(month(event.target.value));
    } catch {
      // The native month input already constrains the value; leave the current month on invalid input.
    }
  };
  return (
    <div className="goals-month-control" aria-label="Goals month controls">
      <Button size="sm" aria-label="Previous month" onClick={data.gotoPreviousMonth}>‹</Button>
      <strong>{monthLabel(data.selected)}</strong>
      <Button size="sm" aria-label="Next month" onClick={data.gotoNextMonth}>›</Button>
      <label className="goals-month-control__label" htmlFor="goals-month">Jump to month</label>
      <input id="goals-month" className="meridian-input" type="month" value={String(data.selected)} onChange={selectMonth} />
    </div>
  );
}

export function GoalsPage({ data }: { readonly data: GoalsData }): ReactElement {
  const [goalForm, setGoalForm] = useState<GoalFormState | null>(null);
  const [contributionForm, setContributionForm] = useState<ContributionFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [busy, setBusy] = useState(false);

  const model = data.model;
  const submitGoal = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (goalForm === null || model === null) return;
    setFormError(null);
    if (goalForm.name.trim() === '') {
      setFormError('Enter a goal name.');
      return;
    }
    let target: Money;
    try {
      target = Money.fromDecimalString(goalForm.target, model.currency);
    } catch (error) {
      setFormError(errorMessage(error));
      return;
    }
    const targetMonth = optionalValue(goalForm.targetMonth);
    const accountId = optionalValue(goalForm.accountId);
    const categoryId = optionalValue(goalForm.categoryId);
    if (target.isNegative()) {
      setFormError('Target amount cannot be negative.');
      return;
    }
    const input: CreateGoalInput = {
      id: goalForm.id ?? newId('goal'),
      name: goalForm.name.trim(),
      target,
      ...(targetMonth === undefined ? {} : { targetMonth }),
      ...(accountId === undefined ? {} : { accountId }),
      ...(categoryId === undefined ? {} : { categoryId }),
    };
    setBusy(true);
    const saved = await data.saveGoal(input);
    setBusy(false);
    if (saved) {
      setGoalForm(null);
      setFormError(null);
    }
  };

  const submitContribution = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (contributionForm === null || model === null) return;
    setFormError(null);
    let amount: Money;
    try {
      amount = Money.fromDecimalString(contributionForm.amount, model.currency);
    } catch (error) {
      setFormError(errorMessage(error));
      return;
    }
    const input: CreateGoalContributionInput = {
      id: contributionForm.id ?? newId('contribution'),
      goalId: contributionForm.goalId,
      date: contributionForm.date,
      amount,
    };
    setBusy(true);
    const saved = await data.saveContribution(input);
    setBusy(false);
    if (saved) {
      setContributionForm(null);
      setFormError(null);
    }
  };

  const removeGoal = async (row: GoalRow): Promise<void> => {
    const confirmed = await confirm({
      title: `Delete '${row.goal.name}'?`,
      description: 'The goal and its contribution history are removed. Ledger transactions are not affected. This cannot be undone.',
      confirmLabel: 'Delete goal',
    });
    if (!confirmed) return;
    setBusy(true);
    const deleted = await data.deleteGoal(row.goal.id);
    setBusy(false);
    if (deleted) {
      if (goalForm?.id === row.goal.id) setGoalForm(null);
      if (contributionForm?.goalId === row.goal.id) setContributionForm(null);
    }
  };

  const removeContribution = async (row: GoalRow, id: string): Promise<void> => {
    const confirmed = await confirm({
      title: 'Delete this contribution?',
      description: `The contribution is removed from '${row.goal.name}'. Ledger transactions are not affected. This cannot be undone.`,
      confirmLabel: 'Delete contribution',
    });
    if (!confirmed) return;
    setBusy(true);
    const deleted = await data.deleteContribution(id);
    setBusy(false);
    if (deleted && contributionForm?.id === id) setContributionForm(null);
  };

  return (
    <div className="goals-page">
      {confirmDialog}
      <header className="goals-page__header">
        <div>
          <p className="eyebrow">Planning</p>
          <h1>Goals</h1>
          <p className="goals-page__intro">Track explicit savings allocations without turning planning metadata into ledger history.</p>
        </div>
        <div className="goals-page__header-actions">
          <MonthControl data={data} />
          <Button variant="primary" onClick={() => { setGoalForm(emptyGoalForm()); setFormError(null); }}>New goal</Button>
        </div>
      </header>

      {data.writeError !== null && <ErrorNote title="We couldn't save that change" detail={data.writeError} />}

      {data.error !== null ? (
        <ErrorNote title="We couldn't load your goals" detail={`${data.error.message} Reload the page to try again.`} />
      ) : data.loading || model === null ? (
        <section className="goals-loading" aria-busy="true" aria-live="polite">
          <Skeleton width="32%" height={22} />
          <Skeleton width="100%" height={110} />
          <Skeleton width="100%" height={190} />
        </section>
      ) : (
        <>
          <Summary model={model} />
          {goalForm !== null && (
            <GoalEditor
              key={goalForm.id ?? 'new'}
              form={goalForm}
              model={model}
              busy={busy}
              error={formError}
              onChange={setGoalForm}
              onSubmit={submitGoal}
              onCancel={() => { setGoalForm(null); setFormError(null); }}
            />
          )}
          {model.goals.length === 0 ? (
            <EmptyState
              title="No savings goals yet"
              guidance="Create a target, then record signed contributions or withdrawals to keep progress auditable."
              action={<Button variant="secondary" onClick={() => { setGoalForm(emptyGoalForm()); setFormError(null); }}>Create your first goal</Button>}
            />
          ) : (
            <section className="goals-list" aria-label={`Savings goals for ${monthLabel(model.month)}`}>
              {model.goals.map((row) => (
                <GoalCard
                  key={row.goal.id}
                  row={row}
                  model={model}
                  busy={busy}
                  contributionForm={contributionForm?.goalId === row.goal.id ? contributionForm : null}
                  formError={contributionForm?.goalId === row.goal.id ? formError : null}
                  onEdit={() => { setGoalForm(editGoalForm(row.goal)); setContributionForm(null); setFormError(null); }}
                  onDelete={() => void removeGoal(row)}
                  onAddContribution={() => { setContributionForm(emptyContributionForm(row.goal.id)); setGoalForm(null); setFormError(null); }}
                  onEditContribution={(id) => { setContributionForm(editContributionForm(row, id)); setGoalForm(null); setFormError(null); }}
                  onDeleteContribution={(id) => void removeContribution(row, id)}
                  onContributionChange={setContributionForm}
                  onContributionSubmit={submitContribution}
                  onContributionCancel={() => { setContributionForm(null); setFormError(null); }}
                />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
