/**
 * The phone Money in/out screen (Meridian phone redesign, "Money in/out" board).
 *
 * Opened from Home's money flow card (`/reports?view=flow`). One month at a
 * time: the net cash flow, the last six months as paired in/out bars (tap one
 * to pick that month), a Money in / Money out switch, the chosen side's
 * categories, and the month's latest transactions. The bars end at this month
 * so later months stay in view when an earlier one is picked. Every amount is the reports
 * read model's exact `Money`; bar heights are geometry only.
 */

import { useMemo, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Plus } from 'lucide-react';
import type { Money } from '../../domain/money/money';
import { compareMonths, shiftMonth, monthStartDate, monthEndDate } from '../../domain/budget/month';
import { MoneyText, FitFigure, formatMoney } from '../../components/ui';
import { formatMonthLabel } from '../budget/month-label';
import { transactionsDrillLink } from '../overview/links';
import { UNCATEGORIZED_FILTER } from '../transactions/query';
import { initialOf } from '../format/initial';
import { billTint } from '../recurring/UpcomingBills';
import { shareTexts } from './shares';
import type { ReportsModel } from './query';
import type { ReportsData } from './useReports';
import './PhoneMoneyInOut.css';

const BAR_MONTHS = 6;
const ROWS_SHOWN = 4;
const LATEST_SHOWN = 5;

type Side = 'in' | 'out';

interface BreakdownRow {
  readonly id: string;
  readonly categoryId: string | null;
  readonly label: string;
  readonly value: Money;
}

function shortMonth(label: string): string {
  return label.slice(0, 3);
}

function payeeOf(memo: string | undefined, fallback: string): string {
  return memo !== undefined && memo.trim() !== '' ? memo : fallback;
}

