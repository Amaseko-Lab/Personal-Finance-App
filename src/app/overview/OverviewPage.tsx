/**
 * The Overview page (desktop and tablet, 768px and up; phones get MobileHome).
 *
 * One authoritative {@link OverviewModel} batched by {@link OverviewProvider}
 * feeds every section; nothing here re-derives money. Design round 4 gives it
 * one lead and plain sections (a heading, a hairline, rows; no panels):
 *
 *   1. the lead: left to spend, the per-day hint, one meter, the single
 *      biggest budget problem, and the month's flow rows (each a drill);
 *   2. net worth at the selected month-end, its change, and the history as a
 *      chart or a table (one at a time; the table is always in the
 *      accessibility tree), starting at the first recorded month;
 *   3. Budget | Recent;
 *   4. Where the money went | Income and spending, last 6 months;
 *   5. Goals | Accounts;
 *   6. Plan | Investments.
 *
 * Every number is the model's own `Money`; a section never does financial
 * arithmetic. Longer explanations sit behind info buttons.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { ArrowDown, ArrowUp, CircleAlert, Plus } from 'lucide-react';
import { monthEndDate, monthStartDate, shiftMonth, type Month } from '../../domain/budget/month';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import {
  Button,
  ErrorNote,
  InfoTip,
  Meter,
  MonthNav,
  MoneyText,
  Readout,
  ReadoutRow,
  Skeleton,
} from '../../components/ui';
import { ADD_TRANSACTION_STATE, PageHeader } from '../shell/AppShell';
import { CashFlowChart, FinancialLineChart } from '../../components/charts';
import type { MoneyTimeSeries } from '../../viz/models';
import { basisPointsText } from '../../viz/format';
import {
  BudgetMeters,
  DashboardCard,
  GoalMeters,
  InvestmentsSection,
  PlanSnapshotSection,
  SpendingSection,
  budgetTone,
  shortMonthLabel,
} from './DashboardSections';
import type { OverviewModel } from './query';
import type { OverviewData } from './OverviewProvider';
import type { TransactionListItem } from '../transactions/query';
import { transactionsDrillLink } from './links';
import { dailyAllowance } from './daily-allowance';
import { accountTypeLabel } from '../format/account-types';
import { DateText } from '../format/DateText';
import { monthStatusLine } from '../format/dates';
import './OverviewPage.css';
import { FirstRunWelcome, NoTransactionsState } from '../transactions/FirstRunWelcome';
import { UpcomingBillsList } from '../recurring/UpcomingBills';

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

/** Visually hidden text that completes a row link's accessible name with what it opens. */
function Opens({ children }: { readonly children: string }): ReactElement {
  return <span className="overview-visually-hidden">{`, ${children}`}</span>;
}

function MonthControl({ data }: { readonly data: OverviewData }): ReactElement {
  return (
    <MonthNav
      id="overview-month"
      label="Overview month controls"
      value={String(data.selected)}
      display={monthLabel(data.selected)}
      onPrevious={data.gotoPreviousMonth}
      onNext={data.gotoNextMonth}
      onSelect={data.gotoMonth}
    />
  );
}

/** The one Overview header, shared by the error, loading and loaded states. */
function OverviewHeader({ data }: { readonly data: OverviewData }): ReactElement {
  const model = data.model;
  const recorded = model !== null && (!model.monthFlow.income.isZero() || !model.monthFlow.spending.isZero());
  return (
    <PageHeader
      title="Overview"
      {...(model !== null && data.error === null ? { description: monthStatusLine(String(data.selected), new Date(), recorded) } : {})}
      {...(data.error === null
        ? {
          actions: (
            <div className="overview-header-actions">
              <MonthControl data={data} />
              {/* The page's one primary button: the same add flow as the Transactions page's button. */}
              <Link className="meridian-btn meridian-btn--primary meridian-btn--md" to="/transactions" state={ADD_TRANSACTION_STATE}>
                <Plus size={18} aria-hidden={true} />
                Add transaction
              </Link>
            </div>
          ),
        }
        : {})}
    />
  );
}

