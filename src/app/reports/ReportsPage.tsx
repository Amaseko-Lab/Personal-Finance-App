/**
 * The Reports page (repository Stage 14, extended by roadmap Stage 14).
 *
 * Three views over one read model and one period (`month`, 3 months, year to
 * date, 12 months) ending at the selected month:
 *
 *   - **Spending** — category mix with a composition bar, in-page drill to the
 *     exact source rows and a link to the filtered ledger; the biggest changes
 *     against the preceding period; spending over the last 12 months.
 *   - **Income & cash flow** — period totals, monthly averages and savings
 *     rate; grouped income/spending columns per month; income by category.
 *   - **Net worth** — assets, liabilities and net worth at the period end, by
 *     account type and by account, with each account's movement.
 *
 * Every financial value is the read model's exact `Money`, rendered as text;
 * charts are geometry plus an exact table. Nothing here adds, subtracts or
 * re-classifies money.
 */

import { useMemo, useState, type ChangeEvent, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { month, type Month } from '../../domain/budget/month';
import type { Money } from '../../domain/money/money';
import { Button, EmptyState, ErrorNote, MoneyText, Skeleton } from '../../components/ui';
import { CashFlowChart, ChartDataTable, CompositionBar, MoneyBar } from '../../components/charts';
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
import { basisPointsText, exactSignedCellText } from '../../viz/format';
import { formatMonthLabel } from '../budget/month-label';
import { transactionsDrillLink } from '../overview/links';
import { UNCATEGORIZED_FILTER } from '../transactions/query';
import {
  incomeDrill,
  reportDrill,
  REPORT_PERIODS,
  type IncomeSeriesItem,
  type ReportPeriod,
  type ReportsModel,
} from './query';
import { shareTexts } from './shares';
import { DateText } from '../format/DateText';
import { ACCOUNT_TYPE_LABELS } from '../format/account-types';
import type { ReportsData, ReportView } from './useReports';
import './ReportsPage.css';

const PERIOD_LABELS: Readonly<Record<ReportPeriod, string>> = {
  month: 'Month',
  '3m': '3 months',
  ytd: 'Year to date',
  '12m': '12 months',
};

const VIEWS: readonly { readonly id: ReportView; readonly label: string }[] = [
  { id: 'spending', label: 'Spending' },
  { id: 'cashflow', label: 'Income & cash flow' },
  { id: 'networth', label: 'Net worth' },
];

const TYPE_LABELS: Readonly<Record<string, string>> = {
  checking: 'Checking', savings: 'Savings', cash: 'Cash', investment: 'Investment', credit: 'Credit cards', liability: 'Loans & liabilities',
};

function monthExpensesLink(m: CategorySeries['period']): string {
  return transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from: m.from, to: m.to });
}