export function PhoneMoneyInOut({ model, data, monthControl }: {
  readonly model: ReportsModel;
  readonly data: ReportsData;
  readonly monthControl: ReactElement;
}): ReactElement {
  const [side, setSide] = useState<Side>('out');
  const [showAll, setShowAll] = useState(false);
  const summary = model.cashFlowSummary;
  const currency = model.currency;

  const bars = useMemo(() => {
    // The bars stay put while you move between their months (`recentFlow`), so picking
    // October still shows November and December. Older models fall back to six months
    // ending at the selected one.
    const first = shiftMonth(model.month, -(BAR_MONTHS - 1));
    const periods = model.recentFlow
      ?? model.cashFlow.periods.filter((p) => compareMonths(p.month, first) >= 0 && compareMonths(p.month, model.month) <= 0);
    // Geometry only: the tallest bar of the six fills the chart.
    let max = 0n;
    for (const period of periods) {
      for (const value of [period.income, period.spending]) {
        const amount = value.abs().minorUnits;
        if (amount > max) max = amount;
      }
    }
    const height = (value: Money): number => {
      if (value.isZero() || max === 0n) return 0;
      const percent = (value.abs().minorUnits * 100n + max / 2n) / max;
      return Math.max(2, Number(percent));
    };
    return periods.map((p) => ({ period: p, inPct: height(p.income), outPct: height(p.spending) }));
  }, [model]);

  const rows: readonly BreakdownRow[] = side === 'out' ? model.categoryMix.items : model.incomeMix.items;
  const shares = useMemo(() => shareTexts(rows, currency), [rows, currency]);
  const shown = showAll ? rows : rows.slice(0, ROWS_SHOWN);

  const categoryNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const i of model.categoryMix.items) if (i.categoryId !== null) names.set(i.categoryId, i.label);
    for (const i of model.incomeMix.items) if (i.categoryId !== null) names.set(i.categoryId, i.label);
    return names;
  }, [model]);
  const accountNames = useMemo(() => new Map(model.accounts.map((a) => [a.id, a.name])), [model]);

  const from = String(monthStartDate(model.month));
  const to = String(monthEndDate(model.month));
  const latest = useMemo(() => model.transactions
    .filter((t) => t.status === 'cleared' && t.transferId === undefined && (t.kind === 'income' || t.kind === 'expense')
      && String(t.date) >= from && String(t.date) <= to)
    .sort((a, b) => (String(a.date) === String(b.date) ? (a.id < b.id ? 1 : -1) : String(a.date) < String(b.date) ? 1 : -1))
    .slice(0, LATEST_SHOWN), [model, from, to]);

  const kind = side === 'out' ? 'expense' : 'income';
  const ledgerFor = (categoryId: string | null): string => transactionsDrillLink({
    kinds: [kind], status: 'cleared', from: model.range.from, to: model.range.to, categoryId: categoryId ?? UNCATEGORIZED_FILTER,
  });

  return (
    <div className="money-flow">
      <div className="money-flow__month">{monthControl}</div>

      <section className="money-flow__net m-fit-box" aria-label="Net cash flow" data-testid="money-flow-net">
        <span className="money-flow__label">Net cash flow</span>
        <FitFigure value={summary.net} sign="signed" className="money-flow__figure">
          <MoneyText quietCode value={summary.net} sign="signed" tone={summary.net.isNegative() ? 'negative' : 'neutral'} />
        </FitFigure>
        <span className="money-flow__period">{model.range.label}</span>
      </section>

      {bars.length > 0 && (
        <section className="money-flow__chart" aria-labelledby="money-flow-chart">
          <h2 id="money-flow-chart" className="money-flow__hidden">Money in and out, last {bars.length} months</h2>
          <div className="money-flow__bars" role="group" aria-label="Choose a month">
            {bars.map(({ period, inPct, outPct }) => {
              // Follow the pick at once, before the new month's figures arrive.
              const on = compareMonths(period.month, data.selected) === 0;
              return (
                <button key={period.id} type="button" className="money-flow__bar m-press" aria-pressed={on}
                  aria-label={`${formatMonthLabel(period.month)}: money in ${formatMoney(period.income)}, money out ${formatMoney(period.spending)}`}
                  onClick={() => data.gotoMonth(period.month)}>
                  <span className="money-flow__pair" aria-hidden="true">
                    <span className="money-flow__in" style={{ height: `${inPct}%` }} />
                    <span className="money-flow__out" style={{ height: `${outPct}%` }} />
                  </span>
                  <span className="money-flow__tick" aria-hidden="true">{shortMonth(period.label)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="money-flow__switch" role="group" aria-label="Show breakdown for">
        <button type="button" className="money-flow__side m-fit-box m-press" aria-pressed={side === 'in'} onClick={() => { setSide('in'); setShowAll(false); }}>
          <span className="money-flow__side-name"><span className="money-flow__dot money-flow__dot--in" aria-hidden="true" />Money in</span>
          <FitFigure value={summary.income}><MoneyText quietCode value={summary.income} sign="auto" testId="money-flow-in" /></FitFigure>
        </button>
        <button type="button" className="money-flow__side m-fit-box m-press" aria-pressed={side === 'out'} onClick={() => { setSide('out'); setShowAll(false); }}>
          <span className="money-flow__side-name"><span className="money-flow__dot money-flow__dot--out" aria-hidden="true" />Money out</span>
          <FitFigure value={summary.spending}><MoneyText quietCode value={summary.spending} sign="auto" testId="money-flow-out" /></FitFigure>
        </button>
      </div>

      <section className="money-flow__list m-card" aria-label={side === 'out' ? 'Money out by category' : 'Money in by category'}>
        {rows.length === 0
          ? <p className="money-flow__empty">No money {side} this month.</p>
          : <ul className="money-flow__rows">
            {shown.map((row) => {
              const share = shares.get(row.id) ?? null;
              return (
                <li key={row.id}>
                  <Link className="money-flow__row m-press" to={ledgerFor(row.categoryId)}>
                    <span className={`money-flow__avatar m-tint--${billTint(row.label)}`} aria-hidden="true">{initialOf(row.label)}</span>
                    <span className="money-flow__row-text">
                      <span className="money-flow__row-name">{row.label}</span>
                      <span className="money-flow__row-meta">{share === null ? (row.value.isNegative() ? 'Refund' : 'No share') : `${share} of money ${side}`}</span>
                    </span>
                    <span className="money-flow__row-amount">
                      <MoneyText value={row.value} sign="auto" tone={row.value.isNegative() ? 'positive' : 'neutral'} />
                      <ChevronRight size={16} aria-hidden={true} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>}
        {rows.length > ROWS_SHOWN && (
          <button type="button" className="money-flow__more m-press" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Show less' : `Show all ${rows.length}`}
          </button>
        )}
      </section>

      <section className="money-flow__latest" aria-labelledby="money-flow-latest">
        <div className="money-flow__latest-head">
          <h2 id="money-flow-latest">Latest transactions</h2>
          <Link className="money-flow__add m-press" to="/add"><Plus size={16} aria-hidden={true} />Add</Link>
        </div>
        {latest.length === 0
          ? <p className="money-flow__empty m-card">Nothing cleared in {formatMonthLabel(model.month)} yet.</p>
          : <ul className="money-flow__rows m-card money-flow__latest-list">
            {latest.map((t) => {
              const income = t.kind === 'income';
              const category = t.categoryId !== undefined ? categoryNames.get(t.categoryId) : undefined;
              const name = payeeOf(t.memo, category ?? (income ? 'Income' : 'Spending'));
              return (
                <li key={t.id}>
                  <Link className="money-flow__row m-press" to="/transactions" state={{ openTransactionId: t.id }}>
                    <span className={`money-flow__avatar m-tint--${billTint(name)}`} aria-hidden="true">{initialOf(name)}</span>
                    <span className="money-flow__row-text">
                      <span className="money-flow__row-name">{name}</span>
                      <span className="money-flow__row-meta">{category ?? (t.splits.length > 0 ? 'Split' : 'No category')} · {accountNames.get(t.accountId) ?? 'Unknown account'}</span>
                    </span>
                    <span className="money-flow__row-amount">
                      <MoneyText value={t.amount} sign="signed" tone={income ? 'positive' : 'neutral'} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>}
        <Link className="money-flow__all m-press" to={transactionsDrillLink({ status: 'cleared', from, to })}>See all of {formatMonthLabel(model.month)}</Link>
      </section>
    </div>
  );
}
