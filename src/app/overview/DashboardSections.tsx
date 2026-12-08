/**
 * Dashboard sections (roadmap Stage 17) — the parts of the Overview that
 * unify spending, budgets, goals, investments and the plan in one place.
 *
 * Every figure is read from the one {@link OverviewModel}; nothing here does
 * money arithmetic. Shares and percentages arrive as exact basis points and
 * are only formatted. Each section links to the page that owns its data.
 *
 * Design round 4: a section is a heading with a hairline under it and rows,
 * never a bordered panel ({@link DashboardCard}).
 */

import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router';
import { monthEndDate, monthStartDate, type Month } from '../../domain/budget/month';
import { InfoTip, Meter, MoneyText, Readout, ReadoutRow, type MeterTone } from '../../components/ui';
import { CompositionBar } from '../../components/charts';
import { basisPointsText } from '../../viz/format';
import { categoryColor } from '../../viz/category-colors';
import { shareTexts } from '../reports/shares';
import { ASSET_CLASS_LABELS } from '../investments/labels';
import { transactionsDrillLink } from './links';
import type { OverviewBudgetRow, OverviewGoalRow, OverviewModel } from './query';

const MONTH_ABBR: readonly string[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `YYYY-MM` → "Aug 2026" (no Date, deterministic). */
export function shortMonthLabel(value: Month): string {
  return `${MONTH_ABBR[Number(value.slice(5, 7)) - 1] ?? value} ${value.slice(0, 4)}`;
}

export const DASHBOARD_BUDGET_ROWS = 5;
export const DASHBOARD_GOAL_ROWS = 4;
export const DASHBOARD_CATEGORY_ROWS = 5;

/**
 * One Overview section: an `h2` with a hairline under it, an optional info
 * button and quiet link on the right, at most one short line, then rows.
 */
export function DashboardCard({
  id,
  title,
  intro,
  info,
  action,
  children,
  footer,
}: {
  readonly id: string;
  readonly title: string;
  readonly intro?: ReactNode;
  /** The longer explanation, behind an info button named "About {title}". */
  readonly info?: ReactNode;
  /** A quiet link on the right of the heading. */
  readonly action?: ReactNode;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
}): ReactElement {
  return (
    <section className="overview-section m-card" aria-labelledby={id}>
      <div className="overview-section__head">
        <h2 id={id}>{title}</h2>
        {info !== undefined && <InfoTip label={title.toLowerCase()}>{info}</InfoTip>}
        {action !== undefined && <div className="overview-section__action">{action}</div>}
      </div>
      {intro !== undefined && <p className="overview-section__intro">{intro}</p>}
      {children}
      {footer !== undefined && <div className="overview-card__footer">{footer}</div>}
    </section>
  );
}

/** Selected-month spending by category: a composition bar and the top categories, each a drill. */
export function SpendingSection({ model }: { readonly model: OverviewModel }): ReactElement {
  const items = model.spendingByCategory;
  const shares = shareTexts(items.map((item) => ({ id: item.categoryId, value: item.value })), model.currency);
  const from = monthStartDate(model.month);
  const to = monthEndDate(model.month);
  const top = items.slice(0, DASHBOARD_CATEGORY_ROWS);
  return (
    <DashboardCard
      id="spending-breakdown"
      title="Where the money went"
      intro={`Cleared spending by category in ${shortMonthLabel(model.month)}, net of refunds.`}
      action={<Link className="overview-link" to={`/reports?month=${model.month}`}>Spending report →</Link>}
    >
      {items.length === 0 ? (
        <p className="overview-section__empty">No cleared spending this month.</p>
      ) : (
        <>
          <CompositionBar
            title={`Spending by category, ${shortMonthLabel(model.month)}`}
            testId="dashboard-spending-composition"
            items={items.map((item) => ({ id: item.categoryId, label: item.label, value: item.value, color: categoryColor(item.categoryId), shareText: shares.get(item.categoryId) ?? null }))}
          />
          <ul className="overview-ranked" aria-label="Top spending categories">
            {top.map((item) => (
              <li key={item.categoryId}>
                <Link
                  className="overview-ranked__label"
                  to={transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from, to, categoryId: item.categoryId })}
                >
                  {item.label}
                </Link>
                <span className="overview-ranked__share num">{shares.get(item.categoryId) ?? '—'}</span>
                <MoneyText value={item.value} sign="auto" align="right" testId={`dashboard-spend-${item.categoryId}`} />
              </li>
            ))}
          </ul>
          {items.length > top.length && (
            <p className="overview-section__note">
              {items.length - top.length} more {items.length - top.length === 1 ? 'category' : 'categories'} in the bar above.
            </p>
          )}
        </>
      )}
    </DashboardCard>
  );
}

