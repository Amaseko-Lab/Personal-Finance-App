import { useState, useMemo, useEffect, useRef, useId, type FormEvent, type ReactElement } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Ellipsis, X } from 'lucide-react';
import { Money } from '../../domain/money/money';
import { ROLLOVER_POLICIES, type RolloverPolicy } from '../../domain/budget/rollover-policy';
import { previousMonth } from '../../domain/budget/month';
import type { BudgetRow } from './query';
import { formatMonthLabel } from './month-label';
import { DateText } from '../format/DateText';
import { formatMonth } from '../format/dates';
import { basisPointsText } from '../../viz/format';
import { budgetTone } from '../overview/DashboardSections';
import { useIsPhone } from '../shell/useIsPhone';
import { ActionButton, MoreFigures } from '../phone-ui/PhoneUi';
import { categorySpendingTransactions } from './spending-query';
import { coverAmount } from './commands';
import type { BudgetData } from './useBudget';
import {
  Badge,
  CategoryChip,
  Button,
  Callout,
  IconButton,
  InfoTip,
  EmptyState,
  ErrorNote,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  Drawer,
  Meter,
  MoneyText,
  Readout,
  ReadoutRow,
  Skeleton,
  Table,
  TBody,
  TD,
  TFoot,
  TH,
  THead,
  TR,
  TextField,
  formatMoney,
  useToast,
} from '../../components/ui';
import './BudgetPage.css';

const POLICY_LABELS: Readonly<Record<RolloverPolicy, string>> = {
  none: 'Start fresh',
  surplus_only: 'Keep what’s left',
  full: 'Keep what’s left or over',
};

/** What each policy carries into next month, as `rollover-policy.ts` defines it. */
const POLICY_HINTS: Readonly<Record<RolloverPolicy, string>> = {
  none: 'Next month starts at zero.',
  surplus_only: 'Unspent money carries into next month.',
  full: 'Unspent money or overspending carries into next month.',
};

/** At most this many overspent categories get their own callout. */
const MAX_COVER_CALLOUTS = 3;

/** Old ledgers may reference a category without a saved name. */
function displayRow(row: BudgetRow): BudgetRow {
  if (row.name !== row.categoryId) return row;
  return {
    ...row,
    name: row.name.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
  };
}

/** Per-category inline editor: exact assigned amount. */
function RowEditor({
  row,
  currency,
  error,
  onSave,
}: {
  readonly row: BudgetRow;
  readonly currency: string;
  readonly error: string | undefined;
  readonly onSave: (assigned: string, rollover: RolloverPolicy) => Promise<boolean>;
}): ReactElement {
  const [amount, setAmount] = useState(row.assignment?.assigned.toDecimalString() ?? '');
  const [validation, setValidation] = useState<string | null>(null);
  const pendingAmount = useRef<string | null>(null);
  const errorId = useId();
  const fieldError = validation ?? error;

  // The state above is seeded once, so follow the persisted assignment: Clear
  // (or any reload that changes it) resets the fields. No remount, so focus stays.
  const persistedAmount = row.assignment?.assigned.toDecimalString() ?? '';
  useEffect(() => {
    setAmount(persistedAmount);
    setValidation(null);
  }, [persistedAmount]);

  const submit = (): void => {
    const trimmed = amount.trim();
    if (trimmed === '' || trimmed === persistedAmount || trimmed === pendingAmount.current) return;
    try {
      const parsed = Money.fromDecimalString(trimmed, currency);
      if (parsed.minorUnits < 0n) {
        setValidation('Assignments cannot be negative.');
        return;
      }
      setValidation(null);
      pendingAmount.current = trimmed;
      void onSave(trimmed, row.rollover).finally(() => {
        if (pendingAmount.current === trimmed) pendingAmount.current = null;
      });
    } catch {
      setValidation('Enter an exact amount like 120.00 (no symbols).');
    }
  };

  return (
    <TD numeric={false} className="meridian-budget__editor" data-budget-cell="assignment">
      <div className="meridian-budget__editor-row">
        <input
          aria-label={`Assigned for ${row.name}`}
          className="meridian-input meridian-budget__amount"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(event) => setAmount(event.currentTarget.value)}
          onBlur={submit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
          aria-invalid={fieldError !== undefined || undefined}
          aria-describedby={fieldError !== undefined ? errorId : undefined}
        />
      </div>
      {fieldError !== undefined && (
        <div id={errorId} className="meridian-field__error meridian-budget__write-error" role="alert">
          {fieldError}
        </div>
      )}
    </TD>
  );
}

