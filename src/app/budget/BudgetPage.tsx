import { useState, useMemo, useEffect, useRef, useId, type ReactElement } from 'react';
import { Link } from 'react-router';
import { Money } from '../../domain/money/money';
import { ROLLOVER_POLICIES, type RolloverPolicy } from '../../domain/budget/rollover-policy';
import type { BudgetRow } from './query';
import { formatMonthLabel } from './month-label';
import { DateText } from '../format/DateText';
import { categorySpendingTransactions } from './spending-query';
import type { BudgetData } from './useBudget';
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  MoneyText,
  Readout,
  ReadoutRow,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '../../components/ui';
import './BudgetPage.css';

const POLICY_LABELS: Readonly<Record<RolloverPolicy, string>> = {
  none: 'No rollover',
  surplus_only: 'Surplus only',
  full: 'Full',
};

/** Old ledgers may reference a category without a saved name. */
function displayRow(row: BudgetRow): BudgetRow {
  if (row.name !== row.categoryId) return row;
  return {
    ...row,
    name: row.name.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
  };
}

/** Per-category inline editor: amount (exact decimal) + rollover policy. */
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
  const [rollover, setRollover] = useState<RolloverPolicy>(row.rollover);
  const [validation, setValidation] = useState<string | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const fieldError = validation ?? error;

  // The state above is seeded once, so follow the persisted assignment: Clear
  // (or any reload that changes it) resets the fields. No remount, so focus stays.
  const persistedAmount = row.assignment?.assigned.toDecimalString() ?? '';
  useEffect(() => {
    setAmount(persistedAmount);
    setRollover(row.rollover);
    setValidation(null);
  }, [persistedAmount, row.rollover]);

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
      onSave(trimmed, rollover);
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
        <select
          aria-label={`Rollover for ${row.name}`}
          className="meridian-input meridian-select meridian-budget__rollover"
          value={rollover}
          onChange={(event) => setRollover(event.currentTarget.value as RolloverPolicy)}
        >
          {ROLLOVER_POLICIES.map((policy) => (
            <option key={policy} value={policy}>{POLICY_LABELS[policy]}</option>
          ))}
        </select>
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
    openDrill,
    closeDrill,
  } = data;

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
        action={<Link to="/settings">Add categories in Settings</Link>}
      />
    );
  }

  // Presentation totals only: sum the authoritative row results, without
  // reimplementing the budget equations or converting Money to numbers.
  const assigned = model.rows.reduce((sum, row) => sum.plus(row.assigned), Money.zero(model.currency));
  const carryIn = model.rows.reduce((sum, row) => sum.plus(row.carryIn), Money.zero(model.currency));
  const spent = model.rows.reduce((sum, row) => sum.plus(row.spent), Money.zero(model.currency));
  const remaining = model.rows.reduce((sum, row) => sum.plus(row.remaining), Money.zero(model.currency));

  return (
    <section className="meridian-budget" aria-label={`Budget for ${formatMonthLabel(selected)}`}>
      <ReadoutRow minWidth="9rem" testId="budget-summary">
        <Readout label="Assigned" value={<MoneyText value={assigned} mutedZero />} />
        <Readout label="Carry in" value={<MoneyText value={carryIn} sign="signed" mutedZero />} />
        <Readout label="Spent" value={<>{spent.isNegative() && 'Refunded '}<MoneyText value={spent.abs()} mutedZero /></>} />
        <Readout label="Remaining" value={<MoneyText value={remaining} sign="signed" tone={remaining.isNegative() ? 'negative' : remaining.isPositive() ? 'positive' : 'muted'} />} />
      </ReadoutRow>
      <Table>
        <THead>
          <TR>
            <TH>Category</TH>
            <TH>Assignment</TH>
            <TH numeric>Carry in</TH>
            <TH numeric>Spent</TH>
            <TH numeric>Remaining</TH>
            <TH>Status</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((row) => {
            const rowError =
              writeError?.categoryId === row.categoryId ? writeError.message : undefined;
            return (
              <TR key={row.categoryId}>
                <TD data-budget-cell="category">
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
                <TD data-budget-cell="status">
                  <StatusBadge row={row} />
                </TD>
              </TR>
            );
          })}
        </TBody>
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
