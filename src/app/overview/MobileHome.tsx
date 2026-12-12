import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowDownLeft, ArrowUpRight, CalendarDays, ChevronDown, ChevronRight, CircleAlert, CreditCard, Landmark, TrendingUp, type LucideIcon } from 'lucide-react';
import { ErrorNote, FitFigure, Meter, MoneyText } from '../../components/ui';
import { Money } from '../../domain/money';
import { MonthPicker } from '../../components/ui/MonthNav';
import { filterQueuedAlerts, groupAlerts, type CapturedPurchase } from '../../capture/alerts';
import { isNativeApp, nativeCaptureQueue, type CaptureQueue } from '../../capture/native';
import { basisPointsText } from '../../viz/format';
import { HomeHeader, NetWorthHero, QuickActions, SpendingDonut, enterIndex, greetingFor, type DonutSlice } from './HomeParts';
import { PageHeader } from '../shell/AppShell';
import { DateText } from '../format/DateText';
import { formatMonth } from '../format/dates';
import { budgetTone } from './DashboardSections';
import type { OverviewData } from './OverviewProvider';
import type { OverviewModel } from './query';
import type { TransactionListItem } from '../transactions/query';
import { transactionsDrillLink } from './links';
import { monthEndDate, monthStartDate } from '../../domain/budget/month';
import { dailyAllowance } from './daily-allowance';
import './MobileHome.css';
import { FirstRunWelcome, NoTransactionsState } from '../transactions/FirstRunWelcome';
import { UpcomingBillsList } from '../recurring/UpcomingBills';

/** A titled card: a section-size heading, an optional quiet link on the right, then rows. */
function Section({ title, link, index, children }: { title: string; link?: { to: string; label: string }; index: number; children?: ReactNode }): ReactElement {
  const id = `mobile-${title.toLowerCase().replaceAll(' ', '-')}`;
  return <section className="mobile-home__section m-card m-enter" style={enterIndex(index)} aria-labelledby={id}>
    <div className="mobile-home__head">
      <h2 id={id}>{title}</h2>
      {link !== undefined && <Link className="mobile-home__quiet" to={link.to}>{link.label}</Link>}
    </div>
    {children}
  </section>;
}

/** "Checking → Savings", in the direction the money moved; undefined when the other account is unknown. */
function transferRoute(item: TransactionListItem): string | undefined {
  if (item.counterpartyAccount === undefined) return undefined;
  const here = item.account?.name ?? 'This account';
  const there = item.counterpartyAccount.name;
  return item.isTransferSource ? `${here} → ${there}` : `${there} → ${here}`;
}

/** Card purchases read from the native capture queue (empty and unread on the web). */
function useCaptured(queue: Pick<CaptureQueue, 'list'>): { purchases: readonly CapturedPurchase[]; failed: boolean } {
  const native = isNativeApp();
  const [purchases, setPurchases] = useState<readonly CapturedPurchase[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!native) return;
    let active = true;
    let generation = 0;
    const read = async (): Promise<void> => {
      const request = ++generation;
      try {
        const items = groupAlerts(filterQueuedAlerts(await queue.list()).kept);
        if (active && request === generation) { setPurchases(items); setFailed(false); }
      } catch { if (active && request === generation) setFailed(true); }
    };
    const visible = (): void => { if (document.visibilityState === 'visible') void read(); };
    void read();
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; document.removeEventListener('visibilitychange', visible); };
  }, [native, queue]);
  return { purchases: native ? purchases : [], failed };
}

/** One hairline row: an attention icon, a sentence, a chevron; the whole row is the link. */
function AttentionRow({ to, state, children }: { to: string; state?: unknown; children: ReactNode }): ReactElement {
  return <li><Link className="mobile-home__row mobile-home__attention" to={to} {...(state !== undefined ? { state } : {})}>
    <CircleAlert size={22} aria-hidden={true} className="mobile-home__alert" />
    <span className="mobile-home__grow">{children}</span>
    <ChevronRight size={20} aria-hidden={true} className="mobile-home__chevron" />
  </Link></li>;
}

/** "2 budgets to watch and 1 card purchase to confirm": what the single attention row says when closed. */
function attentionLabel(budgets: number, purchases: number): string {
  const parts: string[] = [];
  if (budgets > 0) parts.push(`${budgets} ${budgets === 1 ? 'budget' : 'budgets'} to watch`);
  if (purchases > 0) parts.push(`${purchases} card ${purchases === 1 ? 'purchase' : 'purchases'} to confirm`);
  return parts.join(' and ');
}

