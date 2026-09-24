/**
 * The Overview page — the Instrument's headline readout.
 *
 * One authoritative {@link OverviewModel} batched by {@link OverviewProvider}
 * feeds every section; nothing here re-derives money. The page is a set of
 * hairline-separated regions (no card grid) that compose the moment:
 *
 *   1. net worth — the exact signed headline with an explicit as-of date;
 *   2. account balances — current AND cleared kept as separate labelled columns
 *      (never conflated), each row a drill into the filtered transactions;
 *   3. current-month ordinary flow — income / spending / signed net, each a drill;
 *   4. budget pulse → `/budget` at the selected month;
 *   5. goal & availability pulse → `/goals` at the selected month;
 *   6. recent transactions — each row a drill that genuinely contains it.
 *
 * Roadmap Stage 17 makes it the finance dashboard: net worth at market value
 * beside the book figure, a six-month income/spending chart and savings rate,
 * spending by category, per-category budget and per-goal progress, the
 * portfolio, and the saved plan's long-run snapshot — all from the same model.
 *
 * Every number is the model's own `Money`; a section never does financial
 * arithmetic. The chart renders its exact table/text equivalent alongside it
 * (`FinancialLineChart`), so the SVG is never the sole representation.
 */

import type { ChangeEvent, ReactElement, ReactNode } from 'react';
import { Link } from 'react-router';
import { month, monthEndDate, monthStartDate, type Month } from '../../domain/budget/month';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import { Button, EmptyState, ErrorNote, MoneyText, Skeleton, Table, TBody, TD, TH, THead, TR } from '../../components/ui';
import { CashFlowChart, FinancialLineChart } from '../../components/charts';
import { basisPointsText } from '../../viz/format';
import {
  BudgetMeters,
  GoalMeters,
  InvestmentsSection,
  PlanSnapshotSection,
  SpendingSection,
} from './DashboardSections';
import type { OverviewModel } from './query';
import type { OverviewData } from './OverviewProvider';
import { transactionsDrillLink } from './links';
import './OverviewPage.css';

const MONTH_NAMES: readonly string[] = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Timezone-free `YYYY-MM` → "August 2026" (no Date, deterministic). */
function monthLabel(value: Month): string {
  const year = value.slice(0, 4);
  const index = Number(value.slice(5, 7)) - 1;
  return `${MONTH_NAMES[index] ?? value} ${year}`;
}

/** Timezone-free `YYYY-MM-DD` → "Aug 31, 2026". */
function dateLabel(value: CalendarDate): string {
  const year = value.slice(0, 4);
  const monthIndex = Number(value.slice(5, 7)) - 1;
  const day = Number(value.slice(8, 10));
  const abbr = (MONTH_NAMES[monthIndex] ?? '').slice(0, 3);
  return `${abbr} ${day}, ${year}`;
}

/** The section heading pattern: an `h2` + an optional quiet aside. */
function Section({
  id,
  title,
  intro,
  action,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  readonly action?: ReactElement;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <section className="overview-section" aria-labelledby={id}>
      <div className="overview-section__head">
        <div>
          <h2 id={id}>{title}</h2>
          {intro !== undefined && <p className="overview-section__intro">{intro}</p>}
        </div>
        {action !== undefined && <div className="overview-section__action">{action}</div>}
      </div>
      {children}
    </section>
  );
}

function MonthControl({ data }: { readonly data: OverviewData }): ReactElement {
  const selectMonth = (event: ChangeEvent<HTMLInputElement>): void => {
    if (event.target.value === '') return;
    try {
      data.gotoMonth(month(event.target.value));
    } catch {
      // The native month input already constrains the value; stay on the current month.
    }
  };
  return (
    <div className="overview-month-control" aria-label="Overview month controls">
      <Button size="sm" aria-label="Previous month" onClick={data.gotoPreviousMonth}>
        ‹
      </Button>
      <strong>{monthLabel(data.selected)}</strong>
      <Button size="sm" aria-label="Next month" onClick={data.gotoNextMonth}>
        ›
      </Button>
      <label className="overview-month-control__label" htmlFor="overview-month">
        Jump to month
      </label>
      <input
        id="overview-month"
        className="meridian-input"
        type="month"
        value={String(data.selected)}
        onChange={selectMonth}
      />
    </div>
  );
}