function RowMenu({ row, onPolicy, onClear }: {
  readonly row: BudgetRow;
  readonly onPolicy: (policy: RolloverPolicy) => void;
  readonly onClear: () => void;
}): ReactElement {
  const trigger = useRef<HTMLButtonElement>(null);
  const cleared = useRef(false);
  const triggerLabel = `Unspent money for ${row.name}: ${POLICY_LABELS[row.rollover]}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={trigger} variant="ghost" size="sm" aria-label={triggerLabel}>
          {POLICY_LABELS[row.rollover]}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={`Unspent money for ${row.name}`} onCloseAutoFocus={(event) => {
        if (!cleared.current) return;
        event.preventDefault();
        cleared.current = false;
        trigger.current?.closest('tr')?.querySelector('input')?.focus();
      }}>
        {ROLLOVER_POLICIES.map((policy) => (
          <DropdownMenuItem key={policy} onSelect={() => onPolicy(policy)}>
            {POLICY_LABELS[policy]}
          </DropdownMenuItem>
        ))}
        {row.assignment !== undefined && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => { cleared.current = true; onClear(); }}>
            Clear assignment
          </DropdownMenuItem>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Phone row (issue 146): one tap target that reads like Monarch's two-figure
 * list and opens the edit sheet, as YNAB, Copilot and Goodbudget do on phones.
 */
function PhoneRow({ row, onOpen }: { readonly row: BudgetRow; readonly onOpen: () => void }): ReactElement {
  const unset = row.assignment === undefined && row.available.isZero() && row.spent.isZero();
  return (
    <li>
      <button type="button" className="meridian-budget__row" aria-haspopup="dialog" onClick={onOpen}>
        <span className="meridian-budget__row-head">
          <span className="meridian-budget__category"><CategoryChip categoryId={row.categoryId} name={row.name} /></span>
          {row.archived && <Badge tone="neutral">archived</Badge>}
          <StatusBadge row={row} phone={true} />
          <ChevronRight size={18} aria-hidden={true} className="meridian-budget__row-chevron" />
        </span>
        {/* Keeps the name and figures apart in the button's accessible name. */}
        {' '}
        {unset ? <span className="meridian-budget__row-figures">No budget yet</span> : <>
          {/* The figures below say what the bar shows; a bar inside a button would be read twice. */}
          {row.usedBp !== null && (
            <span aria-hidden={true}>
              <Meter label={`${row.name} budget used`} valueBp={row.usedBp} valueText={`${basisPointsText(row.usedBp)} used`} tone={budgetTone(row)} />
            </span>
          )}
          <span className="meridian-budget__row-figures">
            <MoneyText value={row.remaining.abs()} tone={row.isOverspent ? 'attention' : 'neutral'} /> {row.isOverspent ? 'over' : 'left'}
            {row.available.isPositive() && <> of <MoneyText value={row.available} /></>}
          </span>
        </>}
      </button>
    </li>
  );
}

/** The phone edit sheet: one amount, last month's figures as quick fills, and the month-end choice. */
function BudgetSheet({ row, currency, monthName, previousName, error, onSave, onClear, spending }: {
  readonly row: BudgetRow;
  readonly currency: string;
  readonly monthName: string;
  readonly previousName: string;
  readonly error: string | undefined;
  readonly onSave: (assigned: Money, rollover: RolloverPolicy) => Promise<boolean>;
  readonly onClear: () => void;
  readonly spending: ReturnType<typeof categorySpendingTransactions>;
}): ReactElement {
  const [amount, setAmount] = useState(row.assignment?.assigned.toDecimalString() ?? '');
  const [policy, setPolicy] = useState<RolloverPolicy>(row.rollover);
  const [validation, setValidation] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fieldError = validation ?? error;
  const fills = [
    row.previousAssigned !== undefined && { label: `Same as ${previousName}`, value: row.previousAssigned },
    row.previousSpent?.isPositive() === true && { label: `Spent in ${previousName}`, value: row.previousSpent },
  ].filter((fill) => fill !== false);

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (saving) return;
    let assigned: Money;
    try {
      assigned = Money.fromDecimalString(amount.trim(), currency);
    } catch {
      setValidation('Enter an exact amount like 120.00 (no symbols).');
      return;
    }
    if (assigned.isNegative()) {
      setValidation('A budget can’t be negative.');
      return;
    }
    setValidation(null);
    setSaving(true);
    try {
      await onSave(assigned, policy);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="meridian-budget__sheet" onSubmit={(event) => void save(event)} noValidate>
      <TextField
        label={`Budget for ${monthName}`}
        prefix={currency}
        inputMode="decimal"
        autoComplete="off"
        value={amount}
        onChange={(event) => setAmount(event.currentTarget.value)}
        validation={fieldError === undefined ? 'default' : 'invalid'}
        error={fieldError}
      />
      {fills.length > 0 && (
        <div className="meridian-budget__fills">
          {fills.map((fill) => (
            <Button key={fill.label} variant="secondary" size="sm" onClick={() => { setAmount(fill.value.toDecimalString()); setValidation(null); }}>
              {fill.label}: <MoneyText value={fill.value} />
            </Button>
          ))}
        </div>
      )}
      <div className="meridian-budget__sheet-facts">
        <details>
          <summary>{row.spent.isNegative() ? 'Refunded' : 'Spent'} in {monthName}: <MoneyText value={row.spentMagnitude} /></summary>
          <SpendingList contributions={spending} phone={true} />
        </details>
        {!row.carryIn.isZero() && (
          <span>Carried in from {previousName}: <MoneyText value={row.carryIn} sign="signed" /></span>
        )}
      </div>
      <fieldset className="meridian-budget__policy">
        <legend>When {monthName} ends</legend>
        {ROLLOVER_POLICIES.map((option) => (
          <label key={option}>
            <input type="radio" name="rollover" checked={policy === option} onChange={() => setPolicy(option)} />
            <span>{POLICY_LABELS[option]} <small>{POLICY_HINTS[option]}</small></span>
          </label>
        ))}
      </fieldset>
      <div className="meridian-budget__sheet-actions">
        {row.assignment !== undefined && <Button variant="ghost" onClick={onClear}>Clear budget</Button>}
        <Button type="submit" variant="primary" disabled={saving}>Save</Button>
      </div>
    </form>
  );
}

export function BudgetPage({ data }: { readonly data: BudgetData }): ReactElement {
  const {
    selected,
    model,
    loading,
    error,
    writeError,
    drillCategoryId,
    setAssignment,
    clearAssignment,
    coverOverspend,
    copyPreviousMonth,
    openDrill,
    closeDrill,
  } = data;
  const toast = useToast();
  const phone = useIsPhone();
  // Menu actions must follow a blur save, including its authoritative reload.
  const pendingAssignments = useRef(new Map<string, { amount: Money; saved: Promise<boolean> }>());
  // Phone sheet: the row stays set while the sheet animates closed.
  const [editId, setEditId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const rows = useMemo(() => model?.rows.map(displayRow) ?? [], [model]);
  const drillRow = useMemo(
    () => rows.find((row) => row.categoryId === drillCategoryId) ?? null,
    [rows, drillCategoryId],
  );
  const drillContributions = useMemo(
    () =>
      drillRow === null || model === null
        ? null
        : categorySpendingTransactions(model.transactions, drillRow.categoryId, selected),
    [drillRow, model, selected],
  );

  if (error !== null) {
    return <ErrorNote title="We couldn't load your budget" detail={`${error.message} Reload the page to try again.`} />;
  }

  // Render rows only for the month that is actually selected. While the reload
  // for a newly-chosen month is in flight (or the very first load is pending),
  // `model` is either null or still the previous month — showing those rows
  // under the new month's heading would be a stale-month mismatch. Money values
  // are never wrong (the model is internally consistent); this only prevents
  // displaying the previous month's table during the transition.
  if (model === null || model.month !== selected) {
    if (loading) {
      return (
        <div aria-busy="true" className="meridian-budget__loading">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="meridian-budget__loading-row">
              <Skeleton width="40%" height={16} />
              <Skeleton width="20%" height={16} />
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className="meridian-store-state" aria-busy="true" aria-live="polite">
        Loading…
      </div>
    );
  }

  if (model.rows.length === 0) {
    return (
      <EmptyState
        title={phone ? 'Add categories to start.' : 'No budget categories yet'}
        {...(phone ? {} : { guidance: 'Budgets are set per category. Add your categories in Settings, then come back here to give each one a monthly amount.' })}
        action={<Link to="/settings/categories">{phone ? 'Add categories' : 'Add categories in Settings'}</Link>}
      />
    );
  }

  // Presentation totals only: sum the authoritative row results, without
  // reimplementing the budget equations or converting Money to numbers.
  const assigned = model.rows.reduce((sum, row) => sum.plus(row.assigned), Money.zero(model.currency));
  const carryIn = model.rows.reduce((sum, row) => sum.plus(row.carryIn), Money.zero(model.currency));
  const spent = model.rows.reduce((sum, row) => sum.plus(row.spent), Money.zero(model.currency));
  const remaining = model.rows.reduce((sum, row) => sum.plus(row.remaining), Money.zero(model.currency));
  const ready = model.readyToAssign;
  const remainingTone = remaining.isNegative() ? 'negative' : remaining.isPositive() ? 'positive' : 'muted';
  // Largest overspend first; covering needs something ready to assign.
  const overspent = ready.isPositive()
    ? rows.filter((row) => row.isOverspent).sort((a, b) => (a.overspent.isLessThan(b.overspent) ? -1 : b.overspent.isLessThan(a.overspent) ? 1 : 0))
    : [];
  const previousLabel = formatMonth(previousMonth(selected)).split(' ')[0]!;

  const cover = async (row: BudgetRow): Promise<void> => {
    const result = await coverOverspend(row.categoryId);
    if (result === null) return;
    toast.show({
      message: `${row.name} raised to ${formatMoney(result.assigned)}.`,
      action: { label: 'Undo', onAction: () => void result.undo() },
    });
  };

  const copy = async (): Promise<void> => {
    const result = await copyPreviousMonth();
    if (result === null) return;
    toast.show({
      message: `Copied ${result.count} ${result.count === 1 ? 'amount' : 'amounts'} from ${previousLabel}.`,
      action: { label: 'Undo', onAction: () => void result.undo() },
    });
  };

  const assignedReadout = <Readout label="Assigned" value={<MoneyText value={assigned} mutedZero />} />;
  const carryReadout = <Readout label="Carry in" value={<MoneyText value={carryIn} sign={carryIn.isZero() ? 'auto' : 'signed'} mutedZero />} />;
  const spentReadout = <Readout label="Spent" value={<>{spent.isNegative() && 'Refunded '}<MoneyText value={spent.abs()} mutedZero /></>} />;
  const leftReadout = <Readout label="Left to spend" value={<MoneyText value={remaining} sign={remaining.isZero() ? 'auto' : 'signed'} tone={remainingTone} />} />;
  const readyNote = 'Cleared cash not yet set aside for budgets or goals.';
  const readyReadout = (
    <Readout
      label="Ready to assign"
      value={
        <span className={ready.isNegative() ? undefined : 'meridian-budget__ready'}>
          <MoneyText value={ready} sign={ready.isZero() ? 'auto' : 'signed'} tone={ready.isNegative() ? 'negative' : 'neutral'} testId="ready-to-assign" />
        </span>
      }
      note={phone ? <InfoTip label="Ready to assign">{readyNote}</InfoTip> : readyNote}
    />
  );
  const copyLabel = `Copy ${previousLabel}`;
  const editRow = rows.find((row) => row.categoryId === editId) ?? null;

  return (
    <section className="meridian-budget" aria-label={`Budget for ${formatMonthLabel(selected)}`}>
      {phone ? (
        <>
          <ReadoutRow minWidth="9rem" testId="budget-summary">
            {leftReadout}
            {readyReadout}
          </ReadoutRow>
          <div className="meridian-budget__phone-bar">
            <MoreFigures className="meridian-budget__more">
              <ReadoutRow minWidth="9rem" testId="budget-summary-more">
                {assignedReadout}
                {carryReadout}
                {spentReadout}
              </ReadoutRow>
            </MoreFigures>
            {model.copyable.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton icon={Ellipsis} label="More budget actions" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" aria-label="More budget actions">
                  <DropdownMenuItem onSelect={() => void copy()}>{copyLabel}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </>
      ) : (
        <ReadoutRow minWidth="9rem" testId="budget-summary">
          {assignedReadout}
          {carryReadout}
          {spentReadout}
          {leftReadout}
          {readyReadout}
        </ReadoutRow>
      )}

      {overspent.slice(0, MAX_COVER_CALLOUTS).map((row) => {
        const amount = coverAmount(row.overspent, ready);
        const over = row.overspent.abs();
        return (
          <Callout
            key={row.categoryId}
            tone="negative"
            role="status"
            testId={`cover-${row.categoryId}`}
            title={<>{row.name} is <MoneyText value={over} /> over</>}
          >
            <Button variant="secondary" size="sm" onClick={() => void cover(row)}>
              {amount.isLessThan(over)
                ? `Cover ${formatMoney(amount)} of ${formatMoney(over)}`
                : phone ? `Cover ${formatMoney(over)}` : `Cover ${formatMoney(over)} from Ready to assign`}
            </Button>
          </Callout>
        );
      })}
      {overspent.length > MAX_COVER_CALLOUTS && (
        <p className="meridian-budget__more-over">
          and {overspent.length - MAX_COVER_CALLOUTS} more over budget
        </p>
      )}

      {!phone && model.copyable.length > 0 && (
        <div className="meridian-budget__toolbar">
          <Button variant="secondary" size="sm" onClick={() => void copy()}>
            {copyLabel}
          </Button>
        </div>
      )}

      {phone ? (
        <ul className="meridian-budget__list" aria-label="Categories">
          {rows.map((row) => (
            <PhoneRow key={row.categoryId} row={row} onOpen={() => { setEditId(row.categoryId); setSheetOpen(true); }} />
          ))}
        </ul>
      ) : <Table>
        <THead>
          <TR>
            <TH>Category</TH>
            <TH>Assigned</TH>
            <TH numeric>Carry in</TH>
            <TH numeric>Spent</TH>
            <TH numeric>Left</TH>
            <TH>Used</TH>
            <TH>Unspent money</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((row) => {
            const assignmentKey = `${model.month}:${row.categoryId}`;
            const rowError =
              writeError?.categoryId === row.categoryId ? writeError.message : undefined;
            return (
              <TR key={row.categoryId}>
                <TD data-budget-cell="category">
                  <span className="meridian-budget__category"><CategoryChip categoryId={row.categoryId} name={row.name} /></span>
                  {row.archived && <Badge tone="neutral">archived</Badge>}
                  <span className="meridian-budget__compact-remainder">
                    <MoneyText value={row.remaining.abs()} tone={row.isOverspent ? 'attention' : 'neutral'} /> {row.isOverspent ? 'over' : 'left'}
                  </span>
                </TD>
                <RowEditor
                  row={row}
                  currency={model.currency}
                  error={rowError}
                  onSave={(amount, rollover) => {
                    const assigned = Money.fromDecimalString(amount, model.currency);
                    const saved = setAssignment(row.categoryId, assigned, rollover);
                    const pending = { amount: assigned, saved };
                    pendingAssignments.current.set(assignmentKey, pending);
                    return saved.finally(() => {
                      if (pendingAssignments.current.get(assignmentKey) === pending) pendingAssignments.current.delete(assignmentKey);
                    });
                  }}
                />
                <TD numeric data-budget-cell="carry">
                  <MoneyText value={row.carryIn} align="right" sign={row.carryIn.isZero() ? 'auto' : 'signed'} mutedZero />
                </TD>
                <TD numeric data-budget-cell="spent">
                  <button
                    type="button"
                    className="meridian-budget__drill"
                    aria-label={`View ${row.spentMagnitude.toDecimalString()} ${row.spent.isNegative() ? 'refunded to' : 'spent on'} ${row.name}`}
                    onClick={() => openDrill(row.categoryId)}
                  >
                    {row.spent.isNegative() && 'Refunded '}
                    <MoneyText value={row.spentMagnitude} align="right" mutedZero />
                  </button>
                </TD>
                <TD numeric data-budget-cell="remaining">
                  <MoneyText
                    value={row.remaining}
                    align="right"
                    sign={row.remaining.isZero() ? 'auto' : 'signed'}
                    tone={row.isOverspent ? 'negative' : row.remaining.isPositive() ? 'positive' : 'muted'}
                  />
                </TD>
                <TD data-budget-cell="used">
                  {row.usedBp === null && row.spent.isZero() && row.assignment === undefined
                    ? <span className="meridian-budget__unused">—</span>
                    : <div className="meridian-budget__used">
                    {row.usedBp !== null && (
                      <>
                        <Meter
                          label={`${row.name} budget used`}
                          valueBp={row.usedBp}
                          valueText={`${basisPointsText(row.usedBp)} used`}
                          tone={budgetTone(row)}
                        />
                        <span className="meridian-budget__used-text num">{basisPointsText(row.usedBp)}</span>
                      </>
                    )}
                    <span data-budget-remainder style={{ color: row.isOverspent ? 'var(--c-attention)' : undefined }}>
                      <MoneyText value={row.remaining.abs()} tone={row.isOverspent ? 'attention' : 'neutral'} />{' '}
                      {row.isOverspent ? 'over' : 'left'}
                    </span>
                    <StatusBadge row={row} phone={false} />
                  </div>}
                </TD>
                <TD data-budget-cell="rollover">
                  <RowMenu row={row} onPolicy={(policy) => {
                    const pending = pendingAssignments.current.get(assignmentKey);
                    void (async () => {
                      if (pending !== undefined && !await pending.saved) return;
                      await setAssignment(row.categoryId, pending?.amount ?? row.assigned, policy);
                    })();
                  }} onClear={() => {
                    const pending = pendingAssignments.current.get(assignmentKey);
                    void (async () => {
                      if (pending !== undefined) await pending.saved;
                      await clearAssignment(row.categoryId);
                    })();
                  }} />
                </TD>
              </TR>
            );
          })}
        </TBody>
        <TFoot>
          <TR>
            <TD data-budget-cell="category">Total</TD>
            <TD numeric data-budget-cell="assignment">
              <MoneyText value={assigned} align="right" mutedZero />
            </TD>
            <TD numeric data-budget-cell="carry">
              <MoneyText value={carryIn} align="right" sign={carryIn.isZero() ? 'auto' : 'signed'} mutedZero />
            </TD>
            <TD numeric data-budget-cell="spent">
              {spent.isNegative() && 'Refunded '}
              <MoneyText value={spent.abs()} align="right" mutedZero />
            </TD>
            <TD numeric data-budget-cell="remaining">
              <MoneyText value={remaining} align="right" sign={remaining.isZero() ? 'auto' : 'signed'} tone={remainingTone} />
            </TD>
            <TD data-budget-cell="used" />
            <TD data-budget-cell="rollover" />
          </TR>
        </TFoot>
      </Table>}

      {phone && (
        <Drawer open={sheetOpen && editRow !== null} onOpenChange={setSheetOpen} title={editRow?.name ?? 'Budget'} description={formatMonthLabel(selected)}>
          {editRow !== null && (
            <BudgetSheet
              row={editRow}
              currency={model.currency}
              monthName={formatMonth(selected).split(' ')[0]!}
              previousName={previousLabel}
              error={writeError?.categoryId === editRow.categoryId ? writeError.message : undefined}
              onSave={async (amount, policy) => {
                const saved = await setAssignment(editRow.categoryId, amount, policy);
                if (saved) setSheetOpen(false);
                return saved;
              }}
              onClear={() => void clearAssignment(editRow.categoryId).then((cleared) => { if (cleared) setSheetOpen(false); })}
              spending={categorySpendingTransactions(model.transactions, editRow.categoryId, selected)}
            />
          )}
        </Drawer>
      )}

      {drillRow !== null && model !== null && (
        <div className="meridian-budget__drill-panel" aria-label={`Transactions behind ${drillRow.name} for ${formatMonthLabel(selected)}`}>
          <div className="meridian-budget__drill-head">
            <div>
              <strong>{drillRow.name}</strong>{!phone && <> · spending and refunds in {formatMonthLabel(selected)}</>}
            </div>
            <ActionButton icon={X} label="Close" variant="ghost" size="sm" onClick={closeDrill} />
          </div>
          <SpendingList contributions={drillContributions} phone={phone} />
        </div>
      )}
    </section>
  );
}

/** The cleared charges and refunds that add up to a category's Spent figure. */
function SpendingList({ contributions, phone }: {
  readonly contributions: ReturnType<typeof categorySpendingTransactions> | null;
  readonly phone: boolean;
}): ReactElement {
  if (contributions === null || contributions.length === 0) {
    return <p className="meridian-budget__drill-empty">{phone ? 'No cleared expenses.' : 'No cleared expenses produced this amount.'}</p>;
  }
  return (
    <>
      {!phone && <p>Charges add to spending; refunds subtract. These amounts add up to the Spent value.</p>}
      <ul className="meridian-budget__drill-list">
        {contributions.map((contribution) => (
          <li key={contribution.transaction.id} className="meridian-budget__drill-item">
            <DateText value={String(contribution.transaction.date)} />
            <span className="meridian-budget__drill-memo">
              {contribution.transaction.memo ?? 'Untitled'}
            </span>
            <MoneyText
              value={contribution.netSpending}
              align="right"
              sign="signed"
              tone={contribution.netSpending.isNegative() ? 'positive' : contribution.netSpending.isPositive() ? 'negative' : 'muted'}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

/** On a phone only "carried deficit" says something the row's own figures do not. */
function StatusBadge({ row, phone }: { readonly row: BudgetRow; readonly phone: boolean }): ReactElement | null {
  if (row.assignment === undefined && row.spent.isZero()) return null;
  if (row.isOverspent) return phone ? null : <Badge tone="negative">overspent</Badge>;
  if (row.remaining.isZero() && !row.spent.isZero()) return phone ? null : <Badge tone="info">exhausted</Badge>;
  if (row.carryIn.isNegative()) return <Badge tone="attention">carried deficit</Badge>;
  if (phone) return null;
  if (row.spent.isZero() && row.assignment !== undefined) return <Badge tone="info">no spending</Badge>;
  if (row.usedBp !== null && row.usedBp >= 9000n && row.usedBp < 10000n) return <Badge tone="attention">nearly used</Badge>;
  return <Badge tone="positive">available</Badge>;
}
