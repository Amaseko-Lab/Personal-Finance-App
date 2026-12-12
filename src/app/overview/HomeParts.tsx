/**
 * Parts of the phone Home built on the Meridian design system (meridian-ds/DESIGN.md):
 * the brand mark, the greeting, the net worth hero with its line, the quick-action
 * tiles and the spending donut. Every figure is the model's own exact `Money`; the only
 * arithmetic here is plotting positions and shares, which never reach the ledger.
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { Link } from 'react-router';
import { Bell, ChartColumn, ChevronRight, Plus, Settings, Target, Wallet, type LucideIcon } from 'lucide-react';
import { FitFigure, MoneyText } from '../../components/ui';
import { Money } from '../../domain/money';
import type { MoneyTimeSeries } from '../../viz/models';

/** Sets the stagger index (`--i`) the `.m-enter` rise reads (DESIGN.md, Motion). */
export function enterIndex(index: number): CSSProperties {
  return { '--i': index } as CSSProperties;
}

/** The Meridian mark from `meridian-ds/logo/meridian-mark.svg`, in the token colours. */
export function MeridianMark(): ReactElement {
  return <svg className="m-home__mark" viewBox="260 360 740 490" aria-hidden="true" focusable="false">
    <path d="M 315 822 L 395 822 Q 415 822 430 805 L 555 640 Q 590 605 625 632 L 668 662 L 602 582 Q 542 528 480 582 L 296 785 Q 285 822 315 822 Z" fill="var(--m-mark)" />
    <path d="M 578 822 L 660 822 Q 680 822 695 805 L 878 568 Q 912 532 938 558 C 930 520 905 490 865 490 C 840 490 818 500 800 518 L 562 790 Q 552 822 578 822 Z" fill="var(--m-mark)" />
    <circle cx="934" cy="429" r="44" fill="var(--m-mint)" />
  </svg>;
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

/** The line behind the hero figure: the last twelve month-ends, drawn left to right. Decorative: the figure says it all. */
function NetWorthLine({ series }: { readonly series: MoneyTimeSeries }): ReactElement | null {
  const points = series.points.slice(-12);
  if (points.length < 2) return null;
  const values = points.map((point) => point.value.minorUnits);
  let low = values[0]!;
  let high = values[0]!;
  for (const value of values) { if (value < low) low = value; if (value > high) high = value; }
  const span = high - low;
  const width = 280;
  const height = 64;
  const pad = 4;
  const at = (value: bigint): number => span === 0n ? height / 2 : height - pad - (Number(((value - low) * 10000n) / span) / 10000) * (height - pad * 2);
  const xy = values.map((value, index) => [(index / (values.length - 1)) * width, at(value)] as const);
  const line = xy.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  return <svg className="m-home__line" viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="m-home-area" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--m-chart-area-top)" />
        <stop offset="100%" stopColor="var(--m-chart-area-bottom)" />
      </linearGradient>
    </defs>
    <path className="m-chart-area" d={area} fill="url(#m-home-area)" />
    <path className="m-chart-line" d={line} pathLength={1000} fill="none" stroke="var(--m-chart-line)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

/**
 * The header row of phone Home (DESIGN.md, Home order): the logo on the left, then the bell and the
 * profile on the right. The bell takes the reader to what needs them on this screen, and says how many
 * things there are; the profile opens Settings.
 */
export function HomeHeader({ attention, onBell }: { readonly attention: number; readonly onBell: () => void }): ReactElement {
  const bellName = attention === 0 ? 'Nothing needs you' : `${attention} ${attention === 1 ? 'thing needs' : 'things need'} you`;
  return <div className="m-home__brand">
    <MeridianMark /><span className="m-home__name">Meridian</span>
    <span className="m-home__header-actions">
      <button type="button" className="m-home__icon-btn m-press" aria-label={bellName} onClick={onBell}>
        <Bell size={22} aria-hidden={true} />
        {attention > 0 && <span className="m-home__badge" aria-hidden="true">{attention}</span>}
      </button>
      <Link className="m-home__icon-btn m-press" to="/settings" aria-label="Settings"><Settings size={22} aria-hidden={true} /></Link>
    </span>
  </div>;
}

/** "▲ +$1,200.00 this month": the last history point's own change, with an arrow and a sign (DESIGN.md: never colour alone). */
function HeroChange({ series }: { readonly series: MoneyTimeSeries }): ReactElement | null {
  const last = series.points.at(-1);
  if (last === undefined || series.points.length < 2) return null;
  const change = last.change;
  const arrow = change.isNegative() ? '▼' : change.isZero() ? '' : '▲';
  return <span className="m-home__change" data-testid="net-worth-change">
    {arrow !== '' && <span aria-hidden="true">{arrow} </span>}
    <MoneyText value={change} sign="signed" tone={change.isNegative() ? 'negative' : change.isZero() ? 'neutral' : 'positive'} /> this month
  </span>;
}

/** The one hero card on the screen: net worth at the end of the month, the whole card a link. */
export function NetWorthHero({ value, series, index }: { readonly value: Money; readonly series: MoneyTimeSeries; readonly index: number }): ReactElement {
  const shown = useNetWorthCountUp(value);
  return <Link className="m-card m-card--hero m-press m-enter m-home__hero" to="/net-worth" style={enterIndex(index)}>
    <span className="m-home__hero-text m-fit-box">
      <span className="m-home__label">Net worth</span>
      <FitFigure value={shown} className="m-home__display"><MoneyText value={shown} tone="neutral" testId="net-worth" /></FitFigure>
      <HeroChange series={series} />
      <span className="m-home__hero-link">View net worth and portfolio</span>
    </span>
    <ChevronRight className="m-home__chevron" size={22} aria-hidden={true} />
    <NetWorthLine series={series} />
  </Link>;
}

interface Tile { readonly label: string; readonly to: string; readonly Icon: LucideIcon }

/** Four quick actions: tiles at least 44px tall, each a real link. */
export function QuickActions({ month, index }: { readonly month: string; readonly index: number }): ReactElement {
  const tiles: readonly Tile[] = [
    { label: 'Add', to: '/add', Icon: Plus },
    { label: 'Budget', to: `/budget?month=${month}`, Icon: Wallet },
    { label: 'Goals', to: `/goals?month=${month}`, Icon: Target },
    { label: 'Reports', to: `/reports?month=${month}`, Icon: ChartColumn },
  ];
  return <nav aria-label="Quick actions" className="m-enter" style={enterIndex(index)}>
    <ul className="m-home__tiles">
      {tiles.map(({ label, to, Icon }) => <li key={label}>
        <Link className="m-tile m-press m-home__tile" to={to}>
          <span className="m-home__tile-icon"><Icon size={22} aria-hidden={true} /></span>
          <span>{label}</span>
        </Link>
      </li>)}
    </ul>
  </nav>;
}

export interface DonutSlice { readonly id: string; readonly share: number }

/** A ring of up to four slices. Decorative: the legend beside it names and totals every slice. */
export function SpendingDonut({ slices }: { readonly slices: readonly DonutSlice[] }): ReactElement {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 0.012 : 0;
  let offset = 0;
  return <svg className="m-home__donut" viewBox="0 0 112 112" aria-hidden="true" focusable="false">
    <circle cx="56" cy="56" r={radius} fill="none" stroke="var(--m-divider)" strokeWidth={14} />
    {slices.map((slice, index) => {
      const length = Math.max(0, slice.share - gap) * circumference;
      const start = offset * circumference;
      offset += slice.share;
      return <circle key={slice.id} className="m-home__slice" cx="56" cy="56" r={radius} fill="none"
        stroke={`var(--m-series-${index + 1})`} strokeWidth={14} strokeLinecap="butt"
        strokeDasharray={`${length.toFixed(2)} ${(circumference - length).toFixed(2)}`} strokeDashoffset={(-start).toFixed(2)}
        transform="rotate(-90 56 56)" />;
    })}
  </svg>;
}
