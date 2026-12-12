import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { SlidersHorizontal } from 'lucide-react';
import { ErrorNote, FitFigure } from '../../components/ui';
import { Money } from '../../domain/money';
import { filterQueuedAlerts, groupAlerts, type CapturedPurchase } from '../../capture/alerts';
import { isNativeApp, nativeCaptureQueue, type CaptureQueue } from '../../capture/native';
import { HomeAmount, HomeHeader, NetWorthHero, QuickActions, enterIndex } from './HomeParts';
import { DateText } from '../format/DateText';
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

/** A section with a 17px title on the left and an optional link or button on the right. */
function Section({ id, title, action, index, children }: { id: string; title: string; action?: ReactNode; index: number; children: ReactNode }): ReactElement {
  return <section className="mobile-home__section m-enter" style={enterIndex(index)} aria-labelledby={id}>
    <div className="mobile-home__head">
      <h2 id={id}>{title}</h2>
      {action}
    </div>
    {children}
  </section>;
}

/** "December so far" for the month in progress, otherwise the month and year. */
export function monthHeading(selected: string, now: Date): string {
  const [year, month] = selected.split('-').map(Number) as [number, number];
  const name = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
  const current = now.getFullYear() === year && now.getMonth() + 1 === month;
  return current ? `${name} so far` : `${name} ${year}`;
}

/** Money in and money out for the month, side by side, each with a coloured dot; the card opens Money in/out. */
function MoneyFlowCard({ flow, to, hidden }: { flow: OverviewModel['monthFlow']; to: string; hidden: boolean }): ReactElement {
  return <Link className="m-card m-press mobile-home__flow" to={to} aria-label="Money in and out this month">
    <span className="mobile-home__flow-side m-fit-box">
      <span className="mobile-home__flow-label"><span className="mobile-home__dot mobile-home__dot--in" aria-hidden="true" />Money in</span>
      <FitFigure value={flow.income} className="mobile-home__flow-value"><HomeAmount value={flow.income} hidden={hidden} testId="mobile-money-in" /></FitFigure>
    </span>
    <span className="mobile-home__flow-side m-fit-box">
      <span className="mobile-home__flow-label"><span className="mobile-home__dot mobile-home__dot--out" aria-hidden="true" />Money out</span>
      <FitFigure value={flow.spending.abs()} className="mobile-home__flow-value"><HomeAmount value={flow.spending.abs()} hidden={hidden} testId="mobile-money-out" /></FitFigure>
    </span>
  </Link>;
}

interface AccountGroup { readonly id: string; readonly title: string; readonly caption: string; readonly count: number; readonly total: Money; readonly to: string }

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
  if (bank.count > 0) groups.push({ id: 'bank', title: 'Bank accounts', caption: 'Available balance', ...bank, to: '/transactions' });
  if (credit.count > 0) groups.push({ id: 'credit', title: 'Credit cards', caption: 'Outstanding', count: credit.count, total: credit.total.abs(), to: '/transactions' });
  if (model.investments !== null) groups.push({ id: 'portfolio', title: 'Portfolio', caption: 'Market value', count: model.investments.accountCount, total: model.investments.marketValue, to: '/investments' });
  return groups;
}

function AccountsSection({ model, index, hidden }: { model: OverviewModel; index: number; hidden: boolean }): ReactElement | null {
  const groups = accountGroups(model);
  if (groups.length === 0) return null;
  return <Section id="mobile-your-accounts" title="Your accounts" index={index}
    action={<Link className="mobile-home__head-icon m-press" to="/settings/accounts" aria-label="Manage accounts"><SlidersHorizontal size={20} aria-hidden={true} /></Link>}>
    <ul className="mobile-home__account-grid">
      {groups.map(({ id, title, caption, count, total, to }) => <li key={id} className={id === 'bank' ? 'mobile-home__account--wide' : undefined}>
        <Link className="m-card m-press mobile-home__account m-fit-box" to={to} data-testid={`mobile-accounts-${id}`}>
          <span className="mobile-home__account-title">{title}
            {id === 'bank' && <span className="mobile-home__count" aria-label={`${count} ${count === 1 ? 'account' : 'accounts'}`}>{count}</span>}</span>
          <span className="mobile-home__account-figure">
            <span className="mobile-home__label">{caption}</span>
            <FitFigure value={total} className="mobile-home__account-value"><HomeAmount value={total} hidden={hidden} /></FitFigure>
          </span>
        </Link>
      </li>)}
    </ul>
  </Section>;
}

/**
 * Card purchases the phone read from bank notifications, waiting to be confirmed: the newest one with its
 * amount as the alert gave it, and one button that opens the review. Alert text, not ledger money: shown as
 * read, so an unusual currency can never break Home.
 */
