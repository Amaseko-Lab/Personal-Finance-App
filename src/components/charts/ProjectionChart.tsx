/**
 * Projected net worth over the plan horizon (roadmap Stage 15).
 *
 * Three views of one projection on one shared zero-spanning scale: the base
 * run (solid 2 px line), the same run in today's money (dashed), and the range
 * between the low- and high-return runs (a 10 % wash). A legend names all
 * three. The plot is keyboard-operable (Left/Right/Home/End move the readout
 * year) and pointer-operable (a crosshair snaps to the nearest year); the
 * readout lists every series at that year. The exact table always renders, so
 * nothing depends on hovering. Coordinates come from `multiLineGeometry`; no
 * money is computed here.
 */

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import type { Money } from '../../domain/money/money';
import { multiLineGeometry } from '../../viz/selectors';
import { exactSignedCellText, shortAxisMoneyLabel } from '../../viz/format';
import './charts.css';

export interface ProjectionPoint {
  readonly id: string;
  /** e.g. `Now`, `Year 5 · Sep 2031`. */
  readonly label: string;
  readonly base: Money;
  readonly real: Money;
  readonly low: Money;
  readonly high: Money;
  /** CPF Ordinary Account balance, already included in `base`; shown as an extra table/readout figure. */
  readonly cpf?: Money;
}

export interface ProjectionChartProps {
  readonly points: readonly ProjectionPoint[];
  readonly currency: string;
  readonly title: string;
  readonly tableId: string;
  readonly showReal?: boolean;
  readonly showBand?: boolean;
  /** Hide the exact table visually (it stays in the accessibility tree). */
  readonly tableHidden?: boolean;
}

const WIDTH = 720;
const HEIGHT = 280;

