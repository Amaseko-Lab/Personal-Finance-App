/**
 * The Reports page (Stage 14): spending by category for the selected month and
 * net spending over the 12 months ending at it.
 *
 * Every financial value is the read model's exact `Money`, rendered as text;
 * bars are `aria-hidden` geometry from `barGeometry`. Nothing here adds,
 * subtracts or re-classifies money: category rows, the total and each period
 * come from `loadReports`, and the drill panel lists the exact contributing
 * transactions/split allocations via the shared spending drill helpers. A
 * negative value is a net refund and is always labelled in words.
 */

import { useMemo, useRef, useState, type ChangeEvent, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { month, type Month } from '../../domain/budget/month';
import { Button, EmptyState, ErrorNote, MoneyText, Skeleton, useFocusOnMount, useReturnFocus } from '../../components/ui';
import { ChartDataTable, MoneyBar } from '../../components/charts';
import {
  spendingDirectionOf,
  type CategorySeries,
  type CategorySeriesItem,
  type MonthlySpendingSeries,
} from '../../viz/models';
import {
  barGeometry,
  categorySeriesTable,
  monthlySpendingTable,
  spendingDirectionText,
} from '../../viz/selectors';
import { exactSignedCellText } from '../../viz/format';
import { formatMonthLabel } from '../budget/month-label';
import { transactionsDrillLink } from '../overview/links';
import { reportDrill, type ReportsModel } from './query';
import type { ReportsData } from './useReports';
import './ReportsPage.css';

function monthExpensesLink(m: CategorySeries['period']): string {
  return transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from: m.from, to: m.to });
}

function MonthControl({ data }: { readonly data: ReportsData }): ReactElement {
  const selectMonth = (event: ChangeEvent<HTMLInputElement>): void => {
    if (event.target.value === '') return;
    try {
      data.gotoMonth(month(event.target.value));
    } catch {
      // The native month input already constrains the value.
    }
  };
  return (
    <div className="reports-month-control" role="group" aria-label="Reports month controls">
      <Button size="sm" aria-label="Previous month" onClick={data.gotoPreviousMonth}>
        ‹
      </Button>
      <strong>{formatMonthLabel(data.selected)}</strong>
      <Button size="sm" aria-label="Next month" onClick={data.gotoNextMonth}>
        ›
      </Button>
      <label className="reports-month-control__label" htmlFor="reports-month">
        Jump to month
      </label>
      <input
        id="reports-month"
        className="meridian-input"
        type="month"
        value={String(data.selected)}
        onChange={selectMonth}
      />
    </div>
  );
}

function Header({ data, intro }: { readonly data: ReportsData; readonly intro?: string }): ReactElement {
  return (
    <header className="reports-page__header">
      <div>
        <p className="eyebrow">Reports</p>
        <h1>Reports</h1>
        {intro !== undefined && <p className="reports-page__intro">{intro}</p>}
      </div>
      <MonthControl data={data} />
    </header>
  );
}