function ToConfirmCard({ purchases, failed, index }: { purchases: readonly CapturedPurchase[]; failed: boolean; index: number }): ReactElement {
  const latest = purchases[0]!;
  const next = purchases[1];
  const name = latest.parsed?.merchant ?? 'Purchase details to check';
  const review = { openCapturedSpending: true };
  return <section id="mobile-to-confirm" tabIndex={-1} className="m-card m-enter mobile-home__confirm" style={enterIndex(index)} aria-labelledby="mobile-to-confirm-h">
    <div className="mobile-home__head">
      <h2 id="mobile-to-confirm-h">To confirm <span className="mobile-home__pill" aria-label={`${purchases.length} to confirm`}>{purchases.length}</span></h2>
      <Link className="mobile-home__quiet" to="/transactions" state={review}>Review all</Link>
    </div>
    <div className="mobile-home__confirm-row">
      <span className={`mobile-home__avatar m-tint--${billTint(name)}`} aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>
      <span className="mobile-home__grow">
        <span className="mobile-home__payee">{name}</span>
        <span className="mobile-home__detail"><DateText value={String(latest.date)} /></span>
      </span>
      <span className="mobile-home__amount">{latest.parsed === undefined ? 'Amount to check' : latest.parsed.currency === undefined
        ? `${latest.parsed.total} (currency to check)`
        : <span className="num"><span className="num__code">{latest.parsed.currency}</span> {latest.parsed.total}</span>}</span>
    </div>
    <Link className="mobile-home__confirm-btn m-press" to="/transactions" state={review}>Review and confirm</Link>
    {next !== undefined && <p className="mobile-home__detail">Next: {next.parsed?.merchant ?? 'a purchase to check'}{purchases.length > 2 ? ` and ${purchases.length - 2} more` : ''}</p>}
    {failed && <p className="mobile-home__detail" role="status">Couldn't refresh.</p>}
  </section>;
}

function HomeContent({ model, selected, queue, hidden, onToggleHidden, onAttention }: {
  model: OverviewModel; selected: OverviewData['selected']; queue: Pick<CaptureQueue, 'list'>;
  hidden: boolean; onToggleHidden: () => void; onAttention?: (count: number) => void;
}): ReactElement {
  const { purchases, failed } = useCaptured(queue);
  useEffect(() => { onAttention?.(purchases.length); return () => onAttention?.(0); }, [purchases.length, onAttention]);
  const flowLink = `/reports?month=${selected}&view=flow`;
  const openAccounts = model.accounts.filter((row) => !row.archived).length;
  // Cards rise in order, top to bottom (DESIGN.md, Motion).
  let next = 0;
  const slot = (): number => ++next;
  return <div className="mobile-home">
    {purchases.length > 0 && <ToConfirmCard purchases={purchases} failed={failed} index={slot()} />}
    <NetWorthHero value={model.monthEndNetWorth} series={model.netWorthHistory} index={slot()} hidden={hidden} onToggleHidden={onToggleHidden} />
    <QuickActions index={slot()} canTransfer={openAccounts > 1} />
    <Section id="mobile-month" title={monthHeading(String(selected), new Date())} index={slot()}
      action={<Link className="mobile-home__quiet" to={flowLink}>Money in/out</Link>}>
      <MoneyFlowCard flow={model.monthFlow} to={flowLink} hidden={hidden} />
    </Section>
    <AccountsSection model={model} index={slot()} hidden={hidden} />
    {model.upcomingBills !== null && <Section id="mobile-coming-up" title="Coming up" index={slot()}>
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
    <div className="m-skeleton mobile-home__skeleton mobile-home__skeleton--tiles" aria-hidden="true" />
    <div className="m-skeleton mobile-home__skeleton mobile-home__skeleton--card" aria-hidden="true" />
  </div>;
}

export function MobileHome({ data, queue = nativeCaptureQueue }: { data: OverviewData; queue?: Pick<CaptureQueue, 'list'> }): ReactElement {
  const [attention, setAttention] = useState(0);
  const [bellNote, setBellNote] = useState(false);
  const [hidden, toggleHidden] = useHiddenBalances();
  const model = data.model;
  let content: ReactNode;
  if (data.error !== null) content = <ErrorNote title="We couldn't load your overview" detail={`${data.error.message} Reload to try again.`} />;
  else if (data.loading || model === null) content = <HomeSkeleton />;
  else if (model.accounts.length === 0 && !model.history.hasAnyTransaction) content = <FirstRunWelcome />;
  else if (!model.history.hasAnyTransaction) content = <NoTransactionsState />;
  else content = <HomeContent model={model} selected={data.selected} queue={queue} hidden={hidden} onToggleHidden={toggleHidden} onAttention={setAttention} />;
  return <div className="mobile-home-page m-app m-home">
    <HomeHeader attention={attention} onBell={() => {
      const target = document.getElementById('mobile-to-confirm');
      if (target === null) { setBellNote(true); return; }
      setBellNote(false);
      target.scrollIntoView({ block: 'start' });
      target.focus({ preventScroll: true });
    }} />
    {bellNote && <p className="m-home__bell-note" role="status">Nothing needs you right now.</p>}
    {content}
  </div>;
}
