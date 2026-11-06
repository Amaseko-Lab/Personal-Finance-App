import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { ErrorNote, Meter, MoneyText, Skeleton } from '../../components/ui';
import { MonthPicker } from '../../components/ui/MonthNav';
import { filterQueuedAlerts, groupAlerts, type CapturedPurchase } from '../../capture/alerts';
import { isNativeApp, nativeCaptureQueue, type CaptureQueue } from '../../capture/native';
import { basisPointsText } from '../../viz/format';
import { PageHeader } from '../shell/AppShell';
import { DateText } from '../format/DateText';
import { formatMonth } from '../format/dates';
import { budgetTone } from './DashboardSections';
import type { OverviewData } from './OverviewProvider';
import type { OverviewModel } from './query';
import { transactionsDrillLink } from './links';
import { dailyAllowance } from './daily-allowance';
import './MobileHome.css';
import { FirstRunWelcome, NoTransactionsState } from '../transactions/FirstRunWelcome';

interface CardLink { readonly to: string; readonly label: string }

/** `link` is a chevron in the header; with `stretch` it covers the whole card. `aside` is a one-line note beside the title. */
function Card({ title, link, stretch = false, aside, children }: { title: string; link?: CardLink; stretch?: boolean; aside?: string; children?: ReactNode }): ReactElement {
  const id = `mobile-${title.toLowerCase().replaceAll(' ', '-')}`;
  return <section className={stretch ? 'mobile-home__card mobile-home__card--link' : 'mobile-home__card'} aria-labelledby={id}>
    <div className="mobile-home__head">
      <h2 id={id}>{title}</h2>
      {aside !== undefined && <p>{aside}</p>}
      {link !== undefined && <Link className="mobile-home__more" to={link.to} aria-label={link.label}><ChevronRight size={22} aria-hidden={true} /></Link>}
    </div>
    {children}
  </section>;
}

