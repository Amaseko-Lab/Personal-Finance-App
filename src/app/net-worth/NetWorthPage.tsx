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

import { useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import type { Month } from '../../domain/budget/month';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import { Callout, EmptyState, ErrorNote, MoneyText, MonthNav, Skeleton, Table, TBody, TD, TH, THead, TR } from '../../components/ui';
import { FinancialLineChart } from '../../components/charts';
import type { NetWorthData } from './useNetWorth';
import type { NetWorthModel } from './query';
import { transactionsDrillLink } from '../overview/links';
import { PageHeader } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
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

function shortDateLabel(value: CalendarDate): string {
  return `${(MONTH_NAMES[Number(value.slice(5, 7)) - 1] ?? '').slice(0, 3)} ${Number(value.slice(8, 10))}`;
}

/** The one Net worth header, shared by the error, loading and loaded states. */
function NetWorthHeader({ data, intro = false }: { readonly data: NetWorthData; readonly intro?: boolean }): ReactElement {
  const phone = useIsPhone();
  return (
    <PageHeader
      title="Net worth"
      {...(intro && !phone
        ? { description: 'Month-by-month cleared net worth across every account, including liabilities and archived accounts.' }
        : {})}
      {...(data.error === null
        ? {
            actions: (
              <MonthNav
                id="networth-month"
                label="Net worth month controls"
                value={String(data.selected)}
                display={monthLabel(data.selected)}
                onPrevious={data.gotoPreviousMonth}
                onNext={data.gotoNextMonth}
                onSelect={data.gotoMonth}
              />
            ),
          }
        : {})}
    />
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
  const phone = useIsPhone();
  return (
    <section className="networth-section m-card" aria-labelledby={id}>
      <div className="networth-section__head">
        <h2 id={id}>{title}</h2>
        {intro !== undefined && !phone && <p className="networth-section__intro">{intro}</p>}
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
  const phone = useIsPhone();
  const [wide, setWide] = useState(false);
  // On a phone the newest month is already open, so there is a panel to read.
  const latest = model.points[model.points.length - 1]?.point.id;
  const selected = model.points.find((p) => p.point.id === (pointId ?? (phone ? latest : undefined)));

  if (selected === undefined) {
    return (
      <p className="networth-deltas__hint" data-testid="deltas-hint">
        {phone
          ? 'Tap a month on the chart.'
          : 'Select a month on the chart (or use the arrow keys, Home and End) to see how each account changed.'}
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
        {!phone && (
          <span>
            {dateLabel(from)} – {dateLabel(to)}
          </span>
        )}
        <span>{phone ? 'Net change' : 'Net change for the period'}: <MoneyText value={selected.delta} sign="signed" tone={selected.delta.isNegative() ? 'negative' : 'positive'} /></span>
        <Link className="networth-link" to={transactionsDrillLink({ status: 'cleared', from, to })}>
          {phone ? 'All transactions' : 'View all cleared transactions this period'}
        </Link>
      </div>
      {phone && (
        <button type="button" className="networth-more" aria-expanded={wide} onClick={() => setWide((v) => !v)}>
          <span>{wide ? 'Fewer figures' : 'More figures'}</span>
          {wide ? <ChevronUp size={18} aria-hidden={true} /> : <ChevronDown size={18} aria-hidden={true} />}
        </button>
      )}
      <Table>
        <THead>
          <tr>
            <TH>Account</TH>
            {(!phone || wide) && <TH numeric={true}>Opening</TH>}
            {(!phone || wide) && <TH numeric={true}>Closing</TH>}
            <TH numeric={true}>Change</TH>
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
              {(!phone || wide) && (
                <TD numeric={true}>
                  <MoneyText value={opening} sign="auto" tone={opening.isNegative() ? 'negative' : 'neutral'} />
                </TD>
              )}
              {(!phone || wide) && (
                <TD numeric={true}>
                  <MoneyText value={closing} sign="auto" tone={closing.isNegative() ? 'negative' : 'neutral'} />
                </TD>
              )}
              <TD numeric={true}>
                <MoneyText value={delta} sign="signed" tone={delta.isNegative() ? 'negative' : delta.isPositive() ? 'positive' : 'neutral'} />
              </TD>
              <TD>
                <Link
                  className="networth-link"
                  aria-label={`View ${account.name}`}
                  to={transactionsDrillLink({ accountId: account.id, status: 'cleared', from, to })}
                >
                  {phone ? <ChevronRight size={22} aria-hidden={true} /> : 'View'}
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
  const phone = useIsPhone();

  if (data.error !== null) {
    return (
      <>
        <NetWorthHeader data={data} />
        <div className="networth-page">
          <ErrorNote
            title="We couldn't load your net worth"
            detail={`${data.error.message} Reload the page to try again.`}
          />
        </div>
      </>
    );
  }

  if (data.loading || data.model === null) {
    return (
      <>
        <NetWorthHeader data={data} />
        <div className="networth-page" aria-busy="true" aria-live="polite">
          <div className="networth-loading">
            <span className="networth-visually-hidden">Loading net worth…</span>
            <Skeleton width="100%" height={240} />
            <Skeleton width="100%" height={160} />
          </div>
        </div>
      </>
    );
  }

  const model = data.model;
  const sparse = model.earliestFactDate !== undefined && model.earliestFactDate > `${model.range.from}-01`;

  return (
    <>
    <NetWorthHeader data={data} intro={true} />
    <div className="networth-page">
      {!model.hasAnyTransaction ? (
        <EmptyState
          title={phone ? 'Add a transaction to see it over time.' : 'No net-worth history yet'}
          {...(phone ? {} : { guidance: 'Net worth is built from your cleared transactions. Record or import your first transaction to see it over time.' })}
          action={<Link className="networth-link-button" to="/transactions">Go to transactions</Link>}
        />
      ) : (
        <>
          <Section id="networth-chart" title="Net worth history" intro={`${model.range.months} months ending ${monthLabel(model.range.to)}.`}>
            <div className="networth-page__lead" data-testid="net-worth-headline">
              {!phone && <span>Net worth</span>}
              {/* F-M2b: "As of {month-end}" shows the figure through that date. */}
              <MoneyText
                value={model.monthEndNetWorth}
                sign="auto"
                tone={model.monthEndNetWorth.isNegative() ? 'negative' : 'positive'}
                testId="net-worth"
              />
              <small>{phone ? `As of ${shortDateLabel(model.asOfDate)}` : `As of ${dateLabel(model.asOfDate)} · ${model.currency}`}</small>
              {!model.monthEndNetWorth.equals(model.netWorth) && (
                <small data-testid="net-worth-today">
                  Today: <MoneyText value={model.netWorth} sign="auto" />{!phone && <>, including cleared activity after {dateLabel(model.asOfDate)}</>}
                </small>
              )}
            </div>
            {model.monthEndNetWorth.isNegative() && (
              phone ? (
                <Callout tone="negative" role="status" aria-label="Your net worth is negative" title="Debts exceed assets." />
              ) : (
                <Callout tone="negative" role="status">
                  Your net worth is negative: your cleared debts are larger than your cleared assets.
                </Callout>
              )
            )}
            {sparse && (
              <Callout tone="info">
                {phone
                  ? `Records start ${dateLabel(model.earliestFactDate!)}.`
                  : <>Your records start on {dateLabel(model.earliestFactDate!)}, your first cleared
                transaction. Earlier months in this range show zero because nothing was recorded then.</>}
              </Callout>
            )}
            <FinancialLineChart
              series={model.history}
              tableId="net-worth-history-table"
              title="Net worth over time"
              onPointSelect={setSelectedPoint}
              tableHidden={phone}
              {...(selectedPoint !== undefined
                ? { selectedPointId: selectedPoint }
                : phone && model.points.length > 0 ? { selectedPointId: model.points[model.points.length - 1]!.point.id } : {})}
            />
          </Section>

          <Section id="networth-deltas" title="Change by account" intro="Each account's cleared balance at the start and end of the selected month.">
            <AccountDeltas model={model} pointId={selectedPoint} />
          </Section>
        </>
      )}
    </div>
    </>
  );
}