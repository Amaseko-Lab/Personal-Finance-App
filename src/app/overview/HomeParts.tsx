/**
 * Parts of the phone Home built on the Meridian design system (meridian-ds/DESIGN.md):
 * the greeting and the net worth hero. Every figure is the model's own exact `Money`;
 * the only arithmetic here is the month's change as a share, in exact basis points, which never reaches the ledger.
 */

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { Link } from 'react-router';
import { ExternalLink, Eye, EyeOff } from 'lucide-react';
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

/** The Meridian mark, drawn in the brand pack's own colours (no tile). */
function HomeMark(): ReactElement {
  return <svg className="m-home__mark" width="34" height="22" viewBox="260 360 740 490" aria-hidden="true" focusable="false">
    <path d="M 315 822 L 395 822 Q 415 822 430 805 L 555 640 Q 590 605 625 632 L 668 662 L 602 582 Q 542 528 480 582 L 296 785 Q 285 822 315 822 Z" fill="var(--m-mark)" />
    <path d="M 578 822 L 660 822 Q 680 822 695 805 L 878 568 Q 912 532 938 558 C 930 520 905 490 865 490 C 840 490 818 500 800 518 L 562 790 Q 552 822 578 822 Z" fill="var(--m-mark)" />
    <circle cx="934" cy="429" r="44" fill="var(--m-mint)" />
  </svg>;
}

/**
 * The header row of phone Home, as on the approved board (Main): the Meridian mark and the greeting as the
 * page's title. Screen readers also hear "Home". There is no bell and no Settings button: what needs the
 * reader is the card at the top of Home, and Settings lives in More.
 */
export function HomeHeader(): ReactElement {
  return <div className="m-home__top">
    <HomeMark />
    <h1 className="m-home__title"><span className="meridian-visually-hidden">Home. </span>{greetingFor(new Date())}</h1>
  </div>;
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
 * The net worth line drawn small along the bottom of the hero. Display only: the points are scaled as
 * numbers to place them; every figure the reader sees is still the exact `Money`.
 */
export function sparklinePath(series: MoneyTimeSeries, width = 300, height = 64): string | null {
  const values = series.points.map((point) => Number(point.value.minorUnits));
  if (values.length < 2) return null;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const xy = values.map((value, index): [number, number] => [
    (index / (values.length - 1)) * width,
    6 + (1 - (value - low) / span) * (height - 12),
  ]);
  const round = (n: number): string => n.toFixed(1);
  let path = `M ${round(xy[0]![0])} ${round(xy[0]![1])}`;
  for (let i = 1; i < xy.length; i += 1) {
    const [x0, y0] = xy[i - 1]!;
    const [x1, y1] = xy[i]!;
    const mid = (x0 + x1) / 2;
    path += ` C ${round(mid)} ${round(y0)}, ${round(mid)} ${round(y1)}, ${round(x1)} ${round(y1)}`;
  }
  return path;
}

function HeroSparkline({ series }: { readonly series: MoneyTimeSeries }): ReactElement | null {
  const fill = useId();
  const line = sparklinePath(series);
  if (line === null) return null;
  return <Link className="m-home__spark" to="/net-worth" aria-label="Net worth trend, open graph">
    <svg viewBox="0 0 300 64" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="m-home__spark-top" />
          <stop offset="1" className="m-home__spark-bottom" />
        </linearGradient>
      </defs>
      <path d={`${line} L 300 64 L 0 64 Z`} fill={`url(#${fill})`} />
      <path d={line} className="m-home__spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  </Link>;
}

/**
 * The one hero card on the screen, as on the approved board: "Net worth" with a round link to the graph,
 * the figure with the eye beside it (it hides every balance on Home), the month's change, and the trend
 * line along the bottom, which also opens the graph.
 */
export function NetWorthHero({ value, series, index, hidden, onToggleHidden }: {
  readonly value: Money; readonly series: MoneyTimeSeries; readonly index: number; readonly hidden: boolean; readonly onToggleHidden: () => void;
}): ReactElement {
  const shown = useNetWorthCountUp(value);
  return <section className="m-card m-card--hero m-enter m-home__hero" style={enterIndex(index)} aria-labelledby="m-home-net-worth">
    <div className="m-home__hero-body m-fit-box">
      <div className="m-home__hero-head">
        <h2 id="m-home-net-worth" className="m-home__label">Net worth</h2>
        <Link className="m-home__graph m-press" to="/net-worth" aria-label="Open net worth graph"><ExternalLink size={20} strokeWidth={2.2} aria-hidden={true} /></Link>
      </div>
      <div className="m-home__figure-row">
        <FitFigure value={shown} className="m-home__display"><HomeAmount value={shown} hidden={hidden} testId="net-worth" /></FitFigure>
        <button type="button" className="m-home__eye m-press" aria-label="Hide balances" aria-pressed={hidden} onClick={onToggleHidden}>
          {hidden ? <EyeOff size={20} aria-hidden={true} /> : <Eye size={20} aria-hidden={true} />}
        </button>
      </div>
      <HeroChange series={series} hidden={hidden} />
    </div>
    <HeroSparkline series={series} />
  </section>;
}