function NetWorthHeadline({ model }: { readonly model: OverviewModel }): ReactElement {
  // RC1 M2: the headline is labelled with the selected month-end, so it shows
  // the historical figure through that date. Today's all-dates figure (and
  // the market value, which prices today's holdings) are labelled as today's.
  const negative = model.monthEndNetWorth.isNegative();
  const laterActivity = !model.monthEndNetWorth.equals(model.netWorth);
  return (
    <div className="overview-networth">
      <div className="overview-networth__lead" data-testid="net-worth-headline">
        <span>Net worth</span>
        <MoneyText
          value={model.monthEndNetWorth}
          sign="auto"
          tone={negative ? 'negative' : 'positive'}
          testId="net-worth"
        />
        <small>As of {dateLabel(model.asOfDate)} · {model.currency} · cleared balances at book value</small>
        {laterActivity && (
          <small data-testid="net-worth-today">
            Today: <MoneyText value={model.netWorth} sign="auto" /> at book value, including cleared activity after {dateLabel(model.asOfDate)}
          </small>
        )}
      </div>
      {model.investments !== null && model.market.marketAccountCount > 0 && (
        <div className="overview-networth__market">
          <span>Today at market value</span>
          <MoneyText
            value={model.market.marketNetWorth}
            sign="auto"
            tone={model.market.marketNetWorth.isNegative() ? 'negative' : 'neutral'}
            testId="net-worth-market"
          />
          <small>
            Today&apos;s book value plus <MoneyText value={model.market.marketAdjustment} sign="signed" testId="net-worth-market-adjustment" /> from
            investments at their latest prices
            {model.market.partialAccountCount > 0 && ' (accounts missing a price stay at book value)'}.
          </small>
        </div>
      )}
      {negative && (
        <p className="overview-note overview-note--negative" role="status">
          Your net worth is negative: the cleared liabilities exceed your cleared assets. The
          signed value is shown honestly — it is not clamped or hidden.
        </p>
      )}
      <Link className="overview-link" to="/net-worth">
        Open the net-worth history →
      </Link>
    </div>
  );
}

function NetWorthSection({ model }: { readonly model: OverviewModel }): ReactElement {
  const sparse =
    model.history.earliestFactDate !== undefined &&
    model.history.earliestFactDate > monthStartDate(model.history.from);
  return (
    <Section
      id="net-worth-history"
      title="Net worth"
      intro="Cleared balances across every account, including liabilities and archived accounts."
    >
      <div className="overview-networth__chart">
        <NetWorthHeadline model={model} />
        <FinancialLineChart
          series={model.netWorthHistory}
          tableId="net-worth-history-table"
          title="Net worth over time"
          tableMaxHeight={264}
        />
        {sparse && (
          <p className="overview-note">
            Net worth is only meaningful from {dateLabel(model.history.earliestFactDate!)}, your
            earliest cleared transaction. Earlier months in this {model.history.months}-month range
            read as $0.00 — your ledger simply has no recorded activity there yet.
          </p>
        )}
      </div>
    </Section>
  );
}

