/**
 * The phone Reports screens in the approved board's look (meridian-ds/board/Reports, Report and
 * ReportExport .dc.html): Monthly and Yearly tabs; Monthly shows the average share of income kept
 * and the last six finished months; one month (or the year so far) opens a report with what was
 * kept, what stood out, where it went and the top places; the export icon saves a CSV of that period.
 * Every amount is the reports read model's exact Money.
 */
import { ArrowLeft, ChevronRight, Download, FileText, Info, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { compareMonths, monthEndDate, monthStartDate, shiftMonth, type Month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';
import { Button, Dialog, IconButton, Skeleton, ErrorNote, EmptyState } from '../../components/ui';
import { PageHeader } from '../shell/AppShell';
import { plainAmount } from '../overview/MobileHome';
import { billTint } from '../recurring/UpcomingBills';
import { transactionsDrillLink } from '../overview/links';
import { UNCATEGORIZED_FILTER, DEFAULT_QUERY } from '../transactions/query';
import { serializeLedgerCsv } from '../transactions/export';
import { downloadTextFile, type DownloadAction } from '../settings/download';
import { formatMonthLabel } from '../budget/month-label';
import type { ReportsModel } from './query';
import type { ReportsData } from './useReports';
import './PhoneReports.css';

const LIST_MONTHS = 6;

type Opened = { readonly kind: 'month'; readonly month: Month } | { readonly kind: 'year'; readonly month: Month };

function monthName(value: Month): string {
  return formatMonthLabel(value).split(' ')[0]!;
}

function nowMonthOf(now: Date): Month {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` as Month;
}

/** Basis points as "32.4%". */
function rateText(numerator: Money, denominator: Money): string | null {
  if (!denominator.isPositive()) return null;
  const bp = (numerator.minorUnits * 10_000n) / denominator.minorUnits;
  const tenths = Number(bp) / 10;
  return `${(Math.round(tenths) / 10).toFixed(1)}%`;
}

function rateTone(numerator: Money, denominator: Money): 'good' | 'ok' | 'low' {
  if (!denominator.isPositive()) return 'low';
  const bp = (numerator.minorUnits * 10_000n) / denominator.minorUnits;
  return bp >= 3000n ? 'good' : bp >= 2000n ? 'ok' : 'low';
}

function money(currency: string, value: Money): string {
  return `${currency} ${plainAmount(value)}`;
}

function SubHeader({ title, backLabel, onBack, action }: {
  readonly title: string;
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly action?: ReactElement;
}): ReactElement {
  return (
    <div className="meridian-page-header meridian-page-header--detail">
      <button type="button" className="meridian-page-header__back m-press phone-reports__back" aria-label={backLabel} onClick={onBack}>
        <ArrowLeft size={20} aria-hidden={true} />
      </button>
      <div className="meridian-page-header__text">
        <h1 className="meridian-page-header__title" tabIndex={-1}>{title}</h1>
      </div>
      <div className="meridian-page-header__actions">{action}</div>
    </div>
  );
}

/* ---------- The list ---------- */

function MonthlyList({ model, nowMonth, onOpen }: {
  readonly model: ReportsModel;
  readonly nowMonth: Month;
  readonly onOpen: (value: Month) => void;
}): ReactElement {
  const cur = model.currency;
  const months = model.cashFlow.periods
    .filter((p) => compareMonths(p.month, nowMonth) < 0 && (p.income.isNonZero() || p.spending.isNonZero()))
    .slice(-LIST_MONTHS)
    .reverse();
  const zero = Money.zero(cur);
  const income = months.reduce((sum, p) => sum.plus(p.income), zero);
  const net = months.reduce((sum, p) => sum.plus(p.net), zero);
  const average = rateText(net, income);
  const span = months.length === 0 ? '' : months.length === 1 ? monthName(months[0]!.month) : `${monthName(months[months.length - 1]!.month)} to ${monthName(months[0]!.month)}`;
  return (
    <>
      {months.length === 0 ? (
        <EmptyState title="No finished months yet" guidance={`${monthName(nowMonth)}'s report is ready on 1 ${monthName(shiftMonth(nowMonth, 1))}.`} />
      ) : (
        <>
          <section className="m-card m-card--hero phone-reports__hero" aria-label="Average">
            <span className="phone-reports__label">You kept, on average, {span}</span>
            <span className="phone-reports__big" data-testid="reports-average-kept">{average ?? '–'}</span>
            <span className="phone-reports__meta">{average === null ? 'Nothing came in during these months' : 'of what came in each month'}</span>
          </section>
          <ul className="phone-reports__months" aria-label="Monthly reports">
            {months.map((p) => {
              const rate = rateText(p.net, p.income);
              return (
                <li key={p.month}>
                  <button type="button" className="phone-reports__month m-press" onClick={() => onOpen(p.month)} aria-label={`${formatMonthLabel(p.month)}: kept ${rate ?? 'nothing'}`}>
                    <span className="phone-reports__month-text">
                      <span className="phone-reports__month-name">{formatMonthLabel(p.month)}</span>
                      <span className="phone-reports__month-sub">In {plainAmount(p.income)} · Out {plainAmount(p.spending)}</span>
                    </span>
                    <span className="phone-reports__month-rate">
                      <span className={`phone-reports__rate phone-reports__rate--${rateTone(p.net, p.income)}`}>{rate ?? '–'}</span>
                      <span className="phone-reports__rate-sub">kept</span>
                    </span>
                    <ChevronRight size={18} aria-hidden={true} className="phone-reports__chevron" />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="phone-reports__note">{monthName(nowMonth)}&apos;s report is ready on 1 {monthName(shiftMonth(nowMonth, 1))}.</p>
    </>
  );
}

function YearlyCard({ model, nowMonth, onOpen }: {
  readonly model: ReportsModel;
  readonly nowMonth: Month;
  readonly onOpen: (last: Month) => void;
}): ReactElement {
  const cur = model.currency;
  const year = nowMonth.slice(0, 4);
  const periods = model.cashFlow.periods.filter((p) => p.month.startsWith(year) && compareMonths(p.month, nowMonth) < 0);
  const dates = model.transactions.map((t) => String(t.date)).sort();
  const firstData = dates[0]?.slice(0, 7);
  const active = periods.filter((p) => firstData === undefined || p.month >= firstData);
  if (active.length === 0) {
    return <EmptyState title={`No finished months in ${year} yet`} guidance={`January's report is ready on 1 February.`} />;
  }
  const zero = Money.zero(cur);
  const income = active.reduce((sum, p) => sum.plus(p.income), zero);
  const net = active.reduce((sum, p) => sum.plus(p.net), zero);
  // Each month's spending is a magnitude, so a refund month can't be summed; add the signed flows, then take the size.
  const spending = income.minus(net).abs();
  const first = active[0]!.month;
  const last = active[active.length - 1]!.month;
  const span = first === last ? formatMonthLabel(first) : `${monthName(first)} to ${monthName(last)} ${year}`;
  const rate = rateText(net, income);
  return (
    <>
      <button type="button" className="m-card m-card--hero phone-reports__year m-press" onClick={() => onOpen(last)} aria-label={`Open the report for ${span}`}>
        <span className="phone-reports__year-head"><span className="phone-reports__year-name">{span}</span><ChevronRight size={20} aria-hidden={true} /></span>
        <span className="phone-reports__meta">In {money(cur, income)} · Out {money(cur, spending)}</span>
        <span className="phone-reports__meta">{net.isNegative() ? `Spent ${money(cur, net)} more than came in` : `Kept ${money(cur, net)}${rate === null ? '' : ` (${rate})`}`}</span>
      </button>
      {firstData !== undefined && firstData > `${year}-01` && (
        <div className="phone-reports__info m-card"><Info size={20} aria-hidden={true} />Meridian has your data from {formatMonthLabel(firstData as Month)}, so this year starts there.</div>
      )}
    </>
  );
}

/* ---------- One report ---------- */

interface Highlight { readonly key: string; readonly tint: 'rose' | 'green' | 'violet' | 'indigo'; readonly icon: 'up' | 'down' | 'in'; readonly text: string }

function highlights(model: ReportsModel, kind: Opened['kind']): readonly Highlight[] {
  const cur = model.currency;
  const prev = model.categoryTrends.previousRange.label;
  const out: Highlight[] = [];
  const items = model.categoryTrends.items.filter((i) => i.previous.isPositive() || i.current.isPositive());
  const up = [...items].filter((i) => i.change.isPositive()).sort((a, b) => (a.change.minorUnits > b.change.minorUnits ? -1 : 1))[0];
  const down = [...items].filter((i) => i.change.isNegative()).sort((a, b) => (a.change.minorUnits < b.change.minorUnits ? -1 : 1))[0];
  if (up !== undefined) out.push({ key: 'up', tint: 'rose', icon: 'up', text: `${up.label} was ${money(cur, up.change)} more than ${prev}.` });
  if (down !== undefined) out.push({ key: 'down', tint: 'violet', icon: 'down', text: `${down.label} was ${money(cur, down.change)} less than ${prev}.` });
  if (kind === 'month') {
    const before = model.cashFlow.periods.find((p) => p.month === shiftMonth(model.month, -1));
    if (before !== undefined && (before.income.isNonZero() || model.cashFlowSummary.income.isNonZero())) {
      const diff = model.cashFlowSummary.income.minus(before.income);
      out.push({
        key: 'in',
        tint: 'green',
        icon: 'in',
        text: diff.isZero() ? `Money in was the same as ${prev}.` : `Money in was ${money(cur, diff)} ${diff.isPositive() ? 'higher' : 'lower'} than ${prev}.`,
      });
    }
  }
  return out;
}

function topPlaces(model: ReportsModel): readonly { name: string; count: number; total: Money }[] {
  const from = String(model.range.from);
  const to = String(model.range.to);
  const byName = new Map<string, { name: string; count: number; total: Money }>();
  for (const t of model.transactions) {
    const date = String(t.date);
    if (t.status !== 'cleared' || t.kind !== 'expense' || t.transferId !== undefined || date < from || date > to) continue;
    const name = t.memo?.trim() ?? '';
    if (name === '') continue;
    const key = name.toLowerCase();
    const entry = byName.get(key) ?? { name, count: 0, total: Money.zero(model.currency) };
    byName.set(key, { name: entry.name, count: entry.count + 1, total: entry.total.minus(t.amount) });
  }
  return [...byName.values()]
    .filter((p) => p.total.isPositive())
    .sort((a, b) => (a.total.minorUnits === b.total.minorUnits ? (a.name < b.name ? -1 : 1) : a.total.minorUnits > b.total.minorUnits ? -1 : 1))
    .slice(0, 4);
}

const HIGHLIGHT_ICON = { up: TrendingUp, down: TrendingDown, in: Wallet } as const;

export function PhoneReport({ model }: { readonly model: ReportsModel }): ReactElement {
  const cur = model.currency;
  const summary = model.cashFlowSummary;
  const kind: Opened['kind'] = model.period === 'month' ? 'month' : 'year';
  const notes = highlights(model, kind);
  const cats = model.categoryMix.items.filter((i) => i.value.isPositive()).slice(0, 6);
  const largest = cats[0]?.value ?? Money.zero(cur);
  const places = topPlaces(model);
  const rate = rateText(summary.net, summary.income);
  return (
    <div className="phone-reports">
      <section className="m-card m-card--hero phone-reports__summary" aria-label="Summary">
        <span className="phone-reports__summary-top">
          <span className="phone-reports__label">{summary.net.isNegative() ? 'You spent more than came in, by' : 'You kept'}</span>
          <span className="phone-reports__figure">
            <span className="phone-reports__currency">{cur}</span>
            <span className="phone-reports__amount" data-testid="report-kept">{plainAmount(summary.net)}</span>
          </span>
          <span className="phone-reports__label">{rate === null ? 'Nothing came in' : summary.net.isNegative() ? `${rate.replace('-', '')} more than came in` : `${rate} of what came in`}</span>
        </span>
        <span className="phone-reports__tiles">
          <span className="phone-reports__tile"><span className="phone-reports__tile-label">Money in</span><span className="phone-reports__tile-value phone-reports__tile-value--in" data-testid="report-in">{plainAmount(summary.income)}</span></span>
          <span className="phone-reports__tile"><span className="phone-reports__tile-label">Money out</span><span className="phone-reports__tile-value" data-testid="report-out">{plainAmount(summary.spending)}</span></span>
        </span>
      </section>

      {notes.length > 0 && (
        <section className="phone-reports__section" aria-labelledby="report-stood-out">
          <h2 id="report-stood-out" className="phone-reports__h2">What stood out</h2>
          <ul className="phone-reports__card phone-reports__notes">
            {notes.map((note) => {
              const Icon = HIGHLIGHT_ICON[note.icon];
              return (
                <li key={note.key} className="phone-reports__note-row">
                  <span className={`phone-reports__note-icon m-tint--${note.tint}`} aria-hidden={true}><Icon size={18} /></span>
                  <span>{note.text}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="phone-reports__section" aria-labelledby="report-where">
        <h2 id="report-where" className="phone-reports__h2">Where it went</h2>
        {cats.length === 0 ? (
          <p className="phone-reports__note">No spending in this period.</p>
        ) : (
          <ul className="phone-reports__card phone-reports__cats">
            {cats.map((item) => {
              const width = largest.isPositive() ? Math.max(2, Number((item.value.minorUnits * 100n) / largest.minorUnits)) : 0;
              const tint = billTint(item.label);
              return (
                <li key={item.id}>
                  <Link
                    className="phone-reports__cat m-press"
                    to={transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from: model.range.from, to: model.range.to, categoryId: item.categoryId ?? UNCATEGORIZED_FILTER })}
                    aria-label={`${item.label} ${money(cur, item.value)}, open in Activity`}
                  >
                    <span className="phone-reports__cat-head">
                      <span className="phone-reports__cat-name"><span className={`phone-reports__dot phone-reports__dot--${tint}`} aria-hidden={true} />{item.label}</span>
                      <span className="phone-reports__cat-amt">{plainAmount(item.value)}</span>
                    </span>
                    <span className="phone-reports__cat-bar" aria-hidden={true}>
                      <span className={`phone-reports__cat-fill phone-reports__dot--${tint}`} style={{ width: `${width}%` }} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {places.length > 0 && (
        <section className="phone-reports__section" aria-labelledby="report-places">
          <h2 id="report-places" className="phone-reports__h2">Top places</h2>
          <ul className="phone-reports__card phone-reports__places">
            {places.map((place) => (
              <li key={place.name} className="phone-reports__place">
                <span className="phone-reports__place-text">
                  <span className="phone-reports__place-name">{place.name}</span>
                  <span className="phone-reports__place-sub">{place.count} {place.count === 1 ? 'purchase' : 'purchases'}</span>
                </span>
                <span className="phone-reports__place-amt">{plainAmount(place.total)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link className="phone-reports__more m-press" to={`/reports?month=${model.month}${model.period === 'month' ? '' : `&period=${model.period}`}&view=spending`}>
        <span>More charts</span>
        <ChevronRight size={18} aria-hidden={true} />
      </Link>
    </div>
  );
}

/* ---------- Export ---------- */

export function ReportExportSheet({ open, onClose, model, download = downloadTextFile, finalFocus }: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly model: ReportsModel;
  readonly download?: DownloadAction;
  readonly finalFocus?: () => HTMLElement | null;
}): ReactElement {
  const headingId = useId();
  const periodId = useId();
  const single = model.period === 'month' ? formatMonthLabel(model.month) : model.range.label;
  const sixFrom = shiftMonth(model.month, -(LIST_MONTHS - 1));
  const six = `${monthName(sixFrom)} to ${formatMonthLabel(model.month)}`;
  const [range, setRange] = useState<'one' | 'six'>('one');
  const [state, setState] = useState<'choosing' | 'saving' | 'saved' | 'failed'>('choosing');
  const [message, setMessage] = useState('');
  useEffect(() => { if (open) { setState('choosing'); setMessage(''); } }, [open]);
  const from = range === 'one' ? String(model.range.from) : String(monthStartDate(sixFrom));
  const to = range === 'one' ? String(model.range.to) : String(monthEndDate(model.month));
  const rows = model.transactions.filter((t) => String(t.date) >= from && String(t.date) <= to && t.status === 'cleared').length;
  const slug = (range === 'one' ? single : six).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const filename = `Meridian-${slug}.csv`;
  const make = async (): Promise<void> => {
    setState('saving');
    try {
      const text = serializeLedgerCsv({
        transactions: model.transactions,
        accounts: model.accounts,
        categories: model.categories ?? [],
        query: { ...DEFAULT_QUERY, status: 'cleared', fromDate: from, toDate: to },
      });
      await download(filename, text, 'text/csv;charset=utf-8');
      setMessage(`Saved ${filename}`);
      setState('saved');
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'The file could not be saved.');
      setState('failed');
    }
  };
  return (
    <Dialog open={open} labelledBy={headingId} onDismiss={onClose} className="report-export" {...(finalFocus !== undefined ? { finalFocus } : {})}>
      <div className="report-export__grip" aria-hidden="true" />
      <div className="report-export__head">
        <h2 id={headingId} className="report-export__title">Export report</h2>
        <IconButton label="Close" icon={X} onClick={onClose} />
      </div>
      {state === 'saved' ? (
        <div className="report-export__body">
          <div className="report-export__file">
            <span className="report-export__file-icon" aria-hidden={true}><FileText size={22} /></span>
            <span className="report-export__file-text"><span className="report-export__file-name">{filename}</span><span className="report-export__file-size">{rows} {rows === 1 ? 'row' : 'rows'}</span></span>
          </div>
          <p role="status" className="report-export__done">{message}</p>
          <button type="button" className="report-export__cta m-press" onClick={onClose}>Done</button>
        </div>
      ) : (
        <div className="report-export__body">
          <div className="report-export__group">
            <span className="report-export__label">File type</span>
            <div className="report-export__chips"><span className="phone-reports__chip phone-reports__chip--on">CSV</span></div>
          </div>
          <div className="report-export__group">
            <span className="report-export__label" id={periodId}>Period</span>
            <div role="group" aria-labelledby={periodId} className="report-export__chips">
              <button type="button" aria-pressed={range === 'one'} className="phone-reports__chip m-press" onClick={() => setRange('one')}>{single}</button>
              {model.period === 'month' && <button type="button" aria-pressed={range === 'six'} className="phone-reports__chip m-press" onClick={() => setRange('six')}>{six}</button>}
            </div>
          </div>
          <p className="report-export__desc">Every cleared transaction as rows, for a spreadsheet. {rows} {rows === 1 ? 'row' : 'rows'}.</p>
          {state === 'failed' && <p role="alert" className="report-export__error">{message}</p>}
          <button type="button" className="report-export__cta m-press" disabled={state === 'saving'} onClick={() => void make()}>
            <Download size={20} aria-hidden={true} />{state === 'saving' ? 'Saving…' : 'Create file'}
          </button>
        </div>
      )}
    </Dialog>
  );
}

/* ---------- The screen ---------- */

export function PhoneReports({ data, now = new Date() }: { readonly data: ReportsData; readonly now?: Date }): ReactElement {
  const nowMonth = useMemo(() => nowMonthOf(now), [now]);
  const [tab, setTab] = useState<'monthly' | 'yearly'>(() => (data.period === 'ytd' ? 'yearly' : 'monthly'));
  const [opened, setOpened] = useState<Opened | null>(null);
  const [exporting, setExporting] = useState(false);
  const model = data.model;

  const wantPeriod = opened?.kind === 'year' ? 'ytd' : 'month';
  const wantMonth = opened === null ? nowMonth : opened.month;
  // One URL change per render: the period first, then the month, so neither overwrites the other.
  const currentPeriod = data.period ?? 'month';
  useEffect(() => {
    if (currentPeriod !== wantPeriod) data.setPeriod?.(wantPeriod);
    else if (data.selected !== wantMonth) data.gotoMonth(wantMonth);
  }, [wantPeriod, wantMonth, currentPeriod, data.selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    document.querySelector<HTMLElement>('.phone-reports-screen h1')?.focus();
  }, [opened]);

  const ready = model !== null && !data.loading && model.month === wantMonth && model.period === wantPeriod;
  const exportButton = (
    <IconButton icon={Download} label="Export this report" variant="ghost" className="phone-reports__export" onClick={() => setExporting(true)} />
  );
  const title = opened === null
    ? 'Reports'
    : opened.kind === 'month'
      ? formatMonthLabel(opened.month)
      : ready ? model.range.label : `${nowMonth.slice(0, 4)} so far`;

  let body: ReactElement;
  if (data.error !== null) {
    body = (
      <div className="phone-reports">
        <ErrorNote title="We couldn't load your reports" detail={data.error.message} />
        <div><Button variant="secondary" onClick={data.retry}>Try again</Button></div>
      </div>
    );
  }
  else if (!ready) {
    body = (
      <div className="phone-reports" aria-busy="true" aria-live="polite">
        <span className="reports-visually-hidden">Loading reports…</span>
        <Skeleton width="100%" height={130} />
        <Skeleton width="100%" height={260} />
      </div>
    );
  } else if (opened !== null) body = <PhoneReport model={model} />;
  else if (!model.hasAnyTransaction) {
    body = (
      <EmptyState
        title="No spending to report yet"
        action={<Link className="reports-link" to="/transactions">Add transactions</Link>}
      />
    );
  } else {
    body = (
      <div className="phone-reports">
        <div role="group" aria-label="Report period" className="phone-reports__tabs">
          {(['monthly', 'yearly'] as const).map((key) => (
            <button key={key} type="button" aria-pressed={tab === key} className="phone-reports__chip m-press" onClick={() => setTab(key)}>
              {key === 'monthly' ? 'Monthly' : 'Yearly'}
            </button>
          ))}
        </div>
        {tab === 'monthly'
          ? <MonthlyList model={model} nowMonth={nowMonth} onOpen={(value) => setOpened({ kind: 'month', month: value })} />
          : <YearlyCard model={model} nowMonth={nowMonth} onOpen={(last) => setOpened({ kind: 'year', month: last })} />}
      </div>
    );
  }

  return (
    <div className="phone-reports-screen">
      {opened === null ? (
        <PageHeader title="Reports" back="more" />
      ) : (
        <SubHeader title={title} backLabel="Back to Reports" onBack={() => setOpened(null)} {...(ready ? { action: exportButton } : {})} />
      )}
      {body}
      {ready && opened !== null && (
        <ReportExportSheet open={exporting} onClose={() => setExporting(false)} model={model}
          finalFocus={() => document.querySelector<HTMLElement>('.phone-reports__export')} />
      )}
    </div>
  );
}
