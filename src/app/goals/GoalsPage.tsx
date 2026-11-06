import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type FormEvent, type ReactElement, type RefObject } from 'react';
import type { Month } from '../../domain/budget/month';
import type { CreateGoalContributionInput, CreateGoalInput, Goal } from '../../domain/goals';
import type { Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import {
  Badge,
  Button,
  Callout,
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  MoneyText,
  Meter,
  MonthNav,
  PercentageText,
  Readout,
  ReadoutRow,
  SelectField,
  Skeleton,
  TextField,
  useFocusFirstFieldOnMount,
  useFocusInvalidOnFailure,
  useReturnFocus,
} from '../../components/ui';
import type { GoalRow, GoalsModel } from './query';
import type { GoalsData } from './useGoals';
import { accountTypeLabel } from '../format/account-types';
import { DateText } from '../format/DateText';
import { formatDate } from '../format/dates';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import { ActionButton, MoreFigures } from '../phone-ui/PhoneUi';
import { basisPointsText } from '../../viz/format';
import '../calculation-details.css';
import './GoalsPage.css';

interface GoalFormState {
  readonly id: string | null;
  readonly name: string;
  readonly target: string;
  readonly targetMonth: string;
  readonly accountId: string;
  readonly categoryId: string;
}

/** A deletion awaiting confirmation: a goal, or one of its contributions. */
interface PendingDelete {
  readonly row: GoalRow;
  readonly contributionId?: string;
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
  return `${account.name} · ${accountTypeLabel(account.type)}${account.archived ? ' (archived)' : ''}`;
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

/** Refs the page uses to focus a form's first field on open and its error after a failed submit. */
interface FormFocusRefs {
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly errorRef: RefObject<HTMLDivElement | null>;
}

function GoalEditor({
  form,
  model,
  busy,
  error,
  focus,
  onChange,
  onSubmit,
  onCancel,
}: {
  readonly form: GoalFormState;
  readonly model: GoalsModel;
  readonly busy: boolean;
  readonly error: string | null;
  readonly focus: FormFocusRefs;
  readonly onChange: (next: GoalFormState) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onCancel: () => void;
}): ReactElement {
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
  // Opening the editor moves focus to its first field (it is keyed per target).
  const phone = useIsPhone();
  useFocusFirstFieldOnMount(focus.formRef);
  return (
    <form ref={focus.formRef} className="goals-form" aria-label="Goal form" onSubmit={onSubmit}>
      <div className="goals-form__header">
        <h2>{form.id === null ? 'Create a goal' : 'Edit goal'}</h2>
        {!phone && <p>Linking an account or category is for your reference. Progress counts only the contributions you record.</p>}
      </div>
      <div className="goals-form__grid">
        <TextField id="goal-name" label="Goal name" value={form.name} onChange={update('name')} autoComplete="off" required />
        <TextField
          id="goal-target"
          label="Target amount"
          {...(phone ? {} : { helper: `Amount in ${model.currency}, zero or more.` })}
          value={form.target}
          onChange={update('target')}
          inputMode="decimal"
          autoComplete="off"
          min="0"
          required
        />
        <TextField
          id="goal-target-month"
          label={phone ? 'Target month (optional)' : 'Target month'}
          {...(phone ? {} : { helper: 'Optional month deadline.' })}
          type="month"
          value={form.targetMonth}
          onChange={update('targetMonth')}
        />
        <SelectField id="goal-account" label="Linked account" options={accountOptions} value={form.accountId} onChange={update('accountId')} />
        <SelectField id="goal-category" label="Linked budget category" options={categoryOptions} value={form.categoryId} onChange={update('categoryId')} />
      </div>
      {error !== null && <div ref={focus.errorRef} className="goals-form__error" role="alert" tabIndex={-1}>{error}</div>}
      <div className="goals-form__actions">
        <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save goal'}</Button>
        <ActionButton icon={X} label="Cancel" type="button" onClick={onCancel} />
      </div>
    </form>
  );
}

function ContributionEditor({
  form,
  model,
  busy,
  error,
  focus,
  goalName,
  onChange,
  onSubmit,
  onCancel,
}: {
  readonly form: ContributionFormState;
  readonly model: GoalsModel;
  readonly busy: boolean;
  readonly error: string | null;
  readonly focus: FormFocusRefs;
  readonly goalName: string;
  readonly onChange: (next: ContributionFormState) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onCancel: () => void;
}): ReactElement {
  const update = (key: keyof ContributionFormState) => (event: ChangeEvent<HTMLInputElement>): void => {
    onChange({ ...form, [key]: event.target.value });
  };
  const phone = useIsPhone();
  useFocusFirstFieldOnMount(focus.formRef);
  return (
    <form ref={focus.formRef} className="goals-contribution-form" aria-label={`Contribution for ${goalName}`} onSubmit={onSubmit}>
      <TextField
        id={`contribution-amount-${form.goalId}`}
        label="Contribution amount"
        helper={phone ? 'Negative takes money out.' : `Amount in ${model.currency}. Use a negative amount to record money taken back out.`}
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
      {error !== null && <div ref={focus.errorRef} className="goals-form__error" role="alert" tabIndex={-1}>{error}</div>}
      <div className="goals-form__actions">
        <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save contribution'}</Button>
        <ActionButton icon={X} label="Cancel" type="button" onClick={onCancel} />
      </div>
    </form>
  );
}

function goalStatus(row: GoalRow): { readonly label: string; readonly tone: 'neutral' | 'positive' | 'negative' | 'attention' } {
  if (row.result.progress.isComplete) return { label: 'Complete', tone: 'positive' };
  if (row.deadlineWarning !== undefined) return { label: 'Deadline at risk', tone: 'negative' };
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
  contributionFocus,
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
  readonly contributionFocus: FormFocusRefs;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
  readonly onAddContribution: () => void;
  readonly onEditContribution: (id: string) => void;
  readonly onDeleteContribution: (id: string) => void;
  readonly onContributionChange: (next: ContributionFormState) => void;
  readonly onContributionSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onContributionCancel: () => void;
}): ReactElement {
  const phone = useIsPhone();
  const status = goalStatus(row);
  const showBadge = !phone || ['Complete', 'Deadline at risk', 'Overdue'].includes(status.label);
  const months = row.result.planning.monthsRemaining;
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
        {showBadge && <Badge tone={status.tone}>{status.label}</Badge>}
      </div>

      <ReadoutRow minWidth="7rem">
        <Readout label="Saved" value={<MoneyText value={row.result.progress.saved} sign="signed" />} />
        <Readout label="Target" value={<MoneyText value={row.goal.target} />} />
        <Readout
          label={row.result.progress.overfunded.isPositive() ? 'Over target' : 'Remaining'}
          value={
            <MoneyText
              value={row.result.progress.overfunded.isPositive() ? row.result.progress.overfunded : row.result.progress.remaining}
              tone={row.result.progress.overfunded.isPositive() ? 'positive' : 'neutral'}
            />
          }
        />
        {!phone && <Readout label="Progress" value={<PercentageText basisPoints={row.result.progress.completionBps} />} />}
      </ReadoutRow>

      <Meter
        label={`${row.goal.name} progress`}
        valueBp={row.result.progress.completionBps}
        valueText={`${basisPointsText(BigInt(row.result.progress.completionBps))} saved`}
      />

      {row.result.planning.requiredMonthlyContribution !== undefined && (
        phone ? (
          <p className="goal-card__planning-note">
            Needs <MoneyText value={row.result.planning.requiredMonthlyContribution} />/mo · {months} month{months === 1 ? '' : 's'}
          </p>
        ) : (
          <div className="goal-card__planning">
            <ReadoutRow minWidth="9rem">
              <Readout label="Required monthly" value={<MoneyText value={row.result.planning.requiredMonthlyContribution} />} />
              <Readout label="Suggested monthly" value={<MoneyText value={row.suggestedMonthlyContribution!} />} />
            </ReadoutRow>
            <span className="goal-card__planning-note">
              {months} full month{months === 1 ? '' : 's'} remaining.
            </span>
          </div>
        )
      )}

      {row.deadlineWarning !== undefined && (
        <Callout
          tone="attention"
          role="status"
          aria-label={`Deadline warning for ${row.goal.name}`}
          title="Not enough available for this deadline"
        >
          {!phone && <>Meeting this deadline takes <MoneyText value={row.deadlineWarning.required} /> a month, but only <MoneyText value={row.deadlineWarning.capacity} /> is available for goals right now.</>}
        </Callout>
      )}

      <div className="goal-card__actions">
        <ActionButton icon={Pencil} label={`Edit ${row.goal.name}`} size="sm" onClick={onEdit} />
        <ActionButton icon={Plus} word="Add" label={`Add contribution to ${row.goal.name}`} size="sm" onClick={onAddContribution} />
        <ActionButton icon={Trash2} label={`Delete ${row.goal.name}`} size="sm" variant="ghost" onClick={onDelete} />
      </div>

      <section className="goal-card__contributions" aria-labelledby={`contributions-title-${row.goal.id}`}>
        <div className="goal-card__section-heading">
          <h3 id={`contributions-title-${row.goal.id}`}>Contribution history</h3>
          {!phone && <span>Money you set aside for this goal. Recording a contribution does not add a transaction.</span>}
        </div>
        {row.contributions.length === 0 ? (
          <p className="goal-card__empty">No contributions yet</p>
        ) : (
          <ul className="goal-card__history">
            {row.contributions.map((contribution) => (
              <li key={contribution.id}>
                <DateText value={contribution.date} />
                <MoneyText value={contribution.amount} sign="signed" />
                <span className="goal-card__history-actions">
                  <ActionButton icon={Pencil} label={`Edit contribution from ${formatDate(contribution.date)}`} size="sm" onClick={() => onEditContribution(contribution.id)}>Edit</ActionButton>
                  <ActionButton icon={Trash2} label={`Delete contribution from ${formatDate(contribution.date)}`} size="sm" variant="ghost" onClick={() => onDeleteContribution(contribution.id)}>Delete</ActionButton>
                </span>
              </li>
            ))}
          </ul>
        )}
        {contributionForm !== null && (
          <ContributionEditor
            key={contributionForm.id ?? 'new'}
            form={contributionForm}
            model={model}
            busy={busy}
            error={formError}
            focus={contributionFocus}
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
  const phone = useIsPhone();
  const signedTone = model.availableToBudget.isNegative() ? 'negative' : 'positive';
  const available = (
    <Readout
      label={<span id="available-heading">Available to budget</span>}
      value={<MoneyText value={model.availableToBudget} sign="signed" tone={signedTone} testId="available-to-budget" />}
    />
  );
  const forGoals = <Readout label="Available for goals" value={<MoneyText value={model.availableCapacity} />} />;
  const liquid = <Readout label="Cleared checking, savings and cash" value={<MoneyText value={model.liquidCleared} />} />;
  const budgetLeft = <Readout label="Budget remaining" value={<MoneyText value={model.budgetRemaining} sign="signed" />} />;
  const saved = <Readout label="Saved for goals" value={<MoneyText value={model.allocatedToGoals} sign="signed" />} />;
  return (
    <section className="goals-summary" aria-labelledby="available-heading">
      {phone ? (
        <>
          <ReadoutRow minWidth="11rem">{available}{forGoals}</ReadoutRow>
          <MoreFigures>
            <ReadoutRow minWidth="11rem">{liquid}{budgetLeft}{saved}</ReadoutRow>
          </MoreFigures>
        </>
      ) : (
        <ReadoutRow minWidth="11rem">{available}{forGoals}{liquid}{budgetLeft}{saved}</ReadoutRow>
      )}
      {model.availableToBudget.isNegative() &&
        (model.liquidCleared.isNegative() ? (
          <Callout tone="negative" role="status" title="Your cleared cash is below zero.">
            {!phone && 'Your cleared money in checking, savings and cash adds up to less than zero, so nothing is available for goals until that changes.'}
          </Callout>
        ) : (
          <Callout tone="negative" role="status" title="More is set aside than you have.">
            {!phone && 'Your budget and goals have set aside more than the cleared money in checking, savings and cash, so nothing is available for goals until that changes.'}
          </Callout>
        ))}
      <details className="goals-summary__details calculation-details">
        <summary>How availability is calculated</summary>
        {!phone && <ul>
          <li><strong>Available to budget:</strong> Cleared money in checking, savings and cash that is not yet set aside for this month’s budget or your goals.</li>
          <li><strong>Available for goals:</strong> Available to budget, or zero when that is negative. Goal suggestions use this.</li>
          <li><strong>Cleared checking, savings and cash:</strong> Active accounts only.</li>
          <li><strong>Budget remaining:</strong> Left in the selected month’s budget; overspending makes it negative.</li>
          <li><strong>Saved for goals:</strong> All recorded contributions, less withdrawals.</li>
        </ul>}
        <p>Cleared checking, savings and cash − budget left − saved for goals = available to budget.</p>
        {!phone && <p>Pending transactions, archived accounts, credit cards, loans and other debts, and investments are not counted. Goals never create transactions.</p>}
      </details>
    </section>
  );
}

export function GoalsPage({ data }: { readonly data: GoalsData }): ReactElement {
  const phone = useIsPhone();
  const [goalForm, setGoalForm] = useState<GoalFormState | null>(null);
  const [contributionForm, setContributionForm] = useState<ContributionFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);
  const deleteStatusRef = useRef<HTMLParagraphElement>(null);
  // Set by a confirmed deletion: the control that opened the dialog is gone.
  const deletedRef = useRef(false);
  const newGoalRef = useRef<HTMLButtonElement>(null);
  const goalFocus = { formRef: useRef<HTMLFormElement>(null), errorRef: useRef<HTMLDivElement>(null) };
  const contributionFocus = { formRef: useRef<HTMLFormElement>(null), errorRef: useRef<HTMLDivElement>(null) };
  const goalFailed = useFocusInvalidOnFailure(goalFocus.formRef, goalFocus.errorRef);
  const contributionFailed = useFocusInvalidOnFailure(contributionFocus.formRef, contributionFocus.errorRef);
  const goalEditorReturn = useReturnFocus();
  const contributionEditorReturn = useReturnFocus();

  const model = data.model;

  const openGoalForm = (next: GoalFormState): void => {
    goalEditorReturn.capture();
    setGoalForm(next);
    setFormError(null);
  };
  const closeGoalForm = (): void => {
    setGoalForm(null);
    setFormError(null);
    goalEditorReturn.restore(() => newGoalRef.current);
  };
  const openContributionForm = (next: ContributionFormState): void => {
    contributionEditorReturn.capture();
    setContributionForm(next);
    setGoalForm(null);
    setFormError(null);
  };
  const closeContributionForm = (): void => {
    setContributionForm(null);
    setFormError(null);
    contributionEditorReturn.restore();
  };

  const submitGoal = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (goalForm === null || model === null) return;
    setFormError(null);
    if (goalForm.name.trim() === '') {
      setFormError('Enter a goal name.');
      goalFailed();
      return;
    }
    let target: Money;
    try {
      target = Money.fromDecimalString(goalForm.target, model.currency);
    } catch (error) {
      setFormError(errorMessage(error));
      goalFailed();
      return;
    }
    const targetMonth = optionalValue(goalForm.targetMonth);
    const accountId = optionalValue(goalForm.accountId);
    const categoryId = optionalValue(goalForm.categoryId);
    if (target.isNegative()) {
      setFormError('Target amount cannot be negative.');
      goalFailed();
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
    if (saved) closeGoalForm();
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
      contributionFailed();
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
    if (saved) closeContributionForm();
  };

  /** Open the confirmation; nothing is deleted from this click alone. */
  const requestDelete = (pending: PendingDelete): void => {
    setDeleteFailed(false);
    setDeleteStatus(null);
    setPendingDelete(pending);
  };

  /** The confirmed deletion: the existing command, run once. */
  const confirmDelete = async (): Promise<void> => {
    const pending = pendingDelete;
    if (pending === null) return;
    setBusy(true);
    setDeleteFailed(false);
    const { row } = pending;
    const deleted = pending.contributionId === undefined
      ? await data.deleteGoal(row.goal.id)
      : await data.deleteContribution(pending.contributionId);
    setBusy(false);
    if (!deleted) {
      setDeleteFailed(true);
      return;
    }
    if (pending.contributionId === undefined) {
      if (goalForm?.id === row.goal.id) setGoalForm(null);
      if (contributionForm?.goalId === row.goal.id) setContributionForm(null);
      setDeleteStatus(`Deleted goal “${row.goal.name}”.`);
    } else {
      if (contributionForm?.id === pending.contributionId) setContributionForm(null);
      setDeleteStatus(`Deleted a contribution from “${row.goal.name}”.`);
    }
    deletedRef.current = true;
    setPendingDelete(null);
  };

  const pendingContribution = pendingDelete?.contributionId === undefined
    ? undefined
    : pendingDelete.row.contributions.find((c) => c.id === pendingDelete.contributionId);

  return (
    <>
      <PageHeader
        title="Goals"
        {...(phone ? {} : { description: 'Set savings targets and record what you put toward them. Goals don’t change your transactions.' })}
        actions={
          <>
            <MonthNav
              id="goals-month"
              label="Goals month controls"
              value={String(data.selected)}
              display={monthLabel(data.selected)}
              onPrevious={data.gotoPreviousMonth}
              onNext={data.gotoNextMonth}
              onSelect={data.gotoMonth}
            />
            <ActionButton ref={newGoalRef} icon={Plus} label="New goal" variant="primary" onClick={() => openGoalForm(emptyGoalForm())} />
          </>
        }
      />
      <div className="goals-page">

      {data.writeError !== null && <ErrorNote title="We couldn't save that change" detail={data.writeError} />}
      {deleteStatus !== null && (
        <p ref={deleteStatusRef} role="status" tabIndex={-1}>{deleteStatus}</p>
      )}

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
          {model.goals.length > 0 && <Summary model={model} />}
          {goalForm !== null && (
            <GoalEditor
              key={goalForm.id ?? 'new'}
              form={goalForm}
              model={model}
              busy={busy}
              error={formError}
              focus={goalFocus}
              onChange={setGoalForm}
              onSubmit={submitGoal}
              onCancel={closeGoalForm}
            />
          )}
          {model.goals.length === 0 ? (
            <EmptyState
              title="No savings goals yet"
              guidance="Create a target, then record each contribution or withdrawal to track your progress."
              action={<Button variant="secondary" onClick={() => openGoalForm(emptyGoalForm())}>Create your first goal</Button>}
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
                  contributionFocus={contributionFocus}
                  onEdit={() => { setContributionForm(null); openGoalForm(editGoalForm(row.goal)); }}
                  onDelete={() => requestDelete({ row })}
                  onAddContribution={() => openContributionForm(emptyContributionForm(row.goal.id))}
                  onEditContribution={(id) => openContributionForm(editContributionForm(row, id))}
                  onDeleteContribution={(id) => requestDelete({ row, contributionId: id })}
                  onContributionChange={setContributionForm}
                  onContributionSubmit={submitContribution}
                  onContributionCancel={closeContributionForm}
                />
              ))}
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete === null
          ? ''
          : pendingDelete.contributionId === undefined
            ? `Delete '${pendingDelete.row.goal.name}' and its contribution history?`
            : `Delete this contribution from '${pendingDelete.row.goal.name}'?`}
        confirmLabel={pendingDelete?.contributionId === undefined ? 'Delete goal' : 'Delete contribution'}
        busy={busy}
        error={deleteFailed ? data.writeError ?? 'The change was not saved.' : null}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
        finalFocus={() => {
          const target = deletedRef.current ? deleteStatusRef.current : null;
          deletedRef.current = false;
          return target;
        }}
      >
        {pendingDelete !== null && (pendingDelete.contributionId === undefined ? (
          <p>
            <strong>“{pendingDelete.row.goal.name}”</strong> and its {pendingDelete.row.contributions.length}{' '}
            recorded contribution{pendingDelete.row.contributions.length === 1 ? '' : 's'} are deleted.{!phone && ' Your transactions are not changed.'}
          </p>
        ) : (
          <p>
            {pendingContribution !== undefined && (
              <><MoneyText value={pendingContribution.amount} sign="signed" /> on <DateText value={pendingContribution.date} />. </>
            )}
            {!phone && 'Your transactions are not changed.'}
          </p>
        ))}
      </ConfirmDialog>
      </div>
    </>
  );
}