/**
 * One item reads as its own row. Two or more fold into one summary row that opens the list in place, so
 * Recent stays near the top at large text sizes. Every item keeps its full name and exact amount when opened.
 */
function AttentionSummary({ count, label, children }: { count: number; label: string; children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (count <= 1) return <>{children}</>;
  return <>
    <button type="button" className="mobile-home__row mobile-home__attention mobile-home__summary" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((v) => !v)}>
      <CircleAlert size={22} aria-hidden={true} className="mobile-home__alert" />
      <span className="mobile-home__grow">{label}</span>
      <ChevronDown size={20} aria-hidden={true} className={open ? 'mobile-home__chevron mobile-home__chevron--open' : 'mobile-home__chevron'} />
    </button>
    <div id={listId} hidden={!open}>{children}</div>
  </>;
}

interface LegendRow { readonly id: string; readonly label: string; readonly value: Money; readonly categoryId: string | null }

/**
 * The three biggest spending categories and one "Other" row for the rest, with each share of the
 * month's spending. Sums are exact `Money`; a share is a plotting fraction and a basis-point figure.
 */
function spendingLegend(items: OverviewModel['spendingByCategory'], currency: string): { rows: LegendRow[]; slices: DonutSlice[]; bp: Map<string, bigint> } {
  const positive = items.filter((item) => item.value.isPositive());
  const total = positive.reduce((sum, item) => sum.plus(item.value), Money.zero(currency));
  const rows: LegendRow[] = positive.slice(0, 3).map((item) => ({ id: item.categoryId, label: item.label, value: item.value, categoryId: item.categoryId }));
  const rest = positive.slice(3);
  if (rest.length > 0) rows.push({ id: 'other', label: 'Other', value: rest.reduce((sum, item) => sum.plus(item.value), Money.zero(currency)), categoryId: null });
  const bp = new Map<string, bigint>();
  const slices: DonutSlice[] = [];
  if (total.isPositive()) for (const row of rows) {
    const basis = (row.value.minorUnits * 10_000n) / total.minorUnits;
    bp.set(row.id, basis);
    slices.push({ id: row.id, share: Number(basis) / 10_000 });
  }
  return { rows, slices, bp };
}

/** Money in and money out for the month, side by side (the redesign's split card), linking to Reports. */
function MoneyFlowCard({ flow, month, index }: { flow: OverviewModel['monthFlow']; month: string; index: number }): ReactElement {
  return <Link className="m-card m-press m-enter mobile-home__flow" to={`/reports?month=${month}&view=flow`} style={enterIndex(index)} aria-label="Money in and out this month">
    <span className="mobile-home__flow-side m-fit-box">
      <span className="mobile-home__flow-label"><ArrowDownLeft size={18} aria-hidden={true} className="mobile-home__in" />Money in</span>
      <FitFigure value={flow.income} className="mobile-home__flow-value"><MoneyText value={flow.income} testId="mobile-money-in" /></FitFigure>
    </span>
    <span className="mobile-home__flow-side m-fit-box">
      <span className="mobile-home__flow-label"><ArrowUpRight size={18} aria-hidden={true} className="mobile-home__out" />Money out</span>
      <FitFigure value={flow.spending.abs()} className="mobile-home__flow-value"><MoneyText value={flow.spending.abs()} testId="mobile-money-out" /></FitFigure>
    </span>
  </Link>;
}

interface AccountGroup { readonly id: string; readonly title: string; readonly caption: string; readonly count: number; readonly total: Money; readonly to: string; readonly Icon: LucideIcon }

/**
 * "Your accounts": bank accounts, credit cards and the portfolio, each a card with its count and its
 * exact total. Bank is checking, savings and cash; credit is cards and other debts; the portfolio is
 * the investments' market value when there is one. A group with no open account is left out.
 */
export function accountGroups(model: Pick<OverviewModel, 'accounts' | 'investments' | 'currency'>): AccountGroup[] {
  const open = model.accounts.filter((row) => !row.archived);
  const sum = (types: readonly string[]) => {
    const rows = open.filter((row) => types.includes(row.account.type));
    return { count: rows.length, total: rows.reduce((total, row) => total.plus(row.currentBalance), Money.zero(model.currency)) };
  };
  const bank = sum(['checking', 'savings', 'cash']);
  const credit = sum(['credit', 'liability']);
  const groups: AccountGroup[] = [];
  if (bank.count > 0) groups.push({ id: 'bank', title: 'Bank accounts', caption: 'Available balance', ...bank, to: '/settings/accounts', Icon: Landmark });
  if (credit.count > 0) groups.push({ id: 'credit', title: 'Credit cards', caption: 'Outstanding', count: credit.count, total: credit.total.abs(), to: '/settings/accounts', Icon: CreditCard });
  if (model.investments !== null) groups.push({ id: 'portfolio', title: 'Portfolio', caption: 'Market value', count: model.investments.accountCount, total: model.investments.marketValue, to: '/investments', Icon: TrendingUp });
  return groups;
}

