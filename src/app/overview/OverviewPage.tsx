/**
 * The Overview page — the Instrument's headline readout.
 *
 * One authoritative {@link OverviewModel} batched by {@link OverviewProvider}
 * feeds every section; nothing here re-derives money. Design round 3 lays the
 * panels out in rows of two (wide beside narrow), stacking below ~920px:
 *
 *   1. net worth (exact signed headline, as-of date, change since last month)
 *      beside the month at a glance (left to spend, budget used, cleared flow,
 *      the first overspent category);
 *   2. where the money went beside the budget meters → `/budget`;
 *   3. recent transactions beside account balances (current AND cleared kept
 *      as separate labelled columns, never conflated);
 *   4. goals and availability → `/goals` beside the plan snapshot;
 *   5. investments, when there is an investment account.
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

import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router';
import { monthEndDate, monthStartDate, shiftMonth, type Month } from '../../domain/budget/month';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import {
  Callout,
  DeltaText,
  ErrorNote,
  Meter,
  MonthNav,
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
import { PageHeader } from '../shell/AppShell';
import { CashFlowChart, FinancialLineChart } from '../../components/charts';
import { basisPointsText } from '../../viz/format';
import {
  BudgetMeters,
  GoalMeters,
  InvestmentsSection,
  PlanSnapshotSection,
  SpendingSection,
  budgetTone,
  shortMonthLabel,
} from './DashboardSections';
import type { OverviewModel } from './query';
import type { OverviewData } from './OverviewProvider';
import { transactionsDrillLink } from './links';
import { accountTypeLabel } from '../format/account-types';
import { DateText } from '../format/DateText';
import { monthStatusLine } from '../format/dates';
import './OverviewPage.css';
import { FirstRunWelcome, NoTransactionsState } from '../transactions/FirstRunWelcome';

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

/** One Overview panel: an `h2` + an optional quiet aside. `wide` takes the larger share of its row. */
function Section({
  id,
  title,
  intro,
  action,
  wide = false,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  readonly action?: ReactElement;
  readonly wide?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <section className={`overview-section${wide ? ' overview-section--wide' : ''}`} aria-labelledby={id}>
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
      {...(data.error === null ? { actions: <MonthControl data={data} /> } : {})}
    />
  );
}

/** The selected month's own movement, coloured and with an arrow (never colour alone). */
function NetWorthChange({ model }: { readonly model: OverviewModel }): ReactElement | null {
  const change = model.netWorthHistory.points.at(-1)?.change;
  if (change === undefined) return null;
  const tone = change.isNegative() ? 'negative' : change.isPositive() ? 'positive' : 'neutral';
  const since = MONTH_NAMES[Number(shiftMonth(model.month, -1).slice(5, 7)) - 1];
  return (
    <span className={`overview-change overview-change--${tone}`} data-testid="net-worth-change">
      {change.isZero() ? 'No change' : <DeltaText value={change} />} since {since}
    </span>
  );
}

function NetWorthHeadline({ model }: { readonly model: OverviewModel }): ReactElement {
  // F-M2b: the headline is labelled with the selected month-end, so it shows
  // the figure through that date. Today's all-dates figure (and the market
  // value, which prices today's holdings) are labelled as today's.
  // The headline stays neutral even when negative; the sign and the callout carry it.
  const negative = model.monthEndNetWorth.isNegative();
  const laterActivity = !model.monthEndNetWorth.equals(model.netWorth);
  return (
    <div className="overview-networth">
      <div className="overview-networth__lead" data-testid="net-worth-headline">
        <MoneyText value={model.monthEndNetWorth} sign="auto" testId="net-worth" />
        <NetWorthChange model={model} />
        <small>As of {dateLabel(model.asOfDate)} · {model.currency} · cleared balances at book value</small>
        {laterActivity && (
          <small data-testid="net-worth-today">
            Today: <MoneyText value={model.netWorth} sign="auto" /> at book value, including cleared activity after {dateLabel(model.asOfDate)}
          </small>
        )}
      </div>
      {model.investments !== null && model.market.marketAccountCount > 0 && (
        <ReadoutRow minWidth="18rem">
          <Readout
            label="Today at market value"
            value={
              <MoneyText
                value={model.market.marketNetWorth}
                sign="auto"
                tone={model.market.marketNetWorth.isNegative() ? 'negative' : 'neutral'}
                testId="net-worth-market"
              />
            }
            note={
              <>
                Today&apos;s book value plus <MoneyText value={model.market.marketAdjustment} sign="signed" testId="net-worth-market-adjustment" /> from
                investments at their latest prices
                {model.market.partialAccountCount > 0 && ' (accounts missing a price stay at book value)'}.
              </>
            }
          />
        </ReadoutRow>
      )}
      {negative && (
        <Callout tone="negative" role="status">
          Your net worth is negative: your cleared debts are larger than your cleared assets.
        </Callout>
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
      wide={true}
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
          <Callout tone="info">
            Your records start on {dateLabel(model.history.earliestFactDate!)}, your first cleared
            transaction. Earlier months in this {model.history.months}-month chart show zero because
            nothing was recorded then.
          </Callout>
        )}
      </div>
    </Section>
  );
}

