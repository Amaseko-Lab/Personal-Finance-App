/**
 * The Net Worth page — a thin continuation of the Overview read model.
 *
 * It renders the same historical series + exact table, plus a
 * **keyboard-selectable** point that reveals that point's `sourcePeriod`
 * account deltas (opening / closing / delta per account, signed, archived
 * accounts included and marked). Selecting a point is a listbox interaction
 * (arrow/Home/End on the chart) and never depends on hover. The month control
 * is reflected in the URL (`?month=`).
 *
 * No financial arithmetic happens here: every value is the model's `Money`.
 */

import { useState, type ChangeEvent, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { month, type Month } from '../../domain/budget/month';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import { Button, EmptyState, ErrorNote, MoneyText, Skeleton, Table, TBody, TD, TH, THead, TR } from '../../components/ui';
import { FinancialLineChart } from '../../components/charts';
import type { NetWorthData } from './useNetWorth';
import type { NetWorthModel } from './query';
import { transactionsDrillLink } from '../overview/links';
import './NetWorthPage.css';

const MONTH_NAMES: readonly string[] = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function monthLabel(value: Month): string {
  const year = value.slice(0, 4);
  const index = Number(value.slice(5, 7)) - 1;
  return `${MONTH_NAMES[index] ?? value} ${year}`;
}

function dateLabel(value: CalendarDate): string {
  const year = value.slice(0, 4);
  const monthIndex = Number(value.slice(5, 7)) - 1;
  const day = Number(value.slice(8, 10));
  const abbr = (MONTH_NAMES[monthIndex] ?? '').slice(0, 3);
  return `${abbr} ${day}, ${year}`;
}

function MonthControl({ data }: { readonly data: NetWorthData }): ReactElement {
  const selectMonth = (event: ChangeEvent<HTMLInputElement>): void => {
    if (event.target.value === '') return;
    try {
      data.gotoMonth(month(event.target.value));
    } catch {
      // The native month input already constrains the value.
    }
  };
  return (
    <div className="networth-month-control" aria-label="Net worth month controls">
      <Button size="sm" aria-label="Previous month" onClick={data.gotoPreviousMonth}>
        ‹
      </Button>
      <strong>{monthLabel(data.selected)}</strong>
      <Button size="sm" aria-label="Next month" onClick={data.gotoNextMonth}>
        ›
      </Button>
      <label className="networth-month-control__label" htmlFor="networth-month">
        Jump to month
      </label>
      <input
        id="networth-month"
        className="meridian-input"
        type="month"
        value={String(data.selected)}
        onChange={selectMonth}
      />
    </div>
  );
}

/** One section wrapper: `h2` + a quiet intro. */
function Section({
  id,
  title,
  intro,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <section className="networth-section" aria-labelledby={id}>
      <div className="networth-section__head">
        <h2 id={id}>{title}</h2>
        {intro !== undefined && <p className="networth-section__intro">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

function AccountDeltas({
  model,
  pointId,
}: {
  readonly model: NetWorthModel;
  readonly pointId: string | undefined;
}): ReactElement {
  const selected = pointId === undefined ? undefined : model.points.find((p) => p.point.id === pointId);

  if (selected === undefined) {
    return (
      <p className="networth-deltas__hint" data-testid="deltas-hint">
        Select a point on the chart with the arrow keys (or Home / End) to reveal that period's
        account deltas.
      </p>
    );
  }

  const { point, accountDeltas } = selected;
  const from = point.sourcePeriod.from;
  const to = point.sourcePeriod.to;
  return (
    <div className="networth-deltas" data-testid="deltas-panel">
      <div className="networth-deltas__period">
        <strong>{point.label}</strong>
        <span>
          {dateLabel(from)} – {dateLabel(to)}
        </span>
        <span>Net change for the period: <MoneyText value={selected.delta} sign="signed" tone={selected.delta.isNegative() ? 'negative' : 'positive'} /></span>
        <Link className="networth-link" to={transactionsDrillLink({ status: 'cleared', from, to })}>
          View all cleared transactions this period
        </Link>
      </div>
      <Table>
        <THead>
          <tr>
            <TH>Account</TH>
            <TH numeric={true}>Opening</TH>
            <TH numeric={true}>Closing</TH>
            <TH numeric={true}>Delta</TH>
            <TH>
              <span className="networth-visually-hidden">Drill</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {accountDeltas.map(({ account, opening, closing, delta }) => (
            <TR key={account.id}>
              <TD>
                {account.name}
                {account.archived ? <span className="networth-archived">Archived</span> : null}
              </TD>
              <TD numeric={true}>
                <MoneyText value={opening} sign="auto" tone={opening.isNegative() ? 'negative' : 'neutral'} />
              </TD>
              <TD numeric={true}>
                <MoneyText value={closing} sign="auto" tone={closing.isNegative() ? 'negative' : 'neutral'} />
              </TD>
              <TD numeric={true}>
                <MoneyText value={delta} sign="signed" tone={delta.isNegative() ? 'negative' : delta.isPositive() ? 'positive' : 'neutral'} />
              </TD>
              <TD>
                <Link
                  className="networth-link"
                  aria-label={`View ${account.name}`}
                  to={transactionsDrillLink({ accountId: account.id, status: 'cleared', from, to })}
                >
                  View
                </Link>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

export function NetWorthPage({ data }: { readonly data: NetWorthData }): ReactElement {
  const [selectedPoint, setSelectedPoint] = useState<string | undefined>(undefined);

  if (data.error !== null) {
    return (
      <div className="networth-page">
        <header className="networth-page__header">
          <div>
            <p className="eyebrow">History</p>
            <h1>Net worth</h1>
          </div>
        </header>
        <ErrorNote
          title="We couldn't load your net worth"
          detail={`${data.error.message} Reload the page to try again.`}
        />
      </div>
    );
  }

  if (data.loading || data.model === null) {
    return (
      <div className="networth-page" aria-busy="true" aria-live="polite">
        <header className="networth-page__header">
          <div>
            <p className="eyebrow">History</p>
            <h1>Net worth</h1>
          </div>
          <div className="networth-page__header-actions">
            <MonthControl data={data} />
          </div>
        </header>
        <div className="networth-loading">
          <span className="networth-visually-hidden">Loading net worth…</span>
          <Skeleton width="100%" height={240} />
          <Skeleton width="100%" height={160} />
        </div>
      </div>
    );
  }

  const model = data.model;
  const sparse = model.earliestFactDate !== undefined && model.earliestFactDate > `${model.range.from}-01`;

  return (
    <div className="networth-page">
      <header className="networth-page__header">
        <div>
          <p className="eyebrow">History</p>
          <h1>Net worth</h1>
          <p className="networth-page__intro">
            Month-by-month cleared net worth across every account, including liabilities and
            archived accounts.
          </p>
        </div>
        <div className="networth-page__header-actions">
          <MonthControl data={data} />
        </div>
      </header>

      {!model.hasAnyTransaction ? (
        <EmptyState
          title="No net-worth history yet"
          guidance="Net worth derives from cleared transaction history. Record (or import) your first transaction to see your trajectory."
          action={<Link className="networth-link-button" to="/transactions">Go to transactions</Link>}
        />
      ) : (
        <>
          <Section id="networth-chart" title="Net worth history" intro={`${model.range.months} months ending ${monthLabel(model.range.to)}.`}>
            <div className="networth-page__lead" data-testid="net-worth-headline">
              <span>Net worth</span>
              {/* RC1 M2: "As of {month-end}" shows the historical figure through that date. */}
              <MoneyText
                value={model.monthEndNetWorth}
                sign="auto"
                tone={model.monthEndNetWorth.isNegative() ? 'negative' : 'positive'}
                testId="net-worth"
              />
              <small>As of {dateLabel(model.asOfDate)} · {model.currency}</small>
              {!model.monthEndNetWorth.equals(model.netWorth) && (
                <small data-testid="net-worth-today">
                  Today: <MoneyText value={model.netWorth} sign="auto" />, including cleared activity after {dateLabel(model.asOfDate)}
                </small>
              )}
            </div>
            {model.monthEndNetWorth.isNegative() && (
              <p className="networth-note networth-note--negative" role="status">
                Your net worth is negative — liabilities exceed cleared assets. The signed value is
                shown honestly, never clamped.
              </p>
            )}
            {sparse && (
              <p className="networth-note">
                History is meaningful only from {dateLabel(model.earliestFactDate!)}, your earliest
                cleared transaction; earlier months in this range read as $0.00.
              </p>
            )}
            <FinancialLineChart
              series={model.history}
              tableId="net-worth-history-table"
              title="Net worth over time"
              onPointSelect={setSelectedPoint}
              {...(selectedPoint !== undefined ? { selectedPointId: selectedPoint } : {})}
            />
          </Section>

          <Section id="networth-deltas" title="Period account deltas" intro="Opening and closing cleared balances per account over the selected point's month.">
            <AccountDeltas model={model} pointId={selectedPoint} />
          </Section>
        </>
      )}
    </div>
  );
}