/**
 * The lead: left to spend this month, how much of the budget is used, the one
 * budget problem worth a look, and the cleared flow rows.
 */
function LeadSection({ model }: { readonly model: OverviewModel }): ReactElement {
  const from = monthStartDate(model.month);
  const to = monthEndDate(model.month);
  const pulse = model.budgetPulse;
  const daily = dailyAllowance(model.month, pulse.remaining, new Date());
  const rows = [
    { label: 'Income', testId: 'flow-income', value: model.monthFlow.income, href: transactionsDrillLink({ kinds: ['income'], status: 'cleared', from, to }) },
    { label: 'Spending', testId: 'flow-spending', value: model.monthFlow.spending, href: transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from, to }) },
    { label: 'Cash flow', testId: 'flow-ordinary-net', value: model.monthFlow.ordinaryNet, href: transactionsDrillLink({ kinds: ['income', 'expense'], status: 'cleared', from, to }) },
  ];
  // Budget rows come overspent first, so the first overspent row is the biggest problem's place in line.
  const problem = model.budgetRows.find((row) => row.isOverspent);
  return (
    <section className="overview-lead m-card" aria-labelledby="overview-lead-title">
      <div className="overview-lead__main">
        <div className="overview-label-row">
          <h2 id="overview-lead-title" className="overview-label">Left to spend</h2>
          <InfoTip label={`${shortMonthLabel(model.month)} figures`}>
            Left to spend is this month&apos;s budget minus its cleared spending. Income, spending and cash flow
            count cleared transactions only; transfers between your accounts are not counted. Savings rate is cash
            flow ÷ income.
          </InfoTip>
        </div>
        <div className="overview-lead__figure">
          <MoneyText
            value={pulse.remaining}
            sign="auto"
            tone={pulse.remaining.isNegative() ? 'negative' : 'neutral'}
            testId="budget-remaining"
          />
        </div>
        {daily !== null && (
          <p className="overview-lead__hint" data-testid="daily-allowance">
            <MoneyText value={daily.amount} /> a day {daily.days === 1 ? 'for the rest of today' : `for the next ${daily.days} days`}
          </p>
        )}
        {pulse.usedBp !== null && (
          <div className="overview-lead__meter">
            <Meter
              label="Budget used this month"
              valueBp={pulse.usedBp}
              tone={budgetTone({ isOverspent: pulse.remaining.isNegative(), usedBp: pulse.usedBp })}
              valueText={`${basisPointsText(pulse.usedBp)} used`}
            />
            <p className="overview-lead__caption num">
              <span><MoneyText value={pulse.spent} testId="budget-spent" /> spent</span>
              <span>of <MoneyText value={pulse.available} /> available</span>
            </p>
          </div>
        )}
        {problem !== undefined && (
          <p className="overview-problem">
            <CircleAlert className="overview-problem__icon" size={20} aria-hidden={true} />
            <span>{problem.name} is <MoneyText value={problem.remaining.negated()} tone="negative" /> over budget</span>
            <Link
              className="overview-link"
              to={transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from, to, categoryId: problem.categoryId })}
            >
              See the purchases
            </Link>
          </p>
        )}
      </div>
      <ul className="overview-flow" aria-label={`Cleared flow in ${monthLabel(model.month)}`}>
        {rows.map((row) => (
          <li key={row.label}>
            <Link className="overview-flow__row" to={row.href}>
              <span className="overview-flow__label">{row.label}</span>{' '}
              <MoneyText
                value={row.value}
                sign="auto"
                tone={row.value.isNegative() ? 'negative' : row.value.isPositive() && row.label !== 'Spending' ? 'positive' : 'neutral'}
                testId={row.testId}
              />
              <Opens>view the transactions</Opens>
            </Link>
          </li>
        ))}
        <li>
          <div className="overview-flow__row">
            <span className="overview-flow__label">
              Savings rate
              {model.savingsRateBp === null && <small className="overview-flow__note">No cleared income this month</small>}
            </span>
            <span className="num" data-testid="flow-savings-rate">
              {model.savingsRateBp === null ? '—' : basisPointsText(model.savingsRateBp)}
            </span>
          </div>
        </li>
      </ul>
    </section>
  );
}