function AccountsSection({ model }: { readonly model: OverviewModel }): ReactElement {
  return (
    <Section id="account-balances" title="Account balances" intro="Current includes pending transactions. Cleared counts only settled ones and is what reports use.">
      {model.accounts.length === 0 ? (
        <p className="overview-section__empty">No accounts yet — add one to start the ledger.</p>
      ) : (
        <Table className="overview-accounts-table">
          <THead>
            <tr>
              <TH>Account</TH>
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
                  <span className="overview-account__name">
                    {row.account.name}
                    {row.archived && <span className="overview-archived">Archived</span>}
                  </span>
                  <span className="overview-account__type">{accountTypeLabel(row.account.type)}</span>
                </TD>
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

/**
 * The selected month at a glance: what is left to spend, how much of the
 * budget is used, the cleared flow, and the one budget problem worth a look.
 */
function ThisMonthSection({ model, onSelectMonth }: { readonly model: OverviewModel; readonly onSelectMonth: (value: Month) => void }): ReactElement {
  const from = monthStartDate(model.month);
  const to = monthEndDate(model.month);
  const pulse = model.budgetPulse;
  const rows = [
    { label: 'Income', testId: 'flow-income', value: model.monthFlow.income, href: transactionsDrillLink({ kinds: ['income'], status: 'cleared', from, to }) },
    { label: 'Spending', testId: 'flow-spending', value: model.monthFlow.spending, href: transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from, to }) },
    { label: 'Cash flow', testId: 'flow-ordinary-net', value: model.monthFlow.ordinaryNet, href: transactionsDrillLink({ kinds: ['income', 'expense'], status: 'cleared', from, to }) },
  ];
  // Budget rows come overspent first, so the first overspent row is the biggest problem's place in line.
  const problem = model.budgetRows.find((row) => row.isOverspent);
  return (
    <Section
      id="month-flow"
      title={`${shortMonthLabel(model.month)} at a glance`}
      intro="Cleared income and spending. Transfers between your accounts are not counted."
    >
      <div className="overview-lead">
        <span className="overview-lead__label">Left to spend</span>
        <MoneyText
          value={pulse.remaining}
          sign="auto"
          tone={pulse.remaining.isNegative() ? 'negative' : 'neutral'}
          testId="budget-remaining"
        />
      </div>
      {pulse.usedBp !== null && (
        <div className="overview-glance-meter">
          <Meter
            label="Budget used this month"
            valueBp={pulse.usedBp}
            tone={budgetTone({ isOverspent: pulse.remaining.isNegative(), usedBp: pulse.usedBp })}
            valueText={`${basisPointsText(pulse.usedBp)} used`}
          />
          <p className="overview-glance-meter__caption num">
            <span><MoneyText value={pulse.spent} testId="budget-spent" /> spent</span>
            <span>of <MoneyText value={pulse.available} /> available</span>
          </p>
        </div>
      )}
      <ul className="overview-rows" aria-label={`Cleared flow in ${monthLabel(model.month)}`}>
        {rows.map((row) => (
          <li key={row.label}>
            <span>{row.label}</span>
            <MoneyText
              value={row.value}
              sign="auto"
              tone={row.value.isNegative() ? 'negative' : row.value.isPositive() && row.label !== 'Spending' ? 'positive' : 'neutral'}
              testId={row.testId}
            />
            <Link className="overview-link" aria-label={`View ${row.label.toLowerCase()}`} to={row.href}>
              View
            </Link>
          </li>
        ))}
        <li>
          <span>
            Savings rate
            <small className="overview-rows__note">
              {model.savingsRateBp === null ? 'No cleared income this month' : 'Cash flow ÷ income'}
            </small>
          </span>
          <span className="num" data-testid="flow-savings-rate">
            {model.savingsRateBp === null ? '—' : basisPointsText(model.savingsRateBp)}
          </span>
          <span />
        </li>
      </ul>
      {problem !== undefined && (
        <Callout tone="negative" title={<>{problem.name} is <MoneyText value={problem.remaining.negated()} /> over budget</>}>
          <Link
            className="overview-link"
            to={transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from, to, categoryId: problem.categoryId })}
          >
            See the purchases
          </Link>
        </Callout>
      )}
      <CashFlowChart
        series={model.recentFlow}
        title={`Income and spending, last ${model.recentFlow.periods.length} months`}
        tableId="recent-flow-table"
        selected={model.month}
        onSelect={onSelectMonth}
        height={140}
        tableHidden={true}
      />
      <Link className="overview-link" to={`/reports?month=${model.month}`}>
        Open the spending report for {monthLabel(model.month)}
      </Link>
    </Section>
  );
}