function AccountsSection({ model, index }: { model: OverviewModel; index: number }): ReactElement | null {
  const groups = accountGroups(model);
  if (groups.length === 0) return null;
  return <section className="mobile-home__accounts m-enter" style={enterIndex(index)} aria-labelledby="mobile-your-accounts">
    <h2 id="mobile-your-accounts" className="mobile-home__subhead">Your accounts</h2>
    <ul className="mobile-home__account-grid">
      {groups.map(({ id, title, caption, count, total, to, Icon }) => <li key={id} className={id === 'bank' ? 'mobile-home__account--wide' : undefined}>
        <Link className="m-card m-press mobile-home__account m-fit-box" to={to} data-testid={`mobile-accounts-${id}`}>
          <span className="mobile-home__account-head">
            <span className="mobile-home__account-icon"><Icon size={20} aria-hidden={true} /></span>
            <span className="mobile-home__account-title">{title}</span>
            <span className="mobile-home__count" aria-label={`${count} ${count === 1 ? 'account' : 'accounts'}`}>{count}</span>
          </span>
          <span className="mobile-home__label">{caption}</span>
          <FitFigure value={total} className="mobile-home__account-value"><MoneyText value={total} /></FitFigure>
        </Link>
      </li>)}
    </ul>
  </section>;
}