/** The selected month's own movement: an arrow icon, the sign and the colour together (never colour alone). */
function NetWorthChange({ model }: { readonly model: OverviewModel }): ReactElement | null {
  const change = model.netWorthHistory.points.at(-1)?.change;
  if (change === undefined) return null;
  const tone = change.isNegative() ? 'negative' : change.isPositive() ? 'positive' : 'neutral';
  const since = MONTH_NAMES[Number(shiftMonth(model.month, -1).slice(5, 7)) - 1];
  const Arrow = change.isNegative() ? ArrowDown : ArrowUp;
  return (
    <span className={`overview-change overview-change--${tone}`} data-testid="net-worth-change">
      {change.isZero() ? 'No change' : <><Arrow size={16} aria-hidden={true} /><MoneyText value={change} sign="signed" tone={tone} /></>} since {since}
    </span>
  );
}

/**
 * The history from the first recorded month on: months before the first
 * cleared record would only show zero, then a cliff. Trimmed here, for display;
 * the model keeps the full window.
 */
function recordedHistory(model: OverviewModel): MoneyTimeSeries {
  const first = model.history.earliestFactDate;
  if (first === undefined) return model.netWorthHistory;
  return { ...model.netWorthHistory, points: model.netWorthHistory.points.filter((point) => point.sourcePeriod.to >= first) };
}