/** "August 2026" for a single month, else the period's range label. */
function periodName(model: ReportsModel): string {
  return model.period === 'month' ? formatMonthLabel(model.month) : model.range.label;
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

function PeriodControl({ data }: { readonly data: ReportsData }): ReactElement | null {
  if (data.setPeriod === undefined) return null;
  const current = data.period ?? 'month';
  return (
    <div className="reports-period" role="group" aria-label="Report period">
      {REPORT_PERIODS.map((value) => (
        <button
          key={value}
          type="button"
          className="reports-period__option"
          aria-pressed={current === value}
          onClick={() => data.setPeriod?.(value)}
        >
          {PERIOD_LABELS[value]}
        </button>
      ))}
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
      <div className="reports-page__controls">
        <MonthControl data={data} />
        <PeriodControl data={data} />
      </div>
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

/** Accessible tabs: arrow keys move between tabs; the panel follows the URL `?view=`. */
function ViewTabs({ data }: { readonly data: ReportsData }): ReactElement | null {
  if (data.setView === undefined) return null;
  const current = data.view ?? 'spending';
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? VIEWS.length - 1 : (index + delta + VIEWS.length) % VIEWS.length;
    if (delta === 0 && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    data.setView?.(VIEWS[target]!.id);
    document.getElementById(`reports-tab-${VIEWS[target]!.id}`)?.focus();
  };
  return (
    <div className="reports-tabs" role="tablist" aria-label="Report views">
      {VIEWS.map((view, index) => (
        <button
          key={view.id}
          id={`reports-tab-${view.id}`}
          type="button"
          role="tab"
          className="reports-tabs__tab"
          aria-selected={current === view.id}
          aria-controls="reports-panel"
          tabIndex={current === view.id ? 0 : -1}
          onClick={() => data.setView?.(view.id)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {view.label}
        </button>
      ))}
    </div>
  );
}

function Kpi({ label, value, hint, testId, tone = 'neutral', signed = false }: {
  readonly label: string;
  readonly value: Money | string;
  readonly hint?: string;
  readonly testId?: string;
  readonly tone?: 'neutral' | 'positive' | 'negative';
  readonly signed?: boolean;
}): ReactElement {
  return (
    <div className="reports-kpi">
      <span className="reports-kpi__label">{label}</span>
      {typeof value === 'string'
        ? <strong className="reports-kpi__value" data-testid={testId}>{value}</strong>
        : <strong className="reports-kpi__value"><MoneyText value={value} sign={signed ? 'signed' : 'auto'} tone={tone} {...(testId !== undefined ? { testId } : {})} /></strong>}
      {hint !== undefined && <small className="reports-kpi__hint">{hint}</small>}
    </div>
  );
}

function toneOfMoney(value: Money): 'neutral' | 'positive' | 'negative' {
  return value.isNegative() ? 'negative' : value.isPositive() ? 'positive' : 'neutral';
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
function accessibleNames(items: readonly { id: string; label: string; categoryId: string | null }[]): ReadonlyMap<string, string> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.label, (counts.get(item.label) ?? 0) + 1);
  return new Map(items.map((item) => [
    item.id,
    (counts.get(item.label) ?? 0) > 1
      ? `${item.label} (${item.categoryId === null ? 'no category assigned' : `category id ${item.categoryId}`})`
      : item.label,
  ] as const));
}

function categoryLedgerLink(model: ReportsModel, categoryId: string | null, kind: 'expense' | 'income'): string {
  return transactionsDrillLink({
    kinds: [kind],
    status: 'cleared',
    from: model.range.from,
    to: model.range.to,
    categoryId: categoryId ?? UNCATEGORIZED_FILTER,
  });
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
  const monthName = periodName(model);
  return (
    <section
      id="reports-drill"
      className="reports-drill"
      aria-label={`Transactions behind ${name} for ${monthName}`}
      data-testid="reports-drill"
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
            <DateText value={String(contribution.transaction.date)} />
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
      <div className="reports-drill__links">
        <Link className="reports-link" to={categoryLedgerLink(model, item.categoryId, 'expense')} data-testid="drill-ledger-link">
          Open {name} in the ledger
        </Link>
        <Link className="reports-link" to={monthExpensesLink(model.categoryMix.period)}>
          All cleared expenses in {monthName} (every category)
        </Link>
      </div>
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

function TrendsTable({ model }: { readonly model: ReportsModel }): ReactElement {
  const items = model.categoryTrends.items.slice(0, 8);
  const names = accessibleNames(model.categoryTrends.items);
  return (
    <div className="reports-table-wrap">
      <table className="meridian-chart__table reports-trends" data-testid="category-trends">
        <caption>
          Net spending in {periodName(model)} against {model.categoryTrends.previousRange.label}, largest changes first
        </caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col" className="meridian-chart__cell--numeric">{periodName(model)}</th>
            <th scope="col" className="meridian-chart__cell--numeric">{model.categoryTrends.previousRange.label}</th>
            <th scope="col" className="meridian-chart__cell--numeric">Change</th>
            <th scope="col" className="meridian-chart__cell--numeric">Change %</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} data-testid={`trend-row-${item.id}`}>
              <th scope="row">{names.get(item.id) ?? item.label}</th>
              <td className="meridian-chart__cell--numeric">{exactSignedCellText(item.current)}</td>
              <td className="meridian-chart__cell--numeric">{exactSignedCellText(item.previous)}</td>
              <td className="meridian-chart__cell--numeric">
                {exactSignedCellText(item.change, { showPlus: true })}
                <span className="reports-visually-hidden">{item.change.isPositive() ? ' (spending more)' : item.change.isNegative() ? ' (spending less)' : ' (no change)'}</span>
              </td>
              <td className="meridian-chart__cell--numeric">{item.changeBp === null ? 'new' : basisPointsText(item.changeBp, { showPlus: true })}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">All categories</th>
            <td className="meridian-chart__cell--numeric">{exactSignedCellText(model.categoryTrends.currentTotal)}</td>
            <td className="meridian-chart__cell--numeric">{exactSignedCellText(model.categoryTrends.previousTotal)}</td>
            <td className="meridian-chart__cell--numeric" colSpan={2} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function SpendingView({ model, data }: { readonly model: ReportsModel; readonly data: ReportsData }): ReactElement {
  const [drill, setDrill] = useState<{ readonly key: string; readonly id: string } | null>(null);
  const mix = model.categoryMix;
  const key = `${model.month}:${model.period}`;
  const openItem = drill !== null && drill.key === key ? mix.items.find((item) => item.id === drill.id) ?? null : null;
  const toggle = (id: string): void =>
    setDrill((current) => (current !== null && current.key === key && current.id === id ? null : { key, id }));
  const shares = useMemo(() => shareTexts(mix.items, model.currency), [mix, model.currency]);
  const names = useMemo(() => accessibleNames(mix.items), [mix]);
  const name = periodName(model);
  return (
    <>
      <Section
        id="reports-category"
        title={`Spending by category · ${name}`}
        intro="Net spending is cleared expenses less refunds recorded against them; a negative value is a net refund. Splits count toward each allocated category."
      >
        {mix.items.length === 0 ? (
          <EmptyState title={`No cleared expenses in ${name}`} guidance="Choose another month or period, or record expenses for this one." />
        ) : (
          <>
            <CompositionBar
              title={`Share of spending, ${name}`}
              testId="spending-composition"
              items={mix.items.map((item) => ({ id: item.id, label: names.get(item.id) ?? item.label, value: item.value, shareText: shares.get(item.id) ?? null }))}
            />
            <CategoryBreakdown series={mix} openId={openItem?.id ?? null} onToggle={toggle} />
            {mix.items.some((item) => item.direction === 'net-refund') && (
              <p className="reports-note">
                A category shown as a net refund appears on the Budget page with its spent as a
                positive amount; here the sign is kept so categories add up exactly to the total.
              </p>
            )}
            {openItem !== null && <DrillPanel model={model} item={openItem} onClose={() => setDrill(null)} />}
          </>
        )}
      </Section>

      {model.categoryTrends.items.length > 0 && (
        <Section
          id="reports-changes"
          title="Biggest changes"
          intro={`How each category's net spending in ${name} compares with ${model.categoryTrends.previousRange.label}.`}
        >
          <TrendsTable model={model} />
        </Section>
      )}

      <Section
        id="reports-trend"
        title="Spending over time"
        intro={`Net spending for the ${model.spendingOverTime.periods.length} months ending ${formatMonthLabel(model.month)}. Select a month to see its categories.`}
      >
        <SpendingOverTime series={model.spendingOverTime} selected={model.month} onSelect={data.gotoMonth} />
        <Link className="reports-link" to={monthExpensesLink(mix.period)} data-testid="month-transactions-link">
          Transactions for {name} (cleared expenses)
        </Link>
      </Section>
    </>
  );
}

function IncomeDrill({ model, item, onClose }: { readonly model: ReportsModel; readonly item: IncomeSeriesItem; readonly onClose: () => void }): ReactElement {
  const rows = useMemo(() => incomeDrill(model, item), [model, item]);
  const accountsById = useMemo(() => new Map(model.accounts.map((a) => [a.id, a] as const)), [model]);
  return (
    <section className="reports-drill" aria-label={`Income behind ${item.label} for ${periodName(model)}`} data-testid="income-drill">
      <div className="reports-drill__head">
        <div><strong>{item.label}</strong> · income in {periodName(model)}: <span data-testid="income-drill-total">{exactSignedCellText(item.value)}</span></div>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </div>
      <ul className="reports-drill__list">
        {rows.map((row) => (
          <li key={row.transaction.id} className="reports-drill__item" data-testid="income-drill-item">
            <DateText value={String(row.transaction.date)} />
            <span className="reports-drill__memo">
              {row.transaction.memo ?? 'Untitled'}
              {row.transaction.splits.length > 0 && <span className="reports-tag"> · split allocation</span>}
              <span className="reports-drill__account">{accountsById.get(row.transaction.accountId)?.name ?? row.transaction.accountId}</span>
            </span>
            <MoneyText value={row.amount} sign="auto" align="right" />
          </li>
        ))}
      </ul>
      <Link className="reports-link" to={categoryLedgerLink(model, item.categoryId, 'income')}>Open {item.label} in the ledger</Link>
    </section>
  );
}

function CashFlowView({ model, data }: { readonly model: ReportsModel; readonly data: ReportsData }): ReactElement {
  const summary = model.cashFlowSummary;
  const name = periodName(model);
  const [openIncome, setOpenIncome] = useState<string | null>(null);
  const incomeShares = useMemo(() => shareTexts(model.incomeMix.items, model.currency), [model]);
  const openItem = model.incomeMix.items.find((item) => item.id === openIncome) ?? null;
  const perMonth = summary.monthCount > 1 ? `average per month over ${summary.monthCount} months, rounded to the cent` : undefined;
  return (
    <>
      <Section id="reports-cashflow-summary" title={`Cash flow · ${name}`} intro="Cleared income and spending. Transfers between your accounts, opening balances and pending transactions are not counted.">
        <div className="reports-kpis">
          <Kpi label="Income" value={summary.income} testId="cashflow-income" />
          <Kpi label="Spending" value={summary.spending} testId="cashflow-spending" />
          <Kpi label="Net" value={summary.net} signed={true} tone={toneOfMoney(summary.net)} testId="cashflow-net" hint="income − spending" />
          <Kpi
            label="Savings rate"
            value={summary.savingsRateBp === null ? 'n/a' : basisPointsText(summary.savingsRateBp)}
            testId="cashflow-savings-rate"
            hint={summary.savingsRateBp === null ? 'no income in this period' : 'net ÷ income'}
          />
          {summary.monthCount > 1 && <Kpi label="Avg. monthly spending" value={summary.averageSpending} testId="cashflow-avg-spending" {...(perMonth !== undefined ? { hint: perMonth } : {})} />}
        </div>
        <div className="reports-links">
          <Link className="reports-link" to={transactionsDrillLink({ kinds: ['income'], status: 'cleared', from: model.range.from, to: model.range.to })}>Income transactions in {name}</Link>
          <Link className="reports-link" to={monthExpensesLink(model.categoryMix.period)}>Spending transactions in {name}</Link>
        </div>
      </Section>

      <Section id="reports-cashflow-chart" title="Income and spending by month" intro={`The ${model.cashFlow.periods.length} months ending ${formatMonthLabel(model.month)}. Hover or focus a month for exact values; select it to move the report there.`}>
        <CashFlowChart
          series={model.cashFlow}
          title="Monthly income and spending"
          tableId="reports-cashflow-table"
          selected={model.month}
          onSelect={data.gotoMonth}
        />
      </Section>

      <Section id="reports-income" title={`Income by category · ${name}`} intro="Split income counts toward each allocated category; rows with no category form the Uncategorized bucket.">
        {model.incomeMix.items.length === 0 ? (
          <EmptyState title={`No cleared income in ${name}`} guidance="Choose another month or period, or record income for this one." />
        ) : (
          <>
            <CompositionBar
              title={`Share of income, ${name}`}
              testId="income-composition"
              items={model.incomeMix.items.map((item) => ({ id: item.id, label: item.label, value: item.value, shareText: incomeShares.get(item.id) ?? null }))}
            />
            <div className="reports-table-wrap">
              <table className="meridian-chart__table" data-testid="income-mix">
                <caption>Income by category, {name}</caption>
                <thead><tr><th scope="col">Category</th><th scope="col" className="meridian-chart__cell--numeric">Income</th><th scope="col"><span className="reports-visually-hidden">Transactions</span></th></tr></thead>
                <tbody>
                  {model.incomeMix.items.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">{item.label}{item.archived && <span className="reports-tag"> (archived)</span>}</th>
                      <td className="meridian-chart__cell--numeric">{exactSignedCellText(item.value)}</td>
                      <td className="reports-mix__action">
                        <Button size="sm" variant="ghost" aria-expanded={openIncome === item.id} aria-label={`View income for ${item.label}`} onClick={() => setOpenIncome((c) => (c === item.id ? null : item.id))}>
                          {openIncome === item.id ? 'Hide' : 'View'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><th scope="row">All income</th><td className="meridian-chart__cell--numeric" data-testid="income-total">{exactSignedCellText(model.incomeMix.total)}</td><td /></tr></tfoot>
              </table>
            </div>
            {openItem !== null && <IncomeDrill model={model} item={openItem} onClose={() => setOpenIncome(null)} />}
          </>
        )}
      </Section>
    </>
  );
}

function NetWorthView({ model }: { readonly model: ReportsModel }): ReactElement {
  const nw = model.netWorth;
  return (
    <>
      <Section id="reports-networth" title={`Net worth · end of ${periodName(model)}`} intro="Cleared balances of every account, including archived ones. Credit cards and liabilities are liabilities; every other type is an asset.">
        <div className="reports-kpis">
          <Kpi label="Assets" value={nw.assets} testId="networth-assets" />
          <Kpi label="Liabilities" value={nw.liabilities} tone={nw.liabilities.isNegative() ? 'negative' : 'neutral'} testId="networth-liabilities" />
          <Kpi label="Net worth" value={nw.netWorth} tone={toneOfMoney(nw.netWorth)} testId="networth-total" />
          <Kpi label={`Change in ${periodName(model)}`} value={nw.change} signed={true} tone={toneOfMoney(nw.change)} testId="networth-change" />
        </div>
        <Link className="reports-link" to={`/net-worth?month=${model.month}`}>Open the net-worth history</Link>
      </Section>
      <Section id="reports-networth-types" title="By account type">
        <div className="reports-table-wrap">
          <table className="meridian-chart__table" data-testid="networth-types">
            <caption>Cleared balance by account type as of <DateText value={String(nw.asOf)} /></caption>
            <thead><tr><th scope="col">Type</th><th scope="col">Class</th><th scope="col" className="meridian-chart__cell--numeric">Accounts</th><th scope="col" className="meridian-chart__cell--numeric">Balance</th></tr></thead>
            <tbody>
              {nw.byType.map((row) => (
                <tr key={row.type}>
                  <th scope="row">{TYPE_LABELS[row.type] ?? row.type}</th>
                  <td>{row.classification === 'asset' ? 'Asset' : 'Liability'}</td>
                  <td className="meridian-chart__cell--numeric">{row.accountCount}</td>
                  <td className="meridian-chart__cell--numeric">{exactSignedCellText(row.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th scope="row" colSpan={3}>Net worth</th><td className="meridian-chart__cell--numeric">{exactSignedCellText(nw.netWorth)}</td></tr></tfoot>
          </table>
        </div>
      </Section>
      <Section id="reports-networth-accounts" title="By account" intro={`Each account's cleared balance at the end of ${periodName(model)} and its movement during the period.`}>
        <div className="reports-table-wrap">
          <table className="meridian-chart__table" data-testid="networth-accounts">
            <caption>Cleared balance and movement by account</caption>
            <thead><tr><th scope="col">Account</th><th scope="col">Type</th><th scope="col" className="meridian-chart__cell--numeric">Balance</th><th scope="col" className="meridian-chart__cell--numeric">Movement</th><th scope="col"><span className="reports-visually-hidden">Transactions</span></th></tr></thead>
            <tbody>
              {nw.accounts.map((row) => (
                <tr key={row.account.id}>
                  <th scope="row">{row.account.name}{row.archived && <span className="reports-tag"> (archived)</span>}</th>
                  <td>{ACCOUNT_TYPE_LABELS[row.account.type] ?? row.account.type}</td>
                  <td className="meridian-chart__cell--numeric">{exactSignedCellText(row.balance)}</td>
                  <td className="meridian-chart__cell--numeric">{exactSignedCellText(row.change, { showPlus: true })}</td>
                  <td><Link className="reports-link" aria-label={`View ${row.account.name} transactions`} to={transactionsDrillLink({ accountId: row.account.id, status: 'cleared', from: model.range.from, to: model.range.to })}>View</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

export function ReportsPage({ data }: { readonly data: ReportsData }): ReactElement {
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
  const view = data.view ?? 'spending';

  return (
    <div className="reports-page">
      <Header
        data={data}
        intro="Where cleared money came from and went, by category and over time, and what you own and owe. Pending transactions are excluded."
      />

      {!model.hasAnyTransaction ? (
        <EmptyState
          title="No spending to report yet"
          guidance="Reports are built from your cleared transactions. Record or import transactions to see where your money goes."
          action={<Link className="reports-link" to="/transactions">Go to transactions</Link>}
        />
      ) : (
        <>
          <ViewTabs data={data} />
          <div
            id="reports-panel"
            className="reports-panel"
            {...(data.setView !== undefined ? { role: 'tabpanel', 'aria-labelledby': `reports-tab-${view}` } : {})}
          >
            {view === 'spending' && <SpendingView model={model} data={data} />}
            {view === 'cashflow' && <CashFlowView model={model} data={data} />}
            {view === 'networth' && <NetWorthView model={model} />}
          </div>
        </>
      )}
    </div>
  );
}