function Section({
  id,
  title,
  intro,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly intro?: ReactNode;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <section className="reports-section" aria-labelledby={id}>
      <div className="reports-section__head">
        <h2 id={id}>{title}</h2>
        {intro !== undefined && <p className="reports-section__intro">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

function CategoryBreakdown({
  series,
  openId,
  onToggle,
}: {
  readonly series: CategorySeries;
  readonly openId: string | null;
  readonly onToggle: (id: string) => void;
}): ReactElement {
  const table = useMemo(() => categorySeriesTable(series), [series]);
  const geometry = useMemo(() => barGeometry(series.items), [series]);
  const names = useMemo(() => accessibleNames(series.items), [series]);
  return (
    <table className="meridian-chart__table reports-mix" data-testid="category-mix">
      <caption>{table.caption}</caption>
      <thead>
        <tr>
          <th scope="col">Category</th>
          <th scope="col" className="meridian-chart__cell--numeric">Net spending</th>
          <th scope="col">Type</th>
          <th scope="col" className="reports-mix__bar-col">
            <span className="reports-visually-hidden">Relative size (visual only)</span>
          </th>
          <th scope="col">
            <span className="reports-visually-hidden">Transactions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {series.items.map((item, index) => {
          const row = table.rows[index]!;
          const bar = geometry.bars[index]!;
          const open = openId === item.id;
          return (
            <tr key={item.id} data-testid={`mix-row-${item.id}`} data-direction={item.direction}>
              <th scope="row" className="reports-mix__label">
                {names.get(item.id) ?? item.label}
                {item.archived && <span className="reports-tag"> (archived)</span>}
              </th>
              <td className="meridian-chart__cell--numeric reports-mix__value" data-testid={`mix-value-${item.id}`}>
                {row.cells[1]!.text}
              </td>
              <td className="reports-mix__type">{row.cells[2]!.text}</td>
              <td className="reports-mix__bar-col">
                <MoneyBar bar={bar} zero={geometry.zero} direction={item.direction} />
              </td>
              <td className="reports-mix__action">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={open}
                  aria-controls={open ? 'reports-drill' : undefined}
                  aria-label={`View transactions for ${names.get(item.id) ?? item.label}`}
                  onClick={() => onToggle(item.id)}
                >
                  {open ? 'Hide' : 'View'}
                </Button>
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" className="reports-mix__label">Net spending, all categories</th>
          <td className="meridian-chart__cell--numeric reports-mix__value" data-testid="report-total">
            {exactSignedCellText(series.total)}
          </td>
          <td colSpan={3} className="reports-mix__type">{spendingDirectionText(spendingDirectionOf(series.total))}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/**
 * Accessible names for category rows. Labels are normally unique, but a
 * Category entity's name can equal another category's raw id or the
 * `Uncategorized` bucket label; colliding rows get their identity appended so
 * every control and drill region stays distinguishable.
 */
function accessibleNames(items: readonly CategorySeriesItem[]): ReadonlyMap<string, string> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.label, (counts.get(item.label) ?? 0) + 1);
  return new Map(items.map((item) => [
    item.id,
    (counts.get(item.label) ?? 0) > 1
      ? `${item.label} (${item.categoryId === null ? 'no category assigned' : `category id ${item.categoryId}`})`
      : item.label,
  ] as const));
}

function DrillPanel({
  model,
  item,
  onClose,
}: {
  readonly model: ReportsModel;
  readonly item: CategorySeriesItem;
  readonly onClose: () => void;
}): ReactElement {
  const name = useMemo(() => accessibleNames(model.categoryMix.items).get(item.id) ?? item.label, [model, item]);
  const contributions = useMemo(() => reportDrill(model, item), [model, item]);
  const accountsById = useMemo(() => new Map(model.accounts.map((a) => [a.id, a] as const)), [model]);
  const monthName = formatMonthLabel(model.month);
  // Rendered after the whole table, far from the row that opened it: announce
  // it by moving focus to it (Close returns focus to that row's button).
  const ref = useRef<HTMLElement>(null);
  useFocusOnMount(ref);
  return (
    <section
      ref={ref}
      id="reports-drill"
      className="reports-drill"
      aria-label={`Transactions behind ${name} for ${monthName}`}
      data-testid="reports-drill"
      tabIndex={-1}
    >
      <div className="reports-drill__head">
        <div>
          <strong>{name}</strong> · net spending in {monthName}:{' '}
          <span data-testid="drill-total">{exactSignedCellText(item.value)}</span>
          {item.direction === 'net-refund' && <span> (net refund)</span>}
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
      <p className="reports-drill__note">
        Each amount is that transaction's contribution to net spending — a charge is +, a refund
        is − (the reverse of how the ledger records them), and a split shows only its allocation
        to this category. Together they add up exactly to the net spending above.
      </p>
      <ul className="reports-drill__list">
        {contributions.map((contribution) => (
          <li key={contribution.transaction.id} className="reports-drill__item" data-testid="drill-item">
            <span>{String(contribution.transaction.date)}</span>
            <span className="reports-drill__memo">
              {contribution.transaction.memo ?? 'Untitled'}
              {contribution.transaction.splits.length > 0 && <span className="reports-tag"> · split allocation</span>}
              <span className="reports-drill__account">
                {accountsById.get(contribution.transaction.accountId)?.name ?? contribution.transaction.accountId}
              </span>
            </span>
            <MoneyText value={contribution.netSpending} sign="signed" align="right" tone={contribution.netSpending.isZero() ? 'muted' : 'neutral'} />
          </li>
        ))}
      </ul>
      <Link className="reports-link" to={monthExpensesLink(model.categoryMix.period)}>
        All cleared expenses in {monthName} (every category)
      </Link>
    </section>
  );
}

function SpendingOverTime({
  series,
  selected,
  onSelect,
}: {
  readonly series: MonthlySpendingSeries;
  readonly selected: Month;
  readonly onSelect: (value: Month) => void;
}): ReactElement {
  const geometry = useMemo(
    () => barGeometry(series.periods.map((p) => ({ id: p.id, value: p.netSpending }))),
    [series],
  );
  const table = useMemo(() => monthlySpendingTable(series), [series]);
  return (
    <>
      <ol className="reports-trend" aria-label="Net spending by month — select a month">
        {series.periods.map((period, index) => {
          const text = exactSignedCellText(period.netSpending);
          const pressed = period.month === selected;
          return (
            <li key={period.id}>
              <button
                type="button"
                className="reports-trend__month"
                aria-pressed={pressed}
                aria-label={`${period.label}, net spending ${text}${period.direction === 'net-refund' ? ', net refund' : ''}`}
                data-testid={`trend-${period.month}`}
                onClick={() => onSelect(period.month)}
              >
                <MoneyBar bar={geometry.bars[index]!} zero={geometry.zero} direction={period.direction} orientation="vertical" />
                <span className="reports-trend__label">{period.label}</span>
                <span className="reports-trend__value">{text}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <ChartDataTable table={table} id="reports-trend-table" />
    </>
  );
}

export function ReportsPage({ data }: { readonly data: ReportsData }): ReactElement {
  const [drill, setDrill] = useState<{ readonly month: Month; readonly id: string } | null>(null);
  const drillFocus = useReturnFocus();

  if (data.error !== null) {
    return (
      <div className="reports-page">
        <Header data={data} />
        <ErrorNote title="We couldn't load your reports" detail={data.error.message} />
        <div>
          <Button variant="secondary" onClick={data.retry}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (data.loading || data.model === null) {
    return (
      <div className="reports-page" aria-busy="true" aria-live="polite">
        <Header data={data} />
        <div className="reports-loading">
          <span className="reports-visually-hidden">Loading reports…</span>
          <Skeleton width="100%" height={200} />
          <Skeleton width="100%" height={140} />
        </div>
      </div>
    );
  }

  const model = data.model;
  const mix = model.categoryMix;
  const monthName = formatMonthLabel(model.month);
  const openItem = drill !== null && drill.month === model.month
    ? mix.items.find((item) => item.id === drill.id) ?? null
    : null;
  const toggle = (id: string): void => {
    const closing = openItem !== null && openItem.id === id;
    if (!closing) drillFocus.capture();
    setDrill(closing ? null : { month: model.month, id });
  };

  return (
    <div className="reports-page">
      <Header
        data={data}
        intro="Where cleared spending went, by category and over time. Pending transactions, income, transfers and opening balances are excluded."
      />

      {!model.hasAnyTransaction ? (
        <EmptyState
          title="No spending to report yet"
          guidance="Reports derive from cleared expenses in your ledger. Record or import transactions to see where your money goes."
          action={<Link className="reports-link" to="/transactions">Go to transactions</Link>}
        />
      ) : (
        <>
          <Section
            id="reports-category"
            title={`Spending by category · ${monthName}`}
            intro="Net spending is cleared expenses less refunds recorded against them; a negative value is a net refund. Splits count toward each allocated category."
          >
            {mix.items.length === 0 ? (
              <EmptyState
                title={`No cleared expenses in ${monthName}`}
                guidance="Choose another month, or record expenses for this one."
              />
            ) : (
              <>
                <CategoryBreakdown series={mix} openId={openItem?.id ?? null} onToggle={toggle} />
                {mix.items.some((item) => item.direction === 'net-refund') && (
                  <p className="reports-note">
                    A category shown as a net refund appears on the Budget page with its spent as a
                    positive amount; here the sign is kept so categories add up exactly to the total.
                  </p>
                )}
                {openItem !== null && (
                  <DrillPanel
                    // One mounted panel per category, so each drill announces itself.
                    key={openItem.id}
                    model={model}
                    item={openItem}
                    onClose={() => {
                      setDrill(null);
                      drillFocus.restore();
                    }}
                  />
                )}
              </>
            )}
          </Section>

          <Section
            id="reports-trend"
            title="Spending over time"
            intro={`Net spending for the ${model.spendingOverTime.periods.length} months ending ${monthName}. Select a month to see its categories.`}
          >
            <SpendingOverTime series={model.spendingOverTime} selected={model.month} onSelect={data.gotoMonth} />
            <Link className="reports-link" to={monthExpensesLink(mix.period)} data-testid="month-transactions-link">
              Transactions for {monthName} (cleared expenses)
            </Link>
          </Section>
        </>
      )}
    </div>
  );
}