function NetWorthSection({ model }: { readonly model: OverviewModel }): ReactElement {
  // F-M2b: the headline is labelled with the selected month-end, so it shows
  // the figure through that date. Today's all-dates figure (and the market
  // value, which prices today's holdings) are labelled as today's.
  // The headline stays neutral even when negative; the sign and the status line carry it.
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const history = recordedHistory(model);
  // The chart draws at its column's real width, so its labels are never scaled down.
  const plot = useRef<HTMLDivElement>(null);
  const [plotWidth, setPlotWidth] = useState<number>();
  useEffect(() => {
    const element = plot.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined && entry.contentRect.width >= 320) setPlotWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const months = history.points.length;
  const negative = model.monthEndNetWorth.isNegative();
  const laterActivity = !model.monthEndNetWorth.equals(model.netWorth);
  const showMarket = model.investments !== null && model.market.marketAccountCount > 0;
  return (
    <section className="overview-networth m-card" aria-labelledby="net-worth-history">
      <div className="overview-networth__head">
        <div className="overview-networth__lead" data-testid="net-worth-headline">
          <div className="overview-label-row">
            <h2 id="net-worth-history" className="overview-label">Net worth</h2>
            <InfoTip label="net worth">
              Cleared balances across every account at book value, including liabilities and archived accounts.
              {model.history.earliestFactDate !== undefined && (
                <> Your records start on {dateLabel(model.history.earliestFactDate)}, your first cleared transaction, so the
                  history shows the {months} {months === 1 ? 'month' : 'months'} from then to {monthLabel(model.month)}.</>
              )}
              {showMarket && model.market.partialAccountCount > 0 && ' Investment accounts missing a price stay at book value in the market figure.'}
            </InfoTip>
          </div>
          <div className="overview-networth__figures">
            <span className="overview-networth__figure"><MoneyText value={model.monthEndNetWorth} sign="auto" testId="net-worth" /></span>
            <NetWorthChange model={model} />
          </div>
          <small>As of {dateLabel(model.asOfDate)} · {model.currency}</small>
          {laterActivity && (
            <small data-testid="net-worth-today">
              Today: <MoneyText value={model.netWorth} sign="auto" /> at book value, including cleared activity after {dateLabel(model.asOfDate)}
            </small>
          )}
        </div>
        <div className="overview-toggle" role="group" aria-label="Show the net-worth history as">
          <Button size="sm" variant="ghost" aria-pressed={view === 'chart'} onClick={() => setView('chart')}>Chart</Button>
          <Button size="sm" variant="ghost" aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</Button>
        </div>
      </div>
      {negative && (
        <p className="overview-warn" role="status">
          Your net worth is negative: your cleared debts are larger than your cleared assets.
        </p>
      )}
      <div ref={plot} className={`overview-networth__history overview-networth__history--${view}`}>
        {/* Chart view: the exact table stays in the accessibility tree, visually hidden.
            Table view: the table shows and the plot is hidden. Never both on screen. */}
        <FinancialLineChart
          key={view} // remount so the shown table opens on its newest rows
          series={history}
          tableId="net-worth-history-table"
          title="Net worth over time"
          tableHidden={view === 'chart'}
          tableMaxHeight={264}
          {...(plotWidth !== undefined ? { width: plotWidth } : {})}
        />
      </div>
      {showMarket && (
        <p className="overview-quiet">
          Today at market value{' '}
          <MoneyText
            value={model.market.marketNetWorth}
            sign="auto"
            tone={model.market.marketNetWorth.isNegative() ? 'negative' : 'neutral'}
            testId="net-worth-market"
          />
          , with <MoneyText value={model.market.marketAdjustment} sign="signed" testId="net-worth-market-adjustment" /> from investments at their latest prices
        </p>
      )}
      <Link className="overview-link" to="/net-worth">
        Open the net-worth history →
      </Link>
    </section>
  );
}

function recentDetail(item: TransactionListItem, names: ReadonlyMap<string, string>): { readonly text: string; readonly needsCategory: boolean } {
  const tx = item.transaction;
  if (tx.kind === 'transfer') return { text: 'Transfer', needsCategory: false };
  if (item.isSplit) return { text: 'Split', needsCategory: false };
  if (tx.categoryId !== undefined) return { text: names.get(tx.categoryId) ?? item.account?.name ?? '—', needsCategory: false };
  if (tx.kind === 'expense' || tx.kind === 'income') return { text: 'Needs a category', needsCategory: true };
  return { text: item.account?.name ?? '—', needsCategory: false };
}

function RecentSection({ model }: { readonly model: OverviewModel }): ReactElement {
  const items = model.recentTransactions.items;
  const names = model.categoryNames;
  return (
    <DashboardCard
      id="recent-transactions"
      title="Recent"
      action={<Link className="overview-link" to="/transactions">All transactions</Link>}
    >
      {items.length === 0 ? (
        <p className="overview-section__empty">No transactions yet.</p>
      ) : (
        <ul className="overview-list" aria-label="Recent transactions">
          {items.map((item) => {
            const tx = item.transaction;
            const payee = tx.memo !== undefined && tx.memo !== '' ? tx.memo : 'No description';
            const detail = recentDetail(item, names);
            return (
              <li key={tx.id}>
                <Link
                  className="overview-list__row"
                  to={transactionsDrillLink({
                    accountId: tx.accountId,
                    status: tx.status,
                    from: String(tx.date),
                    to: String(tx.date),
                  })}
                >
                  <span className="overview-list__main">
                    <span className="overview-list__name">{payee}</span>{' '}
                    <span className="overview-list__detail">
                      <DateText value={String(tx.date)} /> ·{' '}
                      <span className={detail.needsCategory ? 'overview-needs-category' : undefined}>{detail.text}</span>
                    </span>
                  </span>{' '}
                  <MoneyText value={tx.amount} sign="auto" tone={tx.kind === 'transfer' ? 'muted' : tx.amount.isNegative() ? 'spending' : 'positive'} />
                  <Opens>view in transactions</Opens>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </DashboardCard>
  );
}

function AccountsSection({ model }: { readonly model: OverviewModel }): ReactElement {
  return (
    <DashboardCard
      id="account-balances"
      title="Accounts"
      info="Balances include pending transactions. When the cleared balance (settled transactions only, what reports use) is different, it is shown under the account."
    >
      {model.accounts.length === 0 ? (
        <p className="overview-section__empty">No accounts yet — add one to start the ledger.</p>
      ) : (
        <ul className="overview-list" aria-label="Account balances">
          {model.accounts.map((row) => (
            <li key={row.account.id}>
              <Link
                className="overview-list__row overview-list__row--account"
                to={transactionsDrillLink({ accountId: row.account.id, status: 'cleared' })}
              >
                {/* Reading order: name, type, current balance, then the cleared detail when it differs. */}
                <span className="overview-list__main">
                  <span className="overview-list__name">{row.account.name}</span>{' '}
                  <span className="overview-list__kind">{accountTypeLabel(row.account.type)}</span>
                  {row.archived && <> <span className="overview-archived">Archived</span></>}
                </span>{' '}
                <MoneyText
                  value={row.currentBalance}
                  sign="auto"
                  tone={row.currentBalance.isNegative() ? 'negative' : 'neutral'}
                  testId={`balance-current-${row.account.id}`}
                />
                {!row.clearedBalance.equals(row.currentBalance) && (
                  <>
                    {' '}
                    <span className="overview-list__detail">
                      cleared{' '}
                      <MoneyText
                        value={row.clearedBalance}
                        sign="auto"
                        tone={row.clearedBalance.isNegative() ? 'negative' : 'neutral'}
                        testId={`balance-cleared-${row.account.id}`}
                      />
                    </span>
                  </>
                )}
                <Opens>view cleared transactions</Opens>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {model.accounts.some((row) => row.account.type === 'investment') && (
        <Link className="overview-link" to="/investments">
          Investment holdings and market value →
        </Link>
      )}
    </DashboardCard>
  );
}

function BudgetSection({ model, selected }: { readonly model: OverviewModel; readonly selected: Month }): ReactElement {
  const overspent = model.budgetPulse.overspentCount;
  return (
    <DashboardCard
      id="budget-pulse"
      title="Budget"
      info="Cleared spending against each category's budget, overspent categories first."
      action={<Link className="overview-link" to={`/budget?month=${selected}`}>Open budget</Link>}
      intro={
        <>
          <MoneyText value={model.budgetPulse.assigned} testId="budget-assigned" /> assigned ·{' '}
          <span data-testid="budget-overspent-count">{overspent === 0 ? 'none' : overspent} overspent</span>
        </>
      }
    >
      <BudgetMeters model={model} />
    </DashboardCard>
  );
}

function FlowSection({ model, onSelectMonth }: { readonly model: OverviewModel; readonly onSelectMonth: (value: Month) => void }): ReactElement {
  const title = `Income and spending, last ${model.recentFlow.periods.length} months`;
  return (
    <DashboardCard
      id="recent-flow"
      title={title}
      action={<Link className="overview-link" to={`/reports?month=${model.month}`}>Open the spending report for {monthLabel(model.month)}</Link>}
    >
      <div className="overview-flow-chart">
        <CashFlowChart
          series={model.recentFlow}
          title={title}
          tableId="recent-flow-table"
          selected={model.month}
          onSelect={onSelectMonth}
          height={140}
          tableHidden={true}
        />
      </div>
    </DashboardCard>
  );
}

function GoalSection({ model, selected }: { readonly model: OverviewModel; readonly selected: Month }): ReactElement {
  const availableNegative = model.goalPulse.availableToBudget.isNegative();
  return (
    <DashboardCard
      id="goal-pulse"
      title="Goals"
      info={
        <>
          Available to budget is cleared checking, savings and cash, minus what is left in this month&apos;s budget,
          minus what is saved for goals. Available for goals is the same, or zero when that is negative; goal
          suggestions use it.
        </>
      }
      action={<Link className="overview-link" to={`/goals?month=${selected}`}>Open goals</Link>}
    >
      <ReadoutRow minWidth="12rem">
        <Readout
          label="Available to budget"
          value={
            <MoneyText
              value={model.goalPulse.availableToBudget}
              sign="auto"
              tone={availableNegative ? 'negative' : 'positive'}
              testId="available-to-budget"
            />
          }
        />
        <Readout
          label="Available for goals"
          value={<MoneyText value={model.goalPulse.availableCapacity} testId="available-capacity" />}
        />
      </ReadoutRow>
      {availableNegative && (
        <p className="overview-warn" role="status">
          {model.goalPulse.liquidCleared.isNegative()
            ? 'Your cleared money in checking, savings and cash adds up to less than zero, so nothing is available for goals.'
            : 'Your budget and goals have set aside more than the cleared money in checking, savings and cash, so nothing is available for goals.'}
        </p>
      )}
      <GoalMeters model={model} />
    </DashboardCard>
  );
}

function BillsSection({ model }: { readonly model: OverviewModel }): ReactElement | null {
  if (model.upcomingBills === null) return null;
  return (
    <DashboardCard id="upcoming-bills" title="Upcoming bills" intro={`Repeating bills still to pay in ${monthLabel(model.month)}. Nothing is added to your transactions until you confirm it.`}>
      <UpcomingBillsList bills={model.upcomingBills} accounts={model.accounts.map((row) => row.account)} categories={model.categories} />
    </DashboardCard>
  );
}

export function OverviewPage({ data }: { readonly data: OverviewData }): ReactElement {
  if (data.error !== null) {
    return (
      <>
        <OverviewHeader data={data} />
        <div className="overview-page">
          <ErrorNote
            title="We couldn't load your overview"
            detail={`${data.error.message} Reload the page to try again.`}
          />
        </div>
      </>
    );
  }

  if (data.loading || data.model === null) {
    return (
      <>
        <OverviewHeader data={data} />
        <div className="overview-page" aria-busy="true" aria-live="polite">
          <div className="overview-loading">
            <span className="overview-visually-hidden">Loading your overview…</span>
            <Skeleton width="30%" height={30} />
            <Skeleton width="60%" height={68} />
            <Skeleton width="100%" height={200} />
            <Skeleton width="100%" height={120} />
          </div>
        </div>
      </>
    );
  }

  const model = data.model;
  const brandNew = model.accounts.length === 0 && !model.history.hasAnyTransaction;

  return (
    <>
    <OverviewHeader data={data} />
    <div className="overview-page">
      {brandNew ? (
        <FirstRunWelcome />
      ) : !model.history.hasAnyTransaction ? <>
        <NoTransactionsState />
        {model.investments !== null && <Link className="overview-link" to="/investments">Investment holdings and market value →</Link>}
      </> : (
        <>
          <LeadSection model={model} />
          <NetWorthSection model={model} />
          <div className="overview-row">
            <BudgetSection model={model} selected={data.selected} />
            <RecentSection model={model} />
          </div>
          {model.upcomingBills !== null && (
            <div className="overview-row">
              <BillsSection model={model} />
            </div>
          )}
          <div className="overview-row">
            <SpendingSection model={model} />
            <FlowSection model={model} onSelectMonth={data.gotoMonth} />
          </div>
          <div className="overview-row">
            <GoalSection model={model} selected={data.selected} />
            <AccountsSection model={model} />
          </div>
          <div className="overview-row">
            <PlanSnapshotSection model={model} />
            <InvestmentsSection model={model} />
          </div>
        </>
      )}
    </div>
    </>
  );
}