function BudgetSection({ model, selected }: { readonly model: OverviewModel; readonly selected: Month }): ReactElement {
  return (
    <Section id="budget-pulse" title="Budget" intro="Cleared spending against each category's budget, overspent first.">
      <ReadoutRow minWidth="8.5rem">
        <Readout label="Assigned" value={<MoneyText value={model.budgetPulse.assigned} testId="budget-assigned" />} />
        <Readout label="Overspent categories" value={<span className="num">{model.budgetPulse.overspentCount}</span>} />
      </ReadoutRow>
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
    <Section id="goal-pulse" title="Goals & availability" intro="Money in checking, savings and cash that is not yet set aside for this month's budget or your goals.">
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
          note="Cleared checking, savings and cash − budget left − saved for goals"
        />
        <Readout
          label="Available for goals"
          value={<MoneyText value={model.goalPulse.availableCapacity} testId="available-capacity" />}
          note="Available to budget, or zero when that is negative. Goal suggestions use this."
        />
      </ReadoutRow>
      {availableNegative && (
        <Callout tone="negative" role="status">
          {model.goalPulse.liquidCleared.isNegative()
            ? 'Your cleared money in checking, savings and cash adds up to less than zero, so nothing is available for goals.'
            : 'Your budget and goals have set aside more than the cleared money in checking, savings and cash, so nothing is available for goals.'}
        </Callout>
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
    <Section id="recent-transactions" title="Recent transactions" intro="The most recent records; each row drills into the filtered list." wide={true}>
      {items.length === 0 ? (
        <p className="overview-section__empty">No transactions yet.</p>
      ) : (
        <ul className="overview-recent">
          {items.map((item) => {
            const tx = item.transaction;
            const payee = tx.memo !== undefined && tx.memo !== '' ? tx.memo : 'No description';
            return (
              <li key={tx.id}>
                <div className="overview-recent__facts">
                  <DateText className="overview-recent__date num" value={String(tx.date)} />
                  <span className="overview-recent__payee">{payee}</span>
                  <span className="overview-recent__account">
                    {item.account?.name ?? '—'}
                  </span>
                  <MoneyText
                    value={tx.amount}
                    sign="auto"
                    tone={tx.amount.isNegative() ? 'spending' : 'positive'}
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
            <Skeleton width="100%" height={220} />
            <Skeleton width="100%" height={120} />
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
          <div className="overview-row">
            <NetWorthSection model={model} />
            <ThisMonthSection model={model} onSelectMonth={data.gotoMonth} />
          </div>
          <div className="overview-row">
            <SpendingSection model={model} />
            <BudgetSection model={model} selected={data.selected} />
          </div>
          <div className="overview-row">
            <RecentSection model={model} />
            <AccountsSection model={model} />
          </div>
          <div className="overview-row">
            <GoalSection model={model} selected={data.selected} />
            <PlanSnapshotSection model={model} />
          </div>
          {model.investments !== null && (
            <div className="overview-row">
              <InvestmentsSection model={model} />
            </div>
          )}
        </>
      )}
    </div>
    </>
  );
}