export function ProjectionChart({ points, currency, title, tableId, showReal = true, showBand = true, tableHidden = false }: ProjectionChartProps): ReactElement {
  const geometry = useMemo(
    () => multiLineGeometry(
      [points.map((p) => p.base), points.map((p) => p.real), points.map((p) => p.low), points.map((p) => p.high)],
      currency,
      { width: WIDTH, height: HEIGHT, padding: 28, band: [2, 3] },
    ),
    [points, currency],
  );
  const [active, setActive] = useState<number | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const index = Math.min(Math.max(active ?? points.length - 1, 0), points.length - 1);
  const point = points[index];
  const hasCpf = points.some((p) => p.cpf !== undefined);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? points.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    setActive(Math.min(Math.max(next, 0), points.length - 1));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (rect === undefined || rect.width === 0 || points.length === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    let best = 0;
    for (let i = 1; i < geometry.xs.length; i += 1) {
      if (Math.abs(geometry.xs[i]! - x) < Math.abs(geometry.xs[best]! - x)) best = i;
    }
    setActive(best);
  };

  if (points.length === 0 || point === undefined) {
    return <p className="meridian-chart__empty">Nothing to project yet.</p>;
  }
  const cx = geometry.xs[index]!;
  const leftSide = index > points.length / 2;

  return (
    <figure className="meridian-projection" aria-labelledby={`${tableId}-title`}>
      <figcaption className="meridian-flowchart__head">
        <span id={`${tableId}-title`} className="meridian-flowchart__title">{title}</span>
      </figcaption>
      <div
        ref={plotRef}
        className="meridian-projection__plot"
        tabIndex={0}
        role="group"
        aria-label={`${title}. Use the arrow keys to move between years.`}
        aria-describedby={tableId}
        onKeyDown={onKeyDown}
        onFocus={() => setActive(index)}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerMove}
      >
        <svg className="meridian-projection__svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <line className="meridian-projection__grid" x1={28} x2={WIDTH - 28} y1={28} y2={28} />
          <line className="meridian-projection__zero" x1={28} x2={WIDTH - 28} y1={geometry.zeroY} y2={geometry.zeroY} />
          {showBand && geometry.band !== '' && <path className="meridian-projection__band" d={geometry.band} />}
          {showReal && <path className="meridian-projection__real" d={geometry.paths[1]} vectorEffect="non-scaling-stroke" />}
          <path className="meridian-projection__base" d={geometry.paths[0]} vectorEffect="non-scaling-stroke" />
          {active !== null && <line className="meridian-projection__crosshair" x1={cx} x2={cx} y1={20} y2={HEIGHT - 20} vectorEffect="non-scaling-stroke" />}
        </svg>
        {active !== null && <span className="meridian-projection__dot" style={{ left: `${(cx / WIDTH) * 100}%`, top: `${(geometry.ys[0]![index]! / HEIGHT) * 100}%` }} aria-hidden="true" />}
        <span className="meridian-projection__axis meridian-projection__axis--max" aria-hidden="true">{shortAxisMoneyLabel(geometry.maxValue)}</span>
        {geometry.minValue.isNegative() && <span className="meridian-projection__axis meridian-projection__axis--min" aria-hidden="true">{shortAxisMoneyLabel(geometry.minValue)}</span>}
        {active !== null && <div className={`meridian-projection__readout${leftSide ? ' meridian-projection__readout--left' : ''}`} style={leftSide ? { right: `${100 - (cx / WIDTH) * 100}%` } : { left: `${(cx / WIDTH) * 100}%` }} aria-live="polite" data-testid="projection-readout">
          <strong>{point.label}</strong>
          <span><span className="meridian-flowchart__line-key meridian-projection__key--base-line" />Projected <b>{exactSignedCellText(point.base)}</b></span>
          {showReal && <span><span className="meridian-flowchart__line-key meridian-projection__key--real-line" />Today&apos;s money <b>{exactSignedCellText(point.real)}</b></span>}
          {hasCpf && point.cpf !== undefined && <span>CPF OA (included) <b>{exactSignedCellText(point.cpf)}</b></span>}
          {showBand && <span>Range <b>{exactSignedCellText(point.low)}</b> to <b>{exactSignedCellText(point.high)}</b></span>}
        </div>}
      </div>
      <span className="meridian-flowchart__legend meridian-projection__legend" aria-hidden="true">
        <span className="meridian-flowchart__key"><span className="meridian-projection__key meridian-projection__key--base" />Projected</span>
        {showReal && <span className="meridian-flowchart__key"><span className="meridian-projection__key meridian-projection__key--real" />Today&apos;s money</span>}
        {showBand && <span className="meridian-flowchart__key"><span className="meridian-projection__key meridian-projection__key--band" />Low–high return range</span>}
      </span>
      <div
        className={tableHidden ? 'meridian-chart__sr-only' : 'meridian-flowchart__table'}
        {...(tableHidden ? {} : { role: 'region', 'aria-label': `${title}, by year (exact values)`, tabIndex: 0 })}
      >
        <table id={tableId} className="meridian-chart__table">
          <caption>{title}, by year (exact values)</caption>
          <thead>
            <tr>
              <th scope="col">Year</th>
              <th scope="col" className="meridian-chart__cell--numeric">Projected</th>
              <th scope="col" className="meridian-chart__cell--numeric">Today&apos;s money</th>
              <th scope="col" className="meridian-chart__cell--numeric">Low return</th>
              <th scope="col" className="meridian-chart__cell--numeric">High return</th>
              {hasCpf && <th scope="col" className="meridian-chart__cell--numeric">CPF OA (included)</th>}
            </tr>
          </thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={p.id} aria-current={i === index ? 'true' : undefined}>
                <th scope="row">{p.label}</th>
                <td className="meridian-chart__cell--numeric">{exactSignedCellText(p.base)}</td>
                <td className="meridian-chart__cell--numeric">{exactSignedCellText(p.real)}</td>
                <td className="meridian-chart__cell--numeric">{exactSignedCellText(p.low)}</td>
                <td className="meridian-chart__cell--numeric">{exactSignedCellText(p.high)}</td>
                {hasCpf && <td className="meridian-chart__cell--numeric">{p.cpf === undefined ? '—' : exactSignedCellText(p.cpf)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