/** Budget meter colour: neutral under 90% used, attention from 90%, negative when over. */
export function budgetTone({ isOverspent, usedBp }: { readonly isOverspent: boolean; readonly usedBp: bigint | null }): MeterTone {
  if (isOverspent) return 'negative';
  // Nearly used up (90% to under 100%) earns attention; exactly on budget is on plan.
  if (usedBp !== null && usedBp >= 9_000n && usedBp < 10_000n) return 'attention';
  return 'meter';
}

/** One status in words and money: "$340.00 left", "$15.00 over" or "All used". */
function budgetStatus(row: OverviewBudgetRow): ReactNode {
  if (row.isOverspent) return <span className="overview-meters__over"><MoneyText value={row.remaining.negated()} /> over</span>;
  if (row.remaining.isZero()) return 'All used';
  // A net refund (#65) says so in words, never as negative spending.
  if (row.spent.isNegative()) return <>Refunded <MoneyText value={row.spent.abs()} /> · <MoneyText value={row.remaining} sign="auto" /> left</>;
  return <><MoneyText value={row.remaining} sign="auto" /> left</>;
}

/** Per-category budget progress for the selected month (overspent first): name, one status, one thin meter. */
export function BudgetMeters({ model }: { readonly model: OverviewModel }): ReactElement | null {
  const rows = model.budgetRows.slice(0, DASHBOARD_BUDGET_ROWS);
  if (rows.length === 0) return null;
  return (
    <ul className="overview-meters" aria-label="Budget categories">
      {rows.map((row) => (
        <li key={row.categoryId} data-overspent={row.isOverspent ? 'true' : undefined}>
          <div className="overview-meters__row">
            <span className="overview-meters__name">{row.name}</span>
            <span className="overview-meters__status" data-testid={`budget-status-${row.categoryId}`}>{budgetStatus(row)}</span>
          </div>
          <Meter
            label={`${row.name} budget used`}
            valueBp={row.usedBp}
            tone={budgetTone(row)}
            valueText={row.usedBp === null ? 'Nothing available to spend' : `${basisPointsText(row.usedBp)} used`}
            testId={`budget-meter-${row.categoryId}`}
          />
        </li>
      ))}
    </ul>
  );
}

function goalOrder(a: OverviewGoalRow, b: OverviewGoalRow): number {
  if (a.isComplete !== b.isComplete) return a.isComplete ? 1 : -1;
  return 0;
}

/** The one status line under a goal: the words carry it, colour only repeats it. */
function goalStatus(goal: OverviewGoalRow): ReactNode {
  if (goal.isComplete) return 'Reached';
  if (goal.isOverdue) return <span className="overview-meters__warn">Past its target month</span>;
  if (goal.targetMonth !== undefined) return `By ${shortMonthLabel(goal.targetMonth)}`;
  return null;
}

/** Goal progress (incomplete goals first, stable otherwise): saved of target, a thin meter, one status. */
export function GoalMeters({ model }: { readonly model: OverviewModel }): ReactElement | null {
  const rows = [...model.goalRows].sort(goalOrder).slice(0, DASHBOARD_GOAL_ROWS);
  if (rows.length === 0) return null;
  return (
    <ul className="overview-meters" aria-label="Goals">
      {rows.map((goal) => {
        const status = goalStatus(goal);
        return (
          <li key={goal.id}>
            <div className="overview-meters__row">
              <span className="overview-meters__name">{goal.name}</span>
              <span className="overview-meters__figures">
                <span className="overview-meters__strong"><MoneyText value={goal.saved} sign="auto" /></span> of <MoneyText value={goal.target} />
              </span>
            </div>
            <Meter
              label={`${goal.name} funded`}
              valueBp={goal.completionBps}
              tone={goal.isComplete ? 'positive' : goal.isOverdue ? 'attention' : 'accent'}
              valueText={`${basisPointsText(BigInt(goal.completionBps))} funded`}
              testId={`goal-meter-${goal.id}`}
            />
            {status !== null && <small className="overview-meters__detail" data-testid={`goal-status-${goal.id}`}>{status}</small>}
          </li>
        );
      })}
    </ul>
  );
}

