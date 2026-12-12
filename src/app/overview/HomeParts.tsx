/**
 * Parts of the phone Home built on the Meridian design system (meridian-ds/DESIGN.md):
 * the greeting, the net worth hero and the quick actions. Every figure is the model's own exact `Money`;
 * the only arithmetic here is the month's change as a share, in exact basis points, which never reaches the ledger.
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { Link } from 'react-router';
import { ArrowLeftRight, Bell, ChevronRight, Eye, EyeOff, Plus, ScanLine, Upload, type LucideIcon } from 'lucide-react';
import { FitFigure, MoneyText } from '../../components/ui';
import { Money } from '../../domain/money';
import type { MoneyTimeSeries } from '../../viz/models';
import { basisPointsText } from '../../viz/format';

/** Sets the stagger index (`--i`) the `.m-enter` rise reads (DESIGN.md, Motion). */
export function enterIndex(index: number): CSSProperties {
  return { '--i': index } as CSSProperties;
}

/** "Good morning", "Good afternoon" or "Good evening", by the device's local hour. */
export function greetingFor(now: Date): string {
  const hour = now.getHours();
  if (hour < 5) return 'Good evening';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const COUNT_UP_KEY = 'meridian.home.net-worth.v1';
const COUNT_UP_MS = 500;

interface CountUpRecord { readonly day: string; readonly minor: string; readonly currency: string }

function localDay(now: Date): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

function readRecord(): CountUpRecord | null {
  try {
    const raw = window.localStorage.getItem(COUNT_UP_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<CountUpRecord>;
    return typeof parsed.day === 'string' && typeof parsed.minor === 'string' && typeof parsed.currency === 'string' && /^-?\d+$/.test(parsed.minor)
      ? { day: parsed.day, minor: parsed.minor, currency: parsed.currency } : null;
  } catch { return null; }
}

function writeRecord(day: string, value: Money): void {
  try {
    const record: CountUpRecord = { day, minor: value.toIntegerMinorUnitsString(), currency: value.currency };
    window.localStorage.setItem(COUNT_UP_KEY, JSON.stringify(record));
  } catch { /* Private mode or a full store: the count-up is a nicety, so nothing else depends on it. */ }
}

/**
 * The net worth counts up from the last value this device showed, on the first load of the day only
 * (DESIGN.md, Motion). It never runs under reduced motion, without a previous value or when the value
 * has not changed, and later changes of month show the exact figure at once. The last frame is always
 * the exact `Money`.
 */
export function useNetWorthCountUp(target: Money): Money {
  const [frame, setFrame] = useState<Money | null>(null);
  const first = useRef(target);
  useEffect(() => {
    const goal = first.current;
    const today = localDay(new Date());
    const record = readRecord();
    if (record?.day === today) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (record === null || reduced || record.currency !== goal.currency || typeof window.requestAnimationFrame !== 'function') {
      writeRecord(today, goal);
      return;
    }
    const from = BigInt(record.minor);
    const to = goal.minorUnits;
    if (from === to) { writeRecord(today, goal); return; }
    let handle = 0;
    const started = performance.now();
    const step = (now: number): void => {
      const t = Math.min(1, (now - started) / COUNT_UP_MS);
      if (t >= 1) { setFrame(null); writeRecord(today, goal); return; }
      const eased = 1 - (1 - t) ** 3; // the same fast-then-soft curve as --m-ease-out
      const thousandths = BigInt(Math.round(eased * 1000));
      setFrame(Money.fromMinorUnits(from + ((to - from) * thousandths) / 1000n, goal.currency));
      handle = window.requestAnimationFrame(step);
    };
    handle = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(handle);
  }, []);
  // Only the first value of the page load counts up; after that the figure is the model's own.
  return frame !== null && target.equals(first.current) ? frame : target;
}

/**
 * The header row of phone Home (the redesign board): the greeting over the title "Home" on the left, and a
 * round bell on the right. The bell takes the reader to what needs them on this screen and says how many
 * things there are. Settings lives in More.
 */
export function HomeHeader({ attention, onBell }: { readonly attention: number; readonly onBell: () => void }): ReactElement {
  const bellName = attention === 0 ? 'Nothing needs you' : `${attention} ${attention === 1 ? 'thing needs' : 'things need'} you`;
  return <header className="m-home__top">
    <div className="m-home__titles">
      <p className="m-home__greeting">{greetingFor(new Date())}</p>
      <h1 className="m-home__title">Home</h1>
    </div>
    <button type="button" className="m-home__icon-btn m-press" aria-label={bellName} onClick={onBell}>
      <Bell size={20} aria-hidden={true} />
      {attention > 0 && <span className="m-home__badge" aria-hidden="true">{attention}</span>}
    </button>
  </header>;
}

/** What stands in for an amount while balances are hidden. */
export const HIDDEN_AMOUNT = '••••••';

/** An amount on Home: the currency code drawn small before the figure, or dots while balances are hidden. */
export function HomeAmount({ value, hidden, testId, tone = 'neutral', sign = 'auto' }: {
  readonly value: Money; readonly hidden: boolean; readonly testId?: string;
  readonly tone?: 'neutral' | 'positive' | 'negative'; readonly sign?: 'auto' | 'signed' | 'plain';
}): ReactElement {
  if (hidden) return <span className="num m-home__hidden" data-testid={testId} aria-label="Hidden">{HIDDEN_AMOUNT}</span>;
  return <MoneyText value={value} tone={tone} sign={sign} quietCode={true} {...(testId !== undefined ? { testId } : {})} />;
}

/** "▲ SGD 1,240.12 (+1.00%) this month": the last history point's own change, with an arrow and a sign (never colour alone). */
function HeroChange({ series, hidden }: { readonly series: MoneyTimeSeries; readonly hidden: boolean }): ReactElement | null {
  const last = series.points.at(-1);
  if (last === undefined || series.points.length < 2) return null;
  const change = last.change;
  const before = last.value.minus(change);
  const negative = change.isNegative();
  const arrow = negative ? '▼' : change.isZero() ? '' : '▲';
  const share = before.isPositive() ? ` (${basisPointsText((change.minorUnits * 10_000n) / before.minorUnits, { showPlus: true })})` : '';
  const tone = negative ? 'negative' : change.isZero() ? 'neutral' : 'positive';
  return <p className="m-home__change" data-testid="net-worth-change">
    <span className={`m-home__change-value m-home__change-value--${tone}`}>
      {arrow !== '' && <span aria-hidden="true">{arrow} </span>}
      <HomeAmount value={change} hidden={hidden} sign="signed" tone={tone} />{hidden ? '' : share}
    </span>
    <span className="m-home__change-when">this month</span>
  </p>;
}

/**
 * The one hero card on the screen: net worth at the end of the month, an eye that hides every balance on
 * Home, the month's change, and a link to the net worth screen along the bottom.
 */
export function NetWorthHero({ value, series, index, hidden, onToggleHidden }: {
  readonly value: Money; readonly series: MoneyTimeSeries; readonly index: number; readonly hidden: boolean; readonly onToggleHidden: () => void;
}): ReactElement {
  const shown = useNetWorthCountUp(value);
  return <section className="m-card m-card--hero m-enter m-home__hero m-fit-box" style={enterIndex(index)} aria-labelledby="m-home-net-worth">
    <div className="m-home__hero-head">
      <h2 id="m-home-net-worth" className="m-home__label">Net worth</h2>
      <button type="button" className="m-home__eye m-press" aria-label="Hide balances" aria-pressed={hidden} onClick={onToggleHidden}>
        {hidden ? <EyeOff size={20} aria-hidden={true} /> : <Eye size={20} aria-hidden={true} />}
      </button>
    </div>
    <FitFigure value={shown} className="m-home__display"><HomeAmount value={shown} hidden={hidden} testId="net-worth" /></FitFigure>
    <HeroChange series={series} hidden={hidden} />
    <Link className="m-home__hero-link" to="/net-worth">
      <span>View net worth and portfolio</span>
      <ChevronRight size={18} aria-hidden={true} />
    </Link>
  </section>;
}

interface QuickAction { readonly label: string; readonly to: string; readonly state?: unknown; readonly Icon: LucideIcon }

/**
 * Four quick actions as round tiles with their names under them: add an expense, scan a receipt, move money
 * between accounts and import a statement. Transfer needs two open accounts, so with fewer it opens the
 * plain add screen.
 */
export function QuickActions({ index, canTransfer }: { readonly index: number; readonly canTransfer: boolean }): ReactElement {
  const actions: readonly QuickAction[] = [
    { label: 'Add expense', to: '/add', Icon: Plus },
    { label: 'Scan receipt', to: '/add', state: { scan: true }, Icon: ScanLine },
    { label: 'Transfer', to: '/add', ...(canTransfer ? { state: { mode: 'transfer' } } : {}), Icon: ArrowLeftRight },
    { label: 'Import', to: '/transactions', state: { importTransactions: true }, Icon: Upload },
  ];
  return <nav aria-label="Quick actions" className="m-enter" style={enterIndex(index)}>
    <ul className="m-home__actions">
      {actions.map(({ label, to, state, Icon }) => <li key={label}>
        <Link className="m-home__action m-press" to={to} {...(state !== undefined ? { state } : {})}>
          <span className="m-home__action-icon"><Icon size={22} aria-hidden={true} /></span>
          <span className="m-home__action-label">{label}</span>
        </Link>
      </li>)}
    </ul>
  </nav>;
}
