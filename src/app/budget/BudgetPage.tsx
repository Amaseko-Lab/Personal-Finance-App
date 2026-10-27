import { useState, useMemo, useEffect, useRef, useId, type ReactElement } from 'react';
import { Link } from 'react-router';
import { Money } from '../../domain/money/money';
import { ROLLOVER_POLICIES, type RolloverPolicy } from '../../domain/budget/rollover-policy';
import { previousMonth } from '../../domain/budget/month';
import type { BudgetRow } from './query';
import { formatMonthLabel } from './month-label';
import { DateText } from '../format/DateText';
import { formatMonth } from '../format/dates';
import { basisPointsText } from '../../viz/format';
import { categoryColor } from '../../viz/category-colors';
import { budgetTone } from '../overview/DashboardSections';
import { categorySpendingTransactions } from './spending-query';
import { coverAmount } from './commands';
import type { BudgetData } from './useBudget';
import {
  Badge,
  Button,
  Callout,
  EmptyState,
  ErrorNote,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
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
  formatMoney,
  useToast,
} from '../../components/ui';
import './BudgetPage.css';

const POLICY_LABELS: Readonly<Record<RolloverPolicy, string>> = {
  none: 'Release it',
  surplus_only: 'Keep what’s left',
  full: 'Keep what’s left or over',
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
  busy,
  error,
  onSave,
  onClear,
}: {
  readonly row: BudgetRow;
  readonly currency: string;
  readonly busy: boolean;
  readonly error: string | undefined;
  readonly onSave: (assigned: string, rollover: RolloverPolicy) => void;
  readonly onClear: () => void;
}): ReactElement {
  const [amount, setAmount] = useState(row.assignment?.assigned.toDecimalString() ?? '');
  const [validation, setValidation] = useState<string | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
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
    if (trimmed === '') return;
    try {
      const parsed = Money.fromDecimalString(trimmed, currency);
      if (parsed.minorUnits < 0n) {
        setValidation('Assignments cannot be negative.');
        return;
      }
      setValidation(null);
      onSave(trimmed, row.rollover);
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
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
          aria-invalid={fieldError !== undefined || undefined}
          aria-describedby={fieldError !== undefined ? errorId : undefined}
        />
        <Button ref={saveRef} variant="secondary" size="sm" disabled={busy} onClick={submit}>
          Save
        </Button>
        {row.assignment !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              // This button unmounts once the assignment is gone; keep focus in the row.
              saveRef.current?.focus();
              onClear();
            }}
            aria-label={`Clear assignment for ${row.name}`}
          >
            Clear
          </Button>
        )}
      </div>
      {fieldError !== undefined && (
        <div id={errorId} className="meridian-field__error meridian-budget__write-error" role="alert">
          {fieldError}
        </div>
      )}
    </TD>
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
        title="No budget categories yet"
        guidance="Budgets are set per category. Add your categories in Settings, then come back here to give each one a monthly amount."
        action={<Link to="/settings/categories">Add categories in Settings</Link>}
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

  return (
    <section className="meridian-budget" aria-label={`Budget for ${formatMonthLabel(selected)}`}>
      <ReadoutRow minWidth="9rem" testId="budget-summary">
        <Readout label="Assigned" value={<MoneyText value={assigned} mutedZero />} />
        <Readout label="Carry in" value={<MoneyText value={carryIn} sign="signed" mutedZero />} />
        <Readout label="Spent" value={<>{spent.isNegative() && 'Refunded '}<MoneyText value={spent.abs()} mutedZero /></>} />
        <Readout label="Left to spend" value={<MoneyText value={remaining} sign="signed" tone={remainingTone} />} />
        <Readout
          label="Ready to assign"
          value={
            <span className={ready.isNegative() ? undefined : 'meridian-budget__ready'}>
              <MoneyText value={ready} sign="signed" tone={ready.isNegative() ? 'negative' : 'neutral'} testId="ready-to-assign" />
            </span>
          }
          note="Cleared cash not yet set aside for budgets or goals."
        />
      </ReadoutRow>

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
                : `Cover ${formatMoney(over)} from Ready to assign`}
            </Button>
          </Callout>
        );
      })}
      {overspent.length > MAX_COVER_CALLOUTS && (
        <p className="meridian-budget__more-over">
          and {overspent.length - MAX_COVER_CALLOUTS} more over budget
        </p>
      )}

      {model.copyable.length > 0 && (
        <div className="meridian-budget__toolbar">
          <Button variant="secondary" size="sm" onClick={() => void copy()}>
            Copy {previousLabel}
          </Button>
        </div>
      )}

      <Table>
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
            const rowError =
              writeError?.categoryId === row.categoryId ? writeError.message : undefined;
            return (
              <TR key={row.categoryId}>
                <TD data-budget-cell="category">
                  <span className="meridian-budget__swatch" data-category-swatch={row.categoryId} aria-hidden="true" style={{ backgroundColor: categoryColor(row.categoryId) }} />
                  <span className="meridian-budget__category">{row.name}</span>
                  {row.archived && <Badge tone="neutral">archived</Badge>}
                </TD>
                <RowEditor
                  row={row}
                  currency={model.currency}
                  busy={false}
                  error={rowError}
                  onSave={(amount, rollover) => {
                    void setAssignment(row.categoryId, Money.fromDecimalString(amount, model.currency), rollover);
                  }}
                  onClear={() => {
                    void clearAssignment(row.categoryId);
                  }}
                />
                <TD numeric data-budget-cell="carry">
                  <MoneyText value={row.carryIn} align="right" sign="signed" mutedZero />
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
                    sign="signed"
                    tone={row.isOverspent ? 'negative' : row.remaining.isPositive() ? 'positive' : 'muted'}
                  />
                </TD>
                <TD data-budget-cell="used">
                  <div className="meridian-budget__used">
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
                    <StatusBadge row={row} />
                  </div>
                </TD>
                <TD data-budget-cell="rollover">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" aria-label={`Unspent money for ${row.name}: ${POLICY_LABELS[row.rollover]}`}>
                        {POLICY_LABELS[row.rollover]}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" aria-label={`Unspent money for ${row.name}`}>
                      {ROLLOVER_POLICIES.map((policy) => (
                        <DropdownMenuItem key={policy} onSelect={() => {
                          void setAssignment(row.categoryId, row.assigned, policy);
                        }}>
                          {POLICY_LABELS[policy]}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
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
              <MoneyText value={carryIn} align="right" sign="signed" mutedZero />
            </TD>
            <TD numeric data-budget-cell="spent">
              {spent.isNegative() && 'Refunded '}
              <MoneyText value={spent.abs()} align="right" mutedZero />
            </TD>
            <TD numeric data-budget-cell="remaining">
              <MoneyText value={remaining} align="right" sign="signed" tone={remainingTone} />
            </TD>
            <TD data-budget-cell="used" />
            <TD data-budget-cell="rollover" />
          </TR>
        </TFoot>
      </Table>

      {drillRow !== null && model !== null && (
        <div className="meridian-budget__drill-panel" aria-label={`Transactions behind ${drillRow.name} for ${formatMonthLabel(selected)}`}>
          <div className="meridian-budget__drill-head">
            <div>
              <strong>{drillRow.name}</strong> · spending and refunds in {formatMonthLabel(selected)}
            </div>
            <Button variant="ghost" size="sm" onClick={closeDrill}>
              Close
            </Button>
          </div>
          {drillContributions === null || drillContributions.length === 0 ? (
            <p className="meridian-budget__drill-empty">No cleared expenses produced this amount.</p>
          ) : (
            <>
              <p>Charges add to spending; refunds subtract. These amounts add up to the Spent value.</p>
              <ul className="meridian-budget__drill-list">
                {drillContributions.map((contribution) => (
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
          )}
        </div>
      )}
    </section>
  );
}

function StatusBadge({ row }: { readonly row: BudgetRow }): ReactElement | null {
  if (row.assignment === undefined && row.spent.isZero()) return null;
  if (row.isOverspent) return <Badge tone="negative">overspent</Badge>;
  if (row.remaining.isZero() && !row.spent.isZero()) return <Badge tone="info">exhausted</Badge>;
  if (row.carryIn.isNegative()) return <Badge tone="attention">carried deficit</Badge>;
  if (row.spent.isZero() && row.assignment !== undefined) return <Badge tone="info">no spending</Badge>;
  return <Badge tone="positive">available</Badge>;
}