function HomeContent({ model, selected, queue, daily, onAttention }: { model: OverviewModel; selected: OverviewData['selected']; queue: Pick<CaptureQueue, 'list'>; daily: ReturnType<typeof dailyAllowance>; onAttention?: (count: number) => void }): ReactElement {
  const lead = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || lead.current === null) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry !== undefined) setScrolled(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
    });
    observer.observe(lead.current);
    return () => observer.disconnect();
  }, []);
  const { purchases, failed } = useCaptured(queue);
  const remaining = model.budgetPulse.remaining;
  const tone = remaining.isNegative() ? 'negative' : 'neutral';
  const watch = model.budgetRows.filter((row) => row.isOverspent || (row.usedBp !== null && row.usedBp >= 9000n)).slice(0, 3);
  const budgetLink = `/budget?month=${selected}`;
  const latest = purchases[0];
  const names = model.categoryNames;
  const spent = model.budgetPulse.spent;
  const budgeted = model.budgetPulse.available;
  const legend = spendingLegend(model.spendingByCategory, model.currency);
  const from = monthStartDate(model.month);
  const to = monthEndDate(model.month);
  const hasAttention = latest !== undefined || watch.length > 0;
  const attentionCount = (latest === undefined ? 0 : 1) + watch.length;
  useEffect(() => { onAttention?.(attentionCount); return () => onAttention?.(0); }, [attentionCount, onAttention]);
  // Cards rise in order, top to bottom (DESIGN.md, Motion): the hero is 1, the tiles 2, and so on.
  let next = 0;
  const slot = (): number => ++next;
  return <div className="mobile-home">
    <div className="mobile-home__sticky" hidden={!scrolled} aria-hidden="true">
      <div data-testid="mobile-spend-sticky">Left to spend <MoneyText value={remaining} tone={tone} /></div>
    </div>
    <NetWorthHero value={model.monthEndNetWorth} series={model.netWorthHistory} index={slot()} />
    <QuickActions month={String(selected)} index={slot()} />
    <MoneyFlowCard flow={model.monthFlow} month={String(selected)} index={slot()} />
    <div ref={lead}><section className="mobile-home__lead m-card m-enter m-fit-box" style={enterIndex(slot())} aria-label="Left to spend">
      <div className="mobile-home__lead-head">
        <div className="mobile-home__label">Left to spend</div>
        <Link className="mobile-home__lead-link m-press" to={budgetLink} aria-label="Full budget"><ChevronRight size={22} aria-hidden={true} /></Link>
      </div>
      <FitFigure value={remaining} className="mobile-home__figure">
        <MoneyText value={remaining} tone={tone} testId="mobile-left-to-spend" />
      </FitFigure>
      {daily !== null && <p className="mobile-home__muted"><MoneyText value={daily.amount} /> a day</p>}
      <Meter label="Budget used this month" valueBp={model.budgetPulse.usedBp}
        tone={budgetTone({ isOverspent: remaining.isNegative(), usedBp: model.budgetPulse.usedBp })}
        valueText={model.budgetPulse.usedBp === null ? 'Nothing available to spend' : `${basisPointsText(model.budgetPulse.usedBp)} used`} />
      <p className="mobile-home__caption"><span><MoneyText value={spent} /> spent</span><span>of <MoneyText value={budgeted} /></span></p>
      <div className="mobile-home__where">
        <h2 className="mobile-home__subhead">Where it went</h2>
        {legend.rows.length === 0 ? <p className="mobile-home__muted">No cleared spending this month.</p> : <div className="mobile-home__donut-row">
          <SpendingDonut slices={legend.slices} />
          <ul className="mobile-home__legend" aria-label="Spending by category">
            {legend.rows.map((row, index) => <li key={row.id}>
              <span className="mobile-home__swatch" style={{ background: `var(--m-series-${index + 1})` }} aria-hidden="true" />
              {row.categoryId === null
                ? <span className="mobile-home__legend-name">{row.label}</span>
                : <Link className="mobile-home__legend-name" to={transactionsDrillLink({ kinds: ['expense'], status: 'cleared', from, to, categoryId: row.categoryId })}>{row.label}</Link>}
              <span className="mobile-home__legend-amount"><MoneyText value={row.value} sign="auto" align="right" />
                <span className="mobile-home__legend-share">{basisPointsText(legend.bp.get(row.id) ?? 0n)}</span></span>
            </li>)}
          </ul>
        </div>}
      </div>
    </section></div>
    <AccountsSection model={model} index={slot()} />
    {model.upcomingBills !== null && <Section title="Upcoming bills" index={slot()}>
      <UpcomingBillsList compact={true} bills={model.upcomingBills} accounts={model.accounts.map((row) => row.account)} categories={model.categories} />
    </Section>}
    {hasAttention && <section id="mobile-needs-attention" tabIndex={-1} className="mobile-home__attention-list m-card m-enter" style={enterIndex(slot())} aria-label="Needs attention">
      <AttentionSummary count={(latest === undefined ? 0 : 1) + watch.length}
        label={attentionLabel(watch.length, purchases.length)}>
        <ul>
          {latest !== undefined && <AttentionRow to="/transactions" state={{ openCapturedSpending: true }}>
            {purchases.length} card {purchases.length === 1 ? 'purchase' : 'purchases'} to confirm
            <span className="mobile-home__detail">{latest.parsed?.merchant ?? 'Purchase details to check'}
              {/* Alert text, not ledger money: shown as read, so an unusual currency can never break the home. */}
              {' · '}{latest.parsed === undefined ? 'Amount to check' : latest.parsed.currency === undefined
                ? `${latest.parsed.total} (currency to check)`
                : <span className="num">{latest.parsed.currency} {latest.parsed.total}</span>}</span>
            {failed && <span className="mobile-home__detail" role="status">Couldn't refresh.</span>}
          </AttentionRow>}
          {watch.map((row) => <AttentionRow key={row.categoryId} to={budgetLink}>
            {row.remaining.isZero()
              ? <>{row.name} is <span className="mobile-home__amount">all used</span></>
              : <>{row.name} {row.isOverspent ? 'is' : 'has'} <span className="mobile-home__amount"><MoneyText value={row.remaining.abs()} tone="attention" /> {row.isOverspent ? 'over' : 'left'}</span></>}
          </AttentionRow>)}
        </ul>
        {watch.length > 0 && model.budgetRows.length > watch.length && <Link className="mobile-home__quiet mobile-home__all" to={budgetLink}>All {model.budgetRows.length} budgets</Link>}
      </AttentionSummary>
    </section>}
    <Section title="Recent" index={slot()} link={{ to: '/transactions', label: 'See all' }}>
      {model.recentTransactions.items.length === 0 ? <p className="mobile-home__muted">No transactions yet.</p> : <ul>{model.recentTransactions.items.slice(0, 4).map((item) => {
        const tx = item.transaction;
        const needsCategory = (tx.kind === 'expense' || tx.kind === 'income') && tx.splits.length === 0 && tx.categoryId === undefined;
        const category = tx.categoryId === undefined ? undefined : names.get(tx.categoryId);
        const route = tx.kind === 'transfer' ? transferRoute(item) : undefined;
        return <li key={tx.id}>
          <Link className="mobile-home__row mobile-home__recent m-press" to={transactionsDrillLink({ accountId: tx.accountId, status: tx.status, from: String(tx.date), to: String(tx.date) })}>
            <span className="mobile-home__grow">
              <span className="mobile-home__payee">{tx.memo || 'No description'}</span>
              <span className="mobile-home__detail"><DateText value={String(tx.date)} />
                {tx.kind === 'transfer' ? <>{' · '}<span className="mobile-home__transfer">Transfer{route === undefined ? '' : `: ${route}`}</span></>
                  : needsCategory ? <>{' · '}<span className="mobile-home__needs">Needs a category</span></>
                  : category !== undefined && <>{' · '}{category}</>}</span>
            </span>
            <span className="mobile-home__amount"><MoneyText value={tx.amount} sign="signed" tone={tx.kind === 'transfer' ? 'muted' : tx.amount.isNegative() ? 'spending' : 'positive'} /></span>
          </Link>
        </li>;
      })}</ul>}
    </Section>
    <Section title="Goals" index={slot()} link={{ to: `/goals?month=${selected}`, label: 'All goals' }}>
      {model.goalRows.length === 0 ? <p className="mobile-home__muted">No goals yet.</p> : <ul>{model.goalRows.slice(0, 3).map((goal) => <li key={goal.id} className="mobile-home__goal">
        <div className="mobile-home__facts"><span>{goal.name}</span><MoneyText value={goal.saved} /></div>
        <Meter label={`${goal.name} funded`} valueBp={goal.completionBps} tone={goal.isComplete ? 'positive' : goal.isOverdue ? 'attention' : 'accent'} valueText={`${basisPointsText(BigInt(goal.completionBps))} funded`} />
      </li>)}</ul>}
    </Section>
  </div>;
}