/** Portfolio value, gain and allocation (only when an investment account exists). */
export function InvestmentsSection({ model }: { readonly model: OverviewModel }): ReactElement | null {
  const inv = model.investments;
  if (inv === null) return null;
  const allocationItems = inv.allocation.map((slice) => ({ id: slice.assetClass, value: slice.value }));
  const shares = shareTexts(allocationItems, model.currency);
  return (
    <DashboardCard
      id="dashboard-investments"
      title="Investments"
      info="Holdings at your latest manual prices; accounts without full prices count at book value."
      action={<Link className="overview-link" to="/investments">Open investments →</Link>}
    >
      <ReadoutRow minWidth="9rem">
        <Readout label="Value" value={<MoneyText value={inv.marketValue} sign="auto" testId="dashboard-investments-value" />} />
        <Readout
          label="Gain vs. contributed"
          value={
            <MoneyText
              value={inv.gain}
              sign="signed"
              tone={inv.gain.isNegative() ? 'negative' : inv.gain.isPositive() ? 'positive' : 'neutral'}
              testId="dashboard-investments-gain"
            />
          }
          note={
            <>
              {inv.gainBp === null ? 'No net contributions to compare' : `${basisPointsText(inv.gainBp, { showPlus: true })} on `}
              {inv.gainBp !== null && <MoneyText value={inv.netContributions} />}
            </>
          }
        />
      </ReadoutRow>
      {allocationItems.length > 0 && (
        <CompositionBar
          title="Allocation by asset class"
          testId="dashboard-allocation"
          items={allocationItems.map((item) => ({ id: item.id, label: ASSET_CLASS_LABELS[item.id], value: item.value, shareText: shares.get(item.id) ?? null }))}
        />
      )}
    </DashboardCard>
  );
}

/** The saved plan's long-run snapshot, or an invitation to make one. */
export function PlanSnapshotSection({ model }: { readonly model: OverviewModel }): ReactElement {
  const plan = model.plan;
  if (plan === null) {
    return (
      <DashboardCard
        id="dashboard-plan"
        title="Plan"
        intro="See where today's balances, income and spending lead over decades."
        info="A plan starts from these numbers and your assumptions; it is arithmetic, not a forecast."
      >
        <p className="overview-section__empty overview-section__empty--flat">No saved plan yet.</p>
        <div>
          <Link className="overview-link-button" to="/plan">Build a plan</Link>
        </div>
      </DashboardCard>
    );
  }
  return (
    <DashboardCard
      id="dashboard-plan"
      title="Plan"
      intro={`“${plan.name}”, projected from the current month's figures.${plan.scenarioCount > 1 ? ` ${plan.scenarioCount} scenarios saved.` : ''}`}
      info="Projected the same way as on the Plan page. Financial independence is when investments could cover yearly spending at your withdrawal rate."
      action={<Link className="overview-link" to={`/plan?scenario=${encodeURIComponent(plan.scenarioId)}`}>Open the plan →</Link>}
    >
      <ReadoutRow minWidth="9rem">
        <Readout
          label={`In ${plan.horizonYears} years · ${shortMonthLabel(plan.finalMonth)}`}
          value={<MoneyText value={plan.finalNetWorth} sign="auto" testId="dashboard-plan-final" />}
          note={<><MoneyText value={plan.finalRealNetWorth} sign="auto" /> in today&apos;s money</>}
        />
        <Readout
          label="Financial independence"
          value={
            <span className="num" data-testid="dashboard-plan-fi">
              {plan.fiMonth === null ? `Not within ${plan.horizonYears} years` : shortMonthLabel(plan.fiMonth)}
            </span>
          }
        />
      </ReadoutRow>
    </DashboardCard>
  );
}
