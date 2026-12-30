import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowDown, ArrowUp, BriefcaseBusiness, ChevronRight, CreditCard, Landmark, type LucideIcon } from 'lucide-react';
import { ErrorNote, FitFigure } from '../../components/ui';
import { Money } from '../../domain/money';
import { filterQueuedAlerts, groupAlerts, type CapturedPurchase } from '../../capture/alerts';
import { isNativeApp, nativeCaptureQueue, type CaptureQueue } from '../../capture/native';
import { HIDDEN_AMOUNT, HomeAmount, HomeHeader, NetWorthHero, enterIndex } from './HomeParts';
import type { OverviewData } from './OverviewProvider';
import type { OverviewModel } from './query';
import './MobileHome.css';
import { FirstRunWelcome, NoTransactionsState } from '../transactions/FirstRunWelcome';
import { UpcomingBillsList, billTint } from '../recurring/UpcomingBills';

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

const HIDE_KEY = 'meridian.home.hide-balances.v1';

/** The eye on the hero: hides every balance on Home, and the choice is kept on this device. */
function useHiddenBalances(): [boolean, () => void] {
  const [hidden, setHidden] = useState(() => {
    try { return window.localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; }
  });
  const toggle = useCallback(() => setHidden((was) => {
    try { window.localStorage.setItem(HIDE_KEY, was ? '0' : '1'); } catch { /* the choice just isn't kept */ }
    return !was;
  }), []);
  return [hidden, toggle];
}

/** A section with an 18px title on the left and an optional round arrow link on the right. */
function Section({ id, title, action, index, children }: { id: string; title: string; action?: ReactNode; index: number; children: ReactNode }): ReactElement {
  return <section className="mobile-home__section m-enter" style={enterIndex(index)} aria-labelledby={id}>
    <div className="mobile-home__head">
      <h2 id={id}>{title}</h2>
      {action}
    </div>
    {children}
  </section>;
}

/** The round arrow on the right of a section title, as on the board. */
function SectionArrow({ to, label }: { to: string; label: string }): ReactElement {
  return <Link className="mobile-home__arrow m-press" to={to} aria-label={label}><ChevronRight size={22} strokeWidth={2.2} aria-hidden={true} /></Link>;
}

/** "December so far" for the month in progress, otherwise the month and year. */
export function monthHeading(selected: string, now: Date): string {
  const [year, month] = selected.split('-').map(Number) as [number, number];
  const name = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
  const current = now.getFullYear() === year && now.getMonth() + 1 === month;
  return current ? `${name} so far` : `${name} ${year}`;
}

/** "2,000" or "2,000.50": an amount without its currency, for "left of 2,000" after an amount that names it. */
export function plainAmount(value: Money): string {
  const [whole, fraction = '00'] = value.abs().toDecimalString().split('.');
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return /^0*$/.test(fraction) ? grouped : `${grouped}.${fraction}`;
}

export interface BudgetLine { readonly usedPercent: number; readonly over: boolean; readonly status: string }

/**
 * The budget line under money in and out, as on the board: how much of the month's budget is used, and
 * whether spending is on track for the day of the month. Null when the month has no budget.
 */
export function budgetLine(pulse: OverviewModel['budgetPulse'], selected: string, now: Date): BudgetLine | null {
  if (!pulse.available.isPositive() || pulse.usedBp === null) return null;
  const usedBp = Number(pulse.usedBp);
  const usedPercent = Math.max(0, Math.min(100, Math.round(usedBp / 100)));
  const over = pulse.remaining.isNegative();
  const [year, month] = selected.split('-').map(Number) as [number, number];
  const current = now.getFullYear() === year && now.getMonth() + 1 === month;
  if (!current) return { usedPercent, over, status: over ? 'Over budget' : 'Within budget' };
  const day = now.getDate();
  const days = new Date(year, month, 0).getDate();
  const pace = over ? 'Over budget' : usedBp * days <= day * 10_000 ? 'On track' : 'Spending ahead of pace';
  return { usedPercent, over, status: `${pace} · day ${day} of ${days}` };
}