function CapturedCard({ queue }: { queue: Pick<CaptureQueue, 'list'> }): ReactElement | null {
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
  const latest = purchases[0];
  if (!native || latest === undefined) return null;
  return <Card title="Captured spending">
    <p>{purchases.length} to confirm</p>
    <p>{latest.parsed?.merchant ?? 'Purchase details to check'}
      {/* Alert text, not ledger money: shown as read, so an unusual currency can never break the home. */}
      {' · '}{latest.parsed === undefined ? 'Amount to check' : latest.parsed.currency === undefined
        ? `${latest.parsed.total} (currency to check)`
        : <span className="num">{latest.parsed.currency} {latest.parsed.total}</span>}</p>
    {failed && <p role="status">Couldn't refresh.</p>}
    <Link to="/transactions" state={{ openCapturedSpending: true }}>Check and save</Link>
  </Card>;
}

function HomeContent({ model, selected, queue }: { model: OverviewModel; selected: OverviewData['selected']; queue: Pick<CaptureQueue, 'list'> }): ReactElement {
  const card = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || card.current === null) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry !== undefined) setScrolled(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
    });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, []);
  const remaining = model.budgetPulse.remaining;
  const tone = remaining.isNegative() ? 'negative' : 'neutral';
  const daily = dailyAllowance(selected, remaining, new Date());
  const watch = model.budgetRows.filter((row) => row.isOverspent || (row.usedBp !== null && row.usedBp >= 9000n)).slice(0, 3);
  return <div className="mobile-home">
    <div className="mobile-home__sticky" hidden={!scrolled} aria-hidden="true">
      <div data-testid="mobile-spend-sticky">Left to spend <MoneyText value={remaining} tone={tone} /></div>
    </div>
    <div ref={card}><Card title="Left to spend" stretch={true} link={{ to: `/budget?month=${selected}`, label: 'Full budget' }}>
      <div className="mobile-home__figure"><MoneyText value={remaining} tone={tone} testId="mobile-left-to-spend" /></div>
      {daily !== null && <p><MoneyText value={daily.amount} /> a day · {daily.days} {daily.days === 1 ? 'day' : 'days'} left</p>}
      <Meter label="Budget used this month" valueBp={model.budgetPulse.usedBp}
        tone={budgetTone({ isOverspent: remaining.isNegative(), usedBp: model.budgetPulse.usedBp })}
        valueText={model.budgetPulse.usedBp === null ? 'Nothing available to spend' : `${basisPointsText(model.budgetPulse.usedBp)} used`} />
    </Card></div>
    <CapturedCard queue={queue} />
    {watch.length > 0 && <Card title="Budgets to watch" link={{ to: `/budget?month=${selected}`, label: `All ${model.budgetRows.length}` }}>
      <ul>{watch.map((row) => <li key={row.categoryId}>
        <div className="mobile-home__facts"><span>{row.name}</span><span><MoneyText value={row.remaining.abs()} tone={row.isOverspent ? 'negative' : 'neutral'} /> {row.isOverspent ? 'over' : 'left'}</span></div>
        <Meter label={`${row.name} budget used`} valueBp={row.usedBp} tone={budgetTone(row)} valueText={row.usedBp === null ? 'Nothing available to spend' : `${basisPointsText(row.usedBp)} used`} />
      </li>)}</ul>
    </Card>}
    <Card title="Recent">
      {model.recentTransactions.items.length === 0 ? <p>No transactions yet.</p> : <ul>{model.recentTransactions.items.slice(0, 4).map(({ transaction: tx }) => <li key={tx.id}>
        <Link className="mobile-home__recent" to={transactionsDrillLink({ accountId: tx.accountId, status: tx.status, from: String(tx.date), to: String(tx.date) })}>
          <span><span className="mobile-home__payee">{tx.memo || 'No description'}</span><DateText value={String(tx.date)} />
            {(tx.kind === 'expense' || tx.kind === 'income') && tx.splits.length === 0 && tx.categoryId === undefined && <span className="mobile-home__hint">No category</span>}</span>
          <MoneyText value={tx.amount} tone={tx.amount.isNegative() ? 'spending' : 'positive'} />
        </Link>
      </li>)}</ul>}
    </Card>
    <Card title="Goals" link={{ to: `/goals?month=${selected}`, label: 'All goals' }} {...(model.goalRows.length === 0 ? { aside: 'No goals yet.' } : {})}>
      {model.goalRows.length > 0 && <ul>{model.goalRows.slice(0, 3).map((goal) => <li key={goal.id}>
        <div className="mobile-home__facts"><span>{goal.name}</span><MoneyText value={goal.saved} /></div>
        <Meter label={`${goal.name} funded`} valueBp={goal.completionBps} tone={goal.isComplete ? 'positive' : goal.isOverdue ? 'attention' : 'accent'} valueText={`${basisPointsText(BigInt(goal.completionBps))} funded`} />
      </li>)}</ul>}
    </Card>
    <Link className="mobile-home__card mobile-home__facts" to="/net-worth">Net worth <MoneyText value={model.monthEndNetWorth} tone="neutral" testId="net-worth" /></Link>
  </div>;
}

export function MobileHome({ data, queue = nativeCaptureQueue }: { data: OverviewData; queue?: Pick<CaptureQueue, 'list'> }): ReactElement {
  const display = formatMonth(data.selected);
  const model = data.model;
  let content: ReactNode;
  if (data.error !== null) content = <ErrorNote title="We couldn't load your overview" detail={`${data.error.message} Reload to try again.`} />;
  else if (data.loading || model === null) content = <div aria-busy="true" aria-live="polite"><span className="meridian-visually-hidden">Loading your overview…</span><Skeleton width="100%" height={220} /></div>;
  else if (model.accounts.length === 0 && !model.history.hasAnyTransaction) content = <FirstRunWelcome />;
  else if (!model.history.hasAnyTransaction) content = <NoTransactionsState />;
  else content = <HomeContent model={model} selected={data.selected} queue={queue} />;
  return <div className="mobile-home-page">
    <PageHeader title={display} {...(data.error === null ? { actions: <MonthPicker id="mobile-home-month" value={data.selected} display={display} onSelect={data.gotoMonth}><CalendarDays size={22} aria-hidden={true} /></MonthPicker> } : {})} />
    {content}
  </div>;
}