/** Placeholders in the shape of the content while the overview loads (DESIGN.md, Loading). */
function HomeSkeleton(): ReactElement {
  return <div className="mobile-home" aria-busy="true" aria-live="polite">
    <span className="meridian-visually-hidden">Loading your overview…</span>
    <div className="m-skeleton mobile-home__skeleton mobile-home__skeleton--hero" aria-hidden="true" />
    <div className="m-skeleton mobile-home__skeleton mobile-home__skeleton--tiles" aria-hidden="true" />
    <div className="m-skeleton mobile-home__skeleton mobile-home__skeleton--card" aria-hidden="true" />
  </div>;
}

export function MobileHome({ data, queue = nativeCaptureQueue }: { data: OverviewData; queue?: Pick<CaptureQueue, 'list'> }): ReactElement {
  const display = formatMonth(data.selected);
  const [attention, setAttention] = useState(0);
  const [bellNote, setBellNote] = useState(false);
  const model = data.model;
  const showHome = data.error === null && !data.loading && model !== null && model.history.hasAnyTransaction;
  const daily = showHome ? dailyAllowance(data.selected, model.budgetPulse.remaining, new Date()) : null;
  let content: ReactNode;
  if (data.error !== null) content = <ErrorNote title="We couldn't load your overview" detail={`${data.error.message} Reload to try again.`} />;
  else if (data.loading || model === null) content = <HomeSkeleton />;
  else if (model.accounts.length === 0 && !model.history.hasAnyTransaction) content = <FirstRunWelcome />;
  else if (!model.history.hasAnyTransaction) content = <NoTransactionsState />;
  else content = <HomeContent model={model} selected={data.selected} queue={queue} daily={daily} onAttention={setAttention} />;
  return <div className="mobile-home-page m-app m-home">
    <HomeHeader attention={attention} onBell={() => {
      const target = document.getElementById('mobile-needs-attention');
      if (target === null) { setBellNote(true); return; }
      setBellNote(false);
      target.scrollIntoView({ block: 'start' });
      target.focus({ preventScroll: true });
      const summary = target.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
      summary?.click();
    }} />
    {bellNote && <p className="m-home__bell-note" role="status">Nothing needs you right now.</p>}
    <p className="m-home__greeting">{greetingFor(new Date())}</p>
    <PageHeader title={display}
      {...(daily !== null ? { context: `${daily.days} ${daily.days === 1 ? 'day' : 'days'} left` } : {})}
      {...(data.error === null ? { actions: <MonthPicker id="mobile-home-month" value={data.selected} display={display} onSelect={data.gotoMonth}><CalendarDays size={22} aria-hidden={true} /></MonthPicker> } : {})} />
    {content}
  </div>;
}