/** Money in and money out for the month, then the budget line; the whole card opens Money in/out. */
function MonthCard({ model, selected, to, hidden }: { model: OverviewModel; selected: string; to: string; hidden: boolean }): ReactElement {
  const flow = model.monthFlow;
  const pulse = model.budgetPulse;
  const budget = budgetLine(pulse, selected, new Date());
  return <Link className="m-card m-press mobile-home__month" to={to}>
    <span className="mobile-home__flow">
      <span className="mobile-home__flow-side m-fit-box">
        <span className="mobile-home__flow-label"><ArrowUp className="mobile-home__in" size={14} strokeWidth={2.6} aria-hidden={true} />Money in</span>
        <FitFigure value={flow.income} className="mobile-home__flow-value"><HomeAmount value={flow.income} hidden={hidden} testId="mobile-money-in" /></FitFigure>
      </span>
      <span className="mobile-home__flow-side m-fit-box">
        <span className="mobile-home__flow-label"><ArrowDown className="mobile-home__out" size={14} strokeWidth={2.6} aria-hidden={true} />Money out</span>
        <FitFigure value={flow.spending.abs()} className="mobile-home__flow-value"><HomeAmount value={flow.spending.abs()} hidden={hidden} testId="mobile-money-out" /></FitFigure>
      </span>
    </span>
    {budget !== null && <span className="mobile-home__budget" data-testid="mobile-budget">
      <span className="mobile-home__budget-row">
        <span className="mobile-home__label">Budget</span>
        <span><strong><HomeAmount value={pulse.remaining.abs()} hidden={hidden} /></strong>{' '}
          <span className="mobile-home__label">{budget.over ? 'over' : 'left of'} {hidden ? HIDDEN_AMOUNT : plainAmount(pulse.available)}</span></span>
      </span>
      <span className="mobile-home__bar" role="img" aria-label={`${budget.usedPercent}% of budget used`}>
        <span className={budget.over ? 'mobile-home__bar-fill mobile-home__bar-fill--over' : 'mobile-home__bar-fill'} style={{ width: `${budget.usedPercent}%` }} />
      </span>
      <span className="mobile-home__detail">{budget.status}</span>
    </span>}
  </Link>;
}

interface AccountGroup { readonly id: string; readonly title: string; readonly caption: string; readonly count: number; readonly total: Money; readonly to: string }

/**
 * "Your accounts": bank accounts, credit cards and the portfolio, each a row with its exact total. Bank is
 * checking, savings and cash; credit is cards and other debts; the portfolio is the investments' market value
 * when there is one. A group with no open account is left out.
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
  if (bank.count > 0) groups.push({ id: 'bank', title: 'Bank accounts', caption: `${bank.count} ${bank.count === 1 ? 'account' : 'accounts'} · available`, ...bank, to: '/transactions' });
  if (credit.count > 0) groups.push({ id: 'credit', title: 'Credit cards', caption: 'Outstanding', count: credit.count, total: credit.total.abs(), to: '/transactions' });
  if (model.investments !== null) groups.push({ id: 'portfolio', title: 'Portfolio', caption: 'Market value', count: model.investments.accountCount, total: model.investments.marketValue, to: '/investments' });
  return groups;
}

const ACCOUNT_ICON: Record<string, { Icon: LucideIcon; tint: string }> = {
  bank: { Icon: Landmark, tint: 'teal' },
  credit: { Icon: CreditCard, tint: 'rose' },
  portfolio: { Icon: BriefcaseBusiness, tint: 'indigo' },
};

function AccountsSection({ model, index, hidden }: { model: OverviewModel; index: number; hidden: boolean }): ReactElement | null {
  const groups = accountGroups(model);
  if (groups.length === 0) return null;
  return <Section id="mobile-your-accounts" title="Your accounts" index={index}>
    <ul className="m-card mobile-home__rows">
      {groups.map(({ id, title, caption, total, to }) => {
        const { Icon, tint } = ACCOUNT_ICON[id]!;
        return <li key={id}>
          <Link className="mobile-home__row m-fit-box" to={to} data-testid={`mobile-accounts-${id}`}>
            <span className={`mobile-home__row-icon m-tint--${tint}`} aria-hidden="true"><Icon size={20} /></span>
            <span className="mobile-home__grow">
              <span className="mobile-home__row-title">{title}</span>
              <span className="mobile-home__detail">{caption}</span>
            </span>
            <FitFigure value={total} className="mobile-home__row-value"><HomeAmount value={total} hidden={hidden} /></FitFigure>
          </Link>
        </li>;
      })}
    </ul>
  </Section>;
}

/** The total of the purchases to confirm, when every alert is a payment in the same currency; otherwise null. */
export function confirmTotal(purchases: readonly CapturedPurchase[]): Money | null {
  const currency = purchases[0]?.parsed?.currency;
  if (currency === undefined) return null;
  try {
    let total: Money | null = null;
    for (const purchase of purchases) {
      if (purchase.parsed?.currency !== currency || purchase.parsed.direction === 'in') return null;
      const amount = Money.fromDecimalString(purchase.parsed.total, currency);
      total = total === null ? amount : total.plus(amount);
    }
    return total;
  } catch { return null; }
}

/**
 * Card purchases the phone read from bank notifications, waiting to be confirmed, as one compact card at the
 * top of Home (the approved board): up to three letters for the shops, how many there are, and their total
 * when the alerts agree on a currency. The card opens the review. Alert text, not ledger money.
 */