function AccountsSection({ model }: { readonly model: OverviewModel }): ReactElement {
  return (
    <Section id="account-balances" title="Account balances" intro="Current includes pending; cleared is authoritative for reporting.">
      {model.accounts.length === 0 ? (
        <p className="overview-section__empty">No accounts yet — add one to start the ledger.</p>
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Account</TH>
              <TH>Type</TH>
              <TH numeric={true}>Current</TH>
              <TH numeric={true}>Cleared</TH>
              <TH>
                <span className="overview-visually-hidden">Drill</span>
              </TH>
            </tr>
          </THead>
          <TBody>
            {model.accounts.map((row) => (
              <TR key={row.account.id}>
                <TD>
                  {row.account.name}
                  {row.archived && <span className="overview-archived">Archived</span>}
                </TD>
                <TD>{row.account.type}</TD>
                <TD numeric={true}>
                  <MoneyText
                    value={row.currentBalance}
                    sign="auto"
                    tone={row.currentBalance.isNegative() ? 'negative' : 'neutral'}
                    testId={`balance-current-${row.account.id}`}
                  />
                </TD>
                <TD numeric={true}>
                  <MoneyText
                    value={row.clearedBalance}
                    sign="auto"
                    tone={row.clearedBalance.isNegative() ? 'negative' : 'neutral'}
                    testId={`balance-cleared-${row.account.id}`}
                  />
                </TD>
                <TD>
                  <Link
                    className="overview-link"
                    aria-label={`View ${row.account.name}`}
                    to={transactionsDrillLink({ accountId: row.account.id, status: 'cleared' })}
                  >
                    View
                  </Link>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {model.accounts.some((row) => row.account.type === 'investment') && (
        <Link className="overview-link" to="/investments">
          Investment holdings and market value →
        </Link>
      )}
    </Section>
  );
}

function FlowSection({ model, onSelectMonth }: { readonly model: OverviewModel; readonly onSelectMonth: (value: Month) => void }): ReactElement {
  const from = monthStartDate(model.month);
  const to = monthEndDate(model.month);
  const rows = [
    { label: 'Income', value: model.monthFlow.income, href: transactionsDrillLink({ kinds: ['income'], status: 'cleared', from, to }) },
    { label: 'Spending', value: model.monthFlow.spending, href: transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from, to }) },
    { label: 'Ordinary net', value: model.monthFlow.ordinaryNet, href: transactionsDrillLink({ kinds: ['income', 'expense'], status: 'cleared', from, to }) },
  ];
  return (
    <Section id="month-flow" title="Current-month flow" intro={`Cleared ordinary income, spending and signed net for ${monthLabel(model.month)}.`}>
      <CashFlowChart
        series={model.recentFlow}
        title={`Income and spending, last ${model.recentFlow.periods.length} months`}
        tableId="recent-flow-table"
        selected={model.month}
        onSelect={onSelectMonth}
        height={140}
        tableHidden={true}
      />
      <div className="overview-stats">
        {rows.map((row) => (
          <div key={row.label} className="overview-stat">
            <span>{row.label}</span>
            <MoneyText
              value={row.value}
              sign="auto"
              tone={row.value.isNegative() ? 'negative' : row.value.isPositive() ? 'positive' : 'neutral'}
              testId={`flow-${row.label.toLowerCase().replace(' ', '-')}`}
            />
            <Link className="overview-link" to={row.href}>
              View {row.label.toLowerCase()}
            </Link>
          </div>
        ))}
        <div className="overview-stat">
          <span>Savings rate</span>
          <strong className="num" data-testid="flow-savings-rate">
            {model.savingsRateBp === null ? '—' : basisPointsText(model.savingsRateBp)}
          </strong>
          <small>{model.savingsRateBp === null ? 'No cleared income this month' : 'Ordinary net ÷ income'}</small>
        </div>
      </div>
      <Link className="overview-link" to={`/reports?month=${model.month}`}>
        Open the spending report for {monthLabel(model.month)}
      </Link>
    </Section>
  );
}

function BudgetSection({ model, selected }: { readonly model: OverviewModel; readonly selected: Month }): ReactElement {
  return (
    <Section id="budget-pulse" title="Budget pulse" intro="Assigned, cleared spending, and the signed remaining for the selected month.">
      <div className="overview-stats">
        <div className="overview-stat">
          <span>Assigned</span>
          <MoneyText value={model.budgetPulse.assigned} testId="budget-assigned" />
        </div>
        <div className="overview-stat">
          <span>Spent</span>
          <MoneyText value={model.budgetPulse.spent} testId="budget-spent" />
        </div>
        <div className="overview-stat">
          <span>Remaining</span>
          <MoneyText
            value={model.budgetPulse.remaining}
            sign="auto"
            tone={model.budgetPulse.remaining.isNegative() ? 'negative' : 'neutral'}
            testId="budget-remaining"
          />
        </div>
        <div className="overview-stat">
          <span>Overspent categories</span>
          <strong className="num">{model.budgetPulse.overspentCount}</strong>
        </div>
      </div>
      <BudgetMeters model={model} />
      <Link className="overview-link" to={`/budget?month=${selected}`}>
        Open the budget for {monthLabel(selected)}
      </Link>
    </Section>
  );
}

function GoalSection({ model, selected }: { readonly model: OverviewModel; readonly selected: Month }): ReactElement {
  const availableNegative = model.goalPulse.availableToBudget.isNegative();
  return (
    <Section id="goal-pulse" title="Goals & availability" intro="The signed value is never hidden; capacity is the guidance figure, clamped at zero.">
      <div className="overview-stats">
        <div className="overview-stat">
          <span>Available to budget</span>
          <MoneyText
            value={model.goalPulse.availableToBudget}
            sign="auto"
            tone={availableNegative ? 'negative' : 'positive'}
            testId="available-to-budget"
          />
          <small>liquid cleared − budget remaining − goal allocations</small>
        </div>
        <div className="overview-stat">
          <span>Available capacity</span>
          <MoneyText value={model.goalPulse.availableCapacity} testId="available-capacity" />
        </div>
      </div>
      {availableNegative && (
        <p className="overview-note overview-note--negative" role="status">
          Reservations exceed cleared liquid funds. The signed availability stays visible;
          capacity is zero for guidance.
        </p>
      )}
      <GoalMeters model={model} />
      <Link className="overview-link" to={`/goals?month=${selected}`}>
        Open goals for {monthLabel(selected)}
      </Link>
    </Section>
  );
}

function RecentSection({ model }: { readonly model: OverviewModel }): ReactElement {
  const items = model.recentTransactions.items;
  return (
    <Section id="recent-transactions" title="Recent transactions" intro="The most recent records; each row drills into the filtered list.">
      {items.length === 0 ? (
        <p className="overview-section__empty">No transactions yet.</p>
      ) : (
        <ul className="overview-recent">
          {items.map((item) => {
            const tx = item.transaction;
            const payee = tx.memo !== undefined && tx.memo !== '' ? tx.memo : 'Ledger row';
            return (
              <li key={tx.id}>
                <div className="overview-recent__facts">
                  <span className="overview-recent__date num">{String(tx.date)}</span>
                  <span className="overview-recent__payee">{payee}</span>
                  <span className="overview-recent__account">
                    {item.account?.name ?? '—'}
                  </span>
                  <MoneyText
                    value={tx.amount}
                    sign="auto"
                    tone={tx.amount.isNegative() ? 'negative' : 'positive'}
                    align="right"
                  />
                </div>
                <Link
                  className="overview-link"
                  aria-label={`View ${payee}`}
                  to={transactionsDrillLink({
                    accountId: tx.accountId,
                    status: tx.status,
                    from: String(tx.date),
                    to: String(tx.date),
                  })}
                >
                  View
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

export function OverviewPage({ data }: { readonly data: OverviewData }): ReactElement {
  if (data.error !== null) {
    return (
      <div className="overview-page">
        <header className="overview-page__header">
          <div>
            <p className="eyebrow">The Instrument</p>
            <h1>Overview</h1>
          </div>
        </header>
        <ErrorNote
          title="We couldn't load your overview"
          detail={`${data.error.message} Reload the page to try again.`}
        />
      </div>
    );
  }

  if (data.loading || data.model === null) {
    return (
      <div className="overview-page" aria-busy="true" aria-live="polite">
        <header className="overview-page__header">
          <div>
            <p className="eyebrow">The Instrument</p>
            <h1>Overview</h1>
          </div>
          <div className="overview-page__header-actions">
            <MonthControl data={data} />
          </div>
        </header>
        <div className="overview-loading">
          <span className="overview-visually-hidden">Loading your overview…</span>
          <Skeleton width="30%" height={30} />
          <Skeleton width="100%" height={220} />
          <Skeleton width="100%" height={120} />
          <Skeleton width="100%" height={120} />
        </div>
      </div>
    );
  }

  const model = data.model;
  const brandNew = model.accounts.length === 0 && !model.history.hasAnyTransaction;

  return (
    <div className="overview-page">
      <header className="overview-page__header">
        <div>
          <p className="eyebrow">The Instrument</p>
          <h1>Overview</h1>
          <p className="overview-page__intro">
            One snapshot of where you stand — cleared, signed and never hidden.
          </p>
        </div>
        <div className="overview-page__header-actions">
          <MonthControl data={data} />
        </div>
      </header>

      {brandNew ? (
        <EmptyState
          title="No accounts yet"
          guidance="Balances, net worth and every report derive from your ledger. Add (or import) your first account to begin."
          action={<Link className="overview-link-button" to="/transactions">Create or import accounts</Link>}
        />
      ) : (
        <>
          <NetWorthSection model={model} />
          <div className="overview-grid">
            <FlowSection model={model} onSelectMonth={data.gotoMonth} />
            <SpendingSection model={model} />
            <BudgetSection model={model} selected={data.selected} />
            <GoalSection model={model} selected={data.selected} />
            <InvestmentsSection model={model} />
            <PlanSnapshotSection model={model} />
          </div>
          <AccountsSection model={model} />
          <RecentSection model={model} />
        </>
      )}
    </div>
  );
}