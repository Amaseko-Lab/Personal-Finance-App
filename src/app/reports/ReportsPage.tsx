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

import { useMemo, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronDown, ChevronRight, ChevronUp, X } from 'lucide-react';
import type { Month } from '../../domain/budget/month';
import type { Money } from '../../domain/money/money';
import { Button, EmptyState, ErrorNote, IconButton, InfoTip, MoneyText, MonthNav, Readout, ReadoutRow, ScrollRegion, Skeleton, TH, TD } from '../../components/ui';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import { ActionButton } from '../phone-ui/PhoneUi';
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
import { categoryColor } from '../../viz/category-colors';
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
import { PhoneMoneyInOut } from './PhoneMoneyInOut';
import { PhoneReports } from './PhoneReports';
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

const PHONE_PERIOD_LABELS: Readonly<Record<ReportPeriod, string>> = {
  month: 'Month',
  '3m': '3M',
  ytd: 'YTD',
  '12m': '12M',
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

/** Section title with its period; on a phone a single month is already in the month control. */
function withPeriod(title: string, model: ReportsModel, phone: boolean, joiner = ' · '): string {
  return phone && model.period === 'month' ? title : `${title}${joiner}${periodName(model)}`;
}

function MonthControl({ data }: { readonly data: ReportsData }): ReactElement {
  return (
    <MonthNav
      id="reports-month"
      label="Reports month controls"
      value={String(data.selected)}
      display={formatMonthLabel(data.selected)}
      onPrevious={data.gotoPreviousMonth}
      onNext={data.gotoNextMonth}
      onSelect={data.gotoMonth}
    />
  );
}

function PeriodControl({ data }: { readonly data: ReportsData }): ReactElement | null {
  if (data.setPeriod === undefined) return null;
  const current = data.period ?? 'month';
  const labels = useIsPhone() ? PHONE_PERIOD_LABELS : PERIOD_LABELS;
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
          {labels[value]}
        </button>
      ))}
    </div>
  );
}

function Header({ data, intro, showViews = false }: { readonly data: ReportsData; readonly intro?: string; readonly showViews?: boolean }): ReactElement {
  const phone = useIsPhone();
  if (phone && data.view === 'flow') {
    // The phone Money in/out screen keeps its month control in the page itself.
    return <PageHeader title="Money in/out" back="home" actions={
      <InfoTip label="money in and out">
        Cleared income and spending across all accounts. Transfers, opening balances and pending transactions are excluded.
      </InfoTip>
    } />;
  }
  return (
    <div className="reports-header">
      <PageHeader
        title="Reports"
        {...(phone ? { back: 'more' as const } : {})}
        {...(intro !== undefined && !phone ? { description: intro } : {})}
      />
      <div className="reports-controls" role="group" aria-label="Report month, period and view">
        <div className="reports-page__controls">
          <MonthControl data={data} />
          <PeriodControl data={data} />
        </div>
        {showViews && <ViewTabs data={data} />}
      </div>
    </div>
  );
}

/**
 * The intro sits behind an Info button (one short line at most on the page),
 * and on a phone a `collapsible` section opens from its heading.
 */