function ToConfirmCard({ purchases, failed, index, hidden }: { purchases: readonly CapturedPurchase[]; failed: boolean; index: number; hidden: boolean }): ReactElement {
  const total = confirmTotal(purchases);
  const count = purchases.length;
  return <div className="m-enter mobile-home__confirm-wrap" style={enterIndex(index)}>
    <Link id="mobile-to-confirm" className="mobile-home__confirm m-press" to="/transactions" state={{ openCapturedSpending: true }}>
      <span className="mobile-home__avatars" aria-hidden="true">
        {purchases.slice(0, 3).map((purchase, i) => {
          const name = purchase.parsed?.merchant ?? '?';
          return <span key={i} className={`mobile-home__avatar m-tint--${billTint(name)}`}>{name.trim().charAt(0).toUpperCase() || '?'}</span>;
        })}
      </span>
      <span className="mobile-home__grow">
        <span className="mobile-home__payee">{count} {count === 1 ? 'purchase' : 'purchases'} to confirm</span>
        <span className="mobile-home__detail">From bank alerts{total === null ? '' : <> · <HomeAmount value={total} hidden={hidden} /></>}</span>
      </span>
      <ChevronRight className="mobile-home__confirm-chevron" size={20} strokeWidth={2.2} aria-hidden={true} />
    </Link>
    {failed && <p className="mobile-home__detail mobile-home__confirm-note" role="status">Couldn't refresh.</p>}
  </div>;
}

function HomeContent({ model, selected, queue, hidden, onToggleHidden }: {
  model: OverviewModel; selected: OverviewData['selected']; queue: Pick<CaptureQueue, 'list'>;
  hidden: boolean; onToggleHidden: () => void;
}): ReactElement {
  const { purchases, failed } = useCaptured(queue);
  const flowLink = `/reports?month=${selected}&view=flow`;
  const heading = monthHeading(String(selected), new Date());
  // Cards rise in order, top to bottom (DESIGN.md, Motion).
  let next = 0;
  const slot = (): number => ++next;
  return <div className="mobile-home">
    {purchases.length > 0 && <ToConfirmCard purchases={purchases} failed={failed} index={slot()} hidden={hidden} />}
    <NetWorthHero value={model.monthEndNetWorth} series={model.netWorthHistory} index={slot()} hidden={hidden} onToggleHidden={onToggleHidden} />
    <Section id="mobile-month" title={heading} index={slot()} action={<SectionArrow to={flowLink} label={`${heading.split(' ')[0]} details`} />}>
      <MonthCard model={model} selected={String(selected)} to={flowLink} hidden={hidden} />
    </Section>
    <AccountsSection model={model} index={slot()} hidden={hidden} />
    {model.upcomingBills !== null && <Section id="mobile-coming-up" title="Coming up" index={slot()} action={<SectionArrow to="/bills" label="See all upcoming bills" />}>
      <div className="m-card mobile-home__bills">
        <UpcomingBillsList variant="rows" hideAmounts={hidden} bills={model.upcomingBills} accounts={model.accounts.map((row) => row.account)} categories={model.categories} />
      </div>
    </Section>}
  </div>;
}

/** Placeholders in the shape of the content while the overview loads (DESIGN.md, Loading). */
function HomeSkeleton(): ReactElement {
  return <div className="mobile-home" aria-busy="true" aria-live="polite">
    <span className="meridian-visually-hidden">Loading your overview…</span>
    <div className="m-skeleton mobile-home__skeleton mobile-home__skeleton--hero" aria-hidden="true" />
    <div className="m-skeleton mobile-home__skeleton mobile-home__skeleton--card" aria-hidden="true" />
  </div>;
}

export function MobileHome({ data, queue = nativeCaptureQueue }: { data: OverviewData; queue?: Pick<CaptureQueue, 'list'> }): ReactElement {
  const [hidden, toggleHidden] = useHiddenBalances();
  const model = data.model;
  let content: ReactNode;
  if (data.error !== null) content = <ErrorNote title="We couldn't load your overview" detail={`${data.error.message} Reload to try again.`} />;
  else if (data.loading || model === null) content = <HomeSkeleton />;
  else if (model.accounts.length === 0 && !model.history.hasAnyTransaction) content = <FirstRunWelcome />;
  else if (!model.history.hasAnyTransaction) content = <NoTransactionsState />;
  else content = <HomeContent model={model} selected={data.selected} queue={queue} hidden={hidden} onToggleHidden={toggleHidden} />;
  return <div className="mobile-home-page m-app m-home">
    <HomeHeader />
    {content}
  </div>;
}