function Section({
  id,
  title,
  intro,
  collapsible = false,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly intro?: ReactNode;
  readonly collapsible?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  const phone = useIsPhone();
  if (phone && collapsible) {
    return (
      <details className="reports-section reports-collapse m-card">
        <summary><h2 id={id}>{title}</h2><ChevronDown size={18} aria-hidden={true} /></summary>
        {children}
      </details>
    );
  }
  return (
    <section className="reports-section m-card" aria-labelledby={id}>
      <div className={intro !== undefined ? 'reports-section__head meridian-with-info' : 'reports-section__head'}>
        <h2 id={id}>{title}</h2>
        {intro !== undefined && <InfoTip label={title}>{intro}</InfoTip>}
      </div>
      {children}
    </section>
  );
}

/** Accessible tabs: arrow keys move between tabs; the panel follows the URL `?view=`. */
function ViewTabs({ data }: { readonly data: ReportsData }): ReactElement | null {
  const phone = useIsPhone();
  if (data.setView === undefined) return null;
  const current = data.view === 'flow' ? 'cashflow' : data.view ?? 'spending';
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? VIEWS.length - 1 : (index + delta + VIEWS.length) % VIEWS.length;
    if (delta === 0 && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    data.setView?.(VIEWS[target]!.id, phone);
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
          onClick={() => data.setView?.(view.id, phone)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {phone && view.id === 'cashflow' ? 'Cash flow' : view.label}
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
    <Readout
      label={label}
      value={typeof value === 'string'
        ? <span data-testid={testId}>{value}</span>
        : <MoneyText value={value} sign={signed ? 'signed' : 'auto'} tone={tone} {...(testId !== undefined ? { testId } : {})} />}
      {...(hint !== undefined ? { note: hint } : {})}
    />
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
  const phone = useIsPhone();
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
              <td className="reports-mix__type">{phone && item.direction === 'charge' ? null : row.cells[2]!.text}</td>
              <td className="reports-mix__bar-col">
                <MoneyBar bar={bar} zero={geometry.zero} direction={item.direction} />
              </td>
              <td className="reports-mix__action">
                {phone ? (
                  <IconButton
                    icon={open ? ChevronUp : ChevronDown}
                    aria-expanded={open}
                    aria-controls={open ? 'reports-drill' : undefined}
                    label={`View transactions for ${names.get(item.id) ?? item.label}`}
                    onClick={() => onToggle(item.id)}
                  />
                ) : (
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
                )}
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
/** The same colour a category has everywhere else; grey (like "Other") only for no category. */
function mixColor(categoryId: string | null): string {
  return categoryId === null ? 'var(--c-series-other)' : categoryColor(categoryId);
}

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
  const phone = useIsPhone();
  return (
    <section
      id="reports-drill"
      className="reports-drill"
      aria-label={`Transactions behind ${name} for ${monthName}`}
      data-testid="reports-drill"
    >
      <div className="reports-drill__head">
        <div>
          <strong>{name}</strong>{phone ? ':' : <> · net spending in {monthName}:</>}{' '}
          <span data-testid="drill-total">{exactSignedCellText(item.value)}</span>
          {item.direction === 'net-refund' && <span> (net refund)</span>}
        </div>
        <ActionButton icon={X} label="Close" variant="ghost" size="sm" onClick={onClose} />
      </div>
      {!phone && (
        <p className="reports-drill__note">
          Each amount is that transaction's contribution to net spending — a charge is +, a refund
          is − (the reverse of how the ledger records them), and a split shows only its allocation
          to this category. Together they add up exactly to the net spending above.
        </p>
      )}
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
          {phone ? 'Open in ledger' : `Open ${name} in the ledger`}
        </Link>
        {!phone && (
          <Link className="reports-link" to={monthExpensesLink(model.categoryMix.period)}>
            All cleared expenses in {monthName} (every category)
          </Link>
        )}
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
  const phone = useIsPhone();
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
      {phone
        ? <div className="reports-visually-hidden"><ChartDataTable table={table} id="reports-trend-table" /></div>
        : <ChartDataTable table={table} id="reports-trend-table" />}
    </>
  );
}

function TrendsTable({ model }: { readonly model: ReportsModel }): ReactElement {
  const items = model.categoryTrends.items.slice(0, 8);
  const names = accessibleNames(model.categoryTrends.items);
  const phone = useIsPhone();
  return (
    <ScrollRegion className="reports-table-wrap" label="Report table, scrolls sideways">
      <table className="meridian-table reports-trends" data-testid="category-trends" {...(phone ? { 'aria-labelledby': 'reports-changes' } : {})}>
        {!phone && (
          <caption className="meridian-table__caption">
            Net spending in {periodName(model)} against {model.categoryTrends.previousRange.label}, largest changes first
          </caption>
        )}
        <thead>
          <tr>
            <TH scope="col">Category</TH>
            {!phone && <TH scope="col" numeric>{periodName(model)}</TH>}
            {!phone && <TH scope="col" numeric>{model.categoryTrends.previousRange.label}</TH>}
            <TH scope="col" numeric>Change</TH>
            <TH scope="col" numeric>Change %</TH>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} data-testid={`trend-row-${item.id}`}>
              <th scope="row" className="meridian-table__td">{names.get(item.id) ?? item.label}</th>
              {!phone && <TD numeric>{exactSignedCellText(item.current)}</TD>}
              {!phone && <TD numeric>{exactSignedCellText(item.previous)}</TD>}
              <TD numeric>
                {exactSignedCellText(item.change, { showPlus: true })}
                <span className="reports-visually-hidden">{item.change.isPositive() ? ' (spending more)' : item.change.isNegative() ? ' (spending less)' : ' (no change)'}</span>
              </TD>
              <TD numeric>{item.changeBp === null ? 'new' : basisPointsText(item.changeBp, { showPlus: true })}</TD>
            </tr>
          ))}
        </tbody>
        {!phone && (
          <tfoot>
            <tr>
              <th scope="row" className="meridian-table__td">All categories</th>
              <TD numeric>{exactSignedCellText(model.categoryTrends.currentTotal)}</TD>
              <TD numeric>{exactSignedCellText(model.categoryTrends.previousTotal)}</TD>
              <TD numeric colSpan={2} />
            </tr>
          </tfoot>
        )}
      </table>
    </ScrollRegion>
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
  const phone = useIsPhone();
  return (
    <>
      <Section
        id="reports-category"
        title={withPeriod('Spending by category', model, phone)}
        intro="Net spending is cleared expenses less refunds recorded against them; a negative value is a net refund. Splits count toward each allocated category."
      >
        {mix.items.length === 0 ? (
          <EmptyState title={`No cleared expenses in ${name}`} {...(phone ? {} : { guidance: 'Record or import expenses to see spending for this period.' })}
            action={<Link className="reports-link" to="/transactions">{phone ? 'Add transactions' : 'Go to transactions'}</Link>} />
        ) : (
          <>
            <CompositionBar
              title={`Share of spending, ${name}`}
              testId="spending-composition"
              legendDisclosure="View share of each category"
              items={mix.items.map((item) => ({ id: item.id, label: names.get(item.id) ?? item.label, value: item.value, color: mixColor(item.categoryId), shareText: shares.get(item.id) ?? null }))}
            />
            <CategoryBreakdown series={mix} openId={openItem?.id ?? null} onToggle={toggle} />
            {!phone && mix.items.some((item) => item.direction === 'net-refund') && (
              <p className="reports-note">
                Net refunds use the same signed spending on the Budget page, where they are
                labelled “Refunded” and increase the category’s remaining amount for that month.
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
          {phone ? 'Transactions' : `Transactions for ${name} (cleared expenses)`}
        </Link>
      </Section>
    </>
  );
}

function IncomeDrill({ model, item, onClose }: { readonly model: ReportsModel; readonly item: IncomeSeriesItem; readonly onClose: () => void }): ReactElement {
  const rows = useMemo(() => incomeDrill(model, item), [model, item]);
  const accountsById = useMemo(() => new Map(model.accounts.map((a) => [a.id, a] as const)), [model]);
  const phone = useIsPhone();
  return (
    <section className="reports-drill" aria-label={`Income behind ${item.label} for ${periodName(model)}`} data-testid="income-drill">
      <div className="reports-drill__head">
        <div><strong>{item.label}</strong>{phone ? ':' : <> · income in {periodName(model)}:</>} <span data-testid="income-drill-total">{exactSignedCellText(item.value)}</span></div>
        <ActionButton icon={X} label="Close" variant="ghost" size="sm" onClick={onClose} />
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
      <Link className="reports-link" to={categoryLedgerLink(model, item.categoryId, 'income')}>{phone ? 'Open in ledger' : `Open ${item.label} in the ledger`}</Link>
    </section>
  );
}

function CashFlowView({ model, data }: { readonly model: ReportsModel; readonly data: ReportsData }): ReactElement {
  const summary = model.cashFlowSummary;
  const name = periodName(model);
  const [openIncome, setOpenIncome] = useState<string | null>(null);
  const incomeShares = useMemo(() => shareTexts(model.incomeMix.items, model.currency), [model]);
  const openItem = model.incomeMix.items.find((item) => item.id === openIncome) ?? null;
  const phone = useIsPhone();
  const perMonth = summary.monthCount > 1 && !phone ? `average per month over ${summary.monthCount} months, rounded to the cent` : undefined;
  return (
    <>
      <Section id="reports-cashflow-summary" title={withPeriod('Cash flow', model, phone)} intro="Cleared income and spending. Transfers between your accounts, opening balances and pending transactions are not counted.">
        <ReadoutRow minWidth="10rem" emphasis={true}>
          <Kpi label="Income" value={summary.income} testId="cashflow-income" />
          <Kpi label="Spending" value={summary.spending} testId="cashflow-spending" />
          <Kpi label="Net" value={summary.net} signed={true} tone={toneOfMoney(summary.net)} testId="cashflow-net" />
          <Kpi
            label="Savings rate"
            value={summary.savingsRateBp === null ? 'n/a' : basisPointsText(summary.savingsRateBp)}
            testId="cashflow-savings-rate"
            {...(summary.savingsRateBp === null ? { hint: 'no income in this period' } : {})}
          />
          {summary.monthCount > 1 && <Kpi label="Avg. monthly spending" value={summary.averageSpending} testId="cashflow-avg-spending" {...(perMonth !== undefined ? { hint: perMonth } : {})} />}
        </ReadoutRow>
        <div className="reports-links">
          <Link className="reports-link" to={transactionsDrillLink({ kinds: ['income'], status: 'cleared', from: model.range.from, to: model.range.to })}>{phone ? 'Income transactions' : `Income transactions in ${name}`}</Link>
          <Link className="reports-link" to={monthExpensesLink(model.categoryMix.period)}>{phone ? 'Spending transactions' : `Spending transactions in ${name}`}</Link>
        </div>
      </Section>

      <Section id="reports-cashflow-chart" title="Income and spending by month" intro={`The ${model.cashFlow.periods.length} months ending ${formatMonthLabel(model.month)}. Hover or focus a month for exact values; select it to move the report there.`}>
        <CashFlowChart
          series={model.cashFlow}
          title="Monthly income and spending"
          tableId="reports-cashflow-table"
          selected={model.month}
          onSelect={data.gotoMonth}
          tableHidden={phone}
          plotInteractive={!phone}
          monthList={phone}
        />
      </Section>

      <Section id="reports-income" title={withPeriod('Income by category', model, phone)} intro="Split income counts toward each allocated category; rows with no category form the Uncategorized bucket.">
        {model.incomeMix.items.length === 0 ? (
          <EmptyState title={`No cleared income in ${name}`} {...(phone ? {} : { guidance: 'Record or import income to see its sources for this period.' })}
            action={<Link className="reports-link" to="/transactions">{phone ? 'Add transactions' : 'Go to transactions'}</Link>} />
        ) : (
          <>
            <CompositionBar
              title={`Share of income, ${name}`}
              testId="income-composition"
              legendDisclosure="View share of each source"
              items={model.incomeMix.items.map((item) => ({ id: item.id, label: item.label, value: item.value, color: mixColor(item.categoryId), shareText: incomeShares.get(item.id) ?? null }))}
            />
            <ScrollRegion className="reports-table-wrap" label="Report table, scrolls sideways">
              <table className="meridian-chart__table" data-testid="income-mix">
                <caption>Income by category, {name}</caption>
                <thead><tr><th scope="col">Category</th><th scope="col" className="meridian-chart__cell--numeric">Income</th><th scope="col"><span className="reports-visually-hidden">Transactions</span></th></tr></thead>
                <tbody>
                  {model.incomeMix.items.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">{item.label}{item.archived && <span className="reports-tag"> (archived)</span>}</th>
                      <td className="meridian-chart__cell--numeric">{exactSignedCellText(item.value)}</td>
                      <td className="reports-mix__action">
                        {phone ? (
                          <IconButton icon={openIncome === item.id ? ChevronUp : ChevronDown} aria-expanded={openIncome === item.id} label={`View income for ${item.label}`} onClick={() => setOpenIncome((c) => (c === item.id ? null : item.id))} />
                        ) : (
                          <Button size="sm" variant="ghost" aria-expanded={openIncome === item.id} aria-label={`View income for ${item.label}`} onClick={() => setOpenIncome((c) => (c === item.id ? null : item.id))}>
                            {openIncome === item.id ? 'Hide' : 'View'}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><th scope="row">All income</th><td className="meridian-chart__cell--numeric" data-testid="income-total">{exactSignedCellText(model.incomeMix.total)}</td><td /></tr></tfoot>
              </table>
            </ScrollRegion>
            {openItem !== null && <IncomeDrill model={model} item={openItem} onClose={() => setOpenIncome(null)} />}
          </>
        )}
      </Section>
    </>
  );
}

function NetWorthView({ model }: { readonly model: ReportsModel }): ReactElement {
  const nw = model.netWorth;
  const phone = useIsPhone();
  return (
    <>
      <Section id="reports-networth" title={withPeriod('Net worth', model, phone, ' · end of ')} intro="Cleared balances of every account, including archived ones. Credit cards and liabilities are liabilities; every other type is an asset.">
        <ReadoutRow minWidth="10rem" emphasis={true}>
          <Kpi label="Assets" value={nw.assets} testId="networth-assets" />
          <Kpi label="Liabilities" value={nw.liabilities} tone={nw.liabilities.isNegative() ? 'negative' : 'neutral'} testId="networth-liabilities" />
          <Kpi label="Net worth" value={nw.netWorth} tone={toneOfMoney(nw.netWorth)} testId="networth-total" />
          <Kpi label={`Change in ${periodName(model)}`} value={nw.change} signed={true} tone={toneOfMoney(nw.change)} testId="networth-change" />
        </ReadoutRow>
        <Link className="reports-link" to={`/net-worth?month=${model.month}`}>{phone ? 'Net-worth history' : 'Open the net-worth history'}</Link>
      </Section>
      <Section id="reports-networth-types" title="By account type" collapsible={true}>
        <ScrollRegion className="reports-table-wrap" label="Report table, scrolls sideways">
          <table className="meridian-chart__table" data-testid="networth-types">
            <caption>Cleared balance by account type as of <DateText value={String(nw.asOf)} /></caption>
            <thead><tr><th scope="col">Type</th>{!phone && <th scope="col">Class</th>}{!phone && <th scope="col" className="meridian-chart__cell--numeric">Accounts</th>}<th scope="col" className="meridian-chart__cell--numeric">Balance</th></tr></thead>
            <tbody>
              {nw.byType.map((row) => (
                <tr key={row.type}>
                  <th scope="row">{TYPE_LABELS[row.type] ?? row.type}</th>
                  {!phone && <td>{row.classification === 'asset' ? 'Asset' : 'Liability'}</td>}
                  {!phone && <td className="meridian-chart__cell--numeric">{row.accountCount}</td>}
                  <td className="meridian-chart__cell--numeric">{exactSignedCellText(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </Section>
      <Section id="reports-networth-accounts" title="By account" intro={`Each account's cleared balance at the end of ${periodName(model)} and its movement during the period.`}>
        <ScrollRegion className="reports-table-wrap" label="Report table, scrolls sideways">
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
                  <td><Link className="reports-link" aria-label={`View ${row.account.name} transactions`} to={transactionsDrillLink({ accountId: row.account.id, status: 'cleared', from: model.range.from, to: model.range.to })}>{phone ? <ChevronRight size={22} aria-hidden={true} /> : 'View'}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </Section>
    </>
  );
}

export function ReportsPage({ data }: { readonly data: ReportsData }): ReactElement {
  const phone = useIsPhone();
  // On a phone, Reports is the board's monthly list and one-period report. A link that names a view
  // (Money in/out from Home, or "More charts" from a report) keeps the detailed screens.
  const [params] = useSearchParams();
  if (phone && !params.has('view')) return <PhoneReports data={data} />;
  if (data.error !== null) {
    return (
      <>
        <Header data={data} />
        <div className="reports-page">
          <ErrorNote title="We couldn't load your reports" detail={data.error.message} />
          <div>
            <Button variant="secondary" onClick={data.retry}>
              Try again
            </Button>
          </div>
        </div>
      </>
    );
  }

  // Only the first load shows the skeleton; a month change keeps the last report until the next is ready.
  if (data.model === null) {
    return (
      <>
        <Header data={data} />
        <div className="reports-page" aria-busy="true" aria-live="polite">
          <div className="reports-loading">
            <span className="reports-visually-hidden">Loading reports…</span>
            <Skeleton width="100%" height={200} />
            <Skeleton width="100%" height={140} />
          </div>
        </div>
      </>
    );
  }

  const model = data.model;
  // `flow` is the phone Money in/out screen; wider screens show it as Income & cash flow.
  const view = data.view === 'flow' ? (phone ? 'flow' : 'cashflow') : data.view ?? 'spending';

  if (view === 'flow' && model.hasAnyTransaction) {
    return (
      <>
        <Header data={data} />
        <div className="reports-page reports-page--flow" aria-busy={data.loading}>
          <PhoneMoneyInOut model={model} data={data} monthControl={<MonthControl data={data} />} />
        </div>
      </>
    );
  }

  return (
    <>
    <Header
      data={data}
      intro="Where cleared money came from and went, by category and over time, and what you own and owe. Pending transactions are excluded."
      showViews={model.hasAnyTransaction}
    />
    <div className="reports-page" aria-busy={data.loading}>

      {!model.hasAnyTransaction ? (
        <EmptyState
          title="No spending to report yet"
          {...(phone ? {} : { guidance: 'Reports are built from your cleared transactions. Record or import transactions to see where your money goes.' })}
          action={<Link className="reports-link" to="/transactions">{phone ? 'Add transactions' : 'Go to transactions'}</Link>}
        />
      ) : (
        <>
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
    </>
  );
}
