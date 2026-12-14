/**
 * A minimal, custom SVG line chart over exact money data.
 *
 * Accessibility is the whole point of this component:
 *
 *   - The `<svg>` is `role="img"` with an accessible name and
 *     `aria-describedby` pointing at the exact data table rendered alongside
 *     it — the table is the authoritative, fully-accessible equivalent.
 *   - A **single** operatable listbox (`role="listbox"`, one tab stop)
 *     exposes every point to the keyboard: Left/Right/Home/End move the
 *     selection and call `onPointSelect`. The selection is announced via
 *     `aria-activedescendant` + per-point `role="option"`/`aria-selected`.
 *     **No mouse and no hover are ever required.**
 *   - Negatives are never hidden: an explicit zero baseline is always drawn,
 *     a point below zero renders below it, and negative points carry a `−`
 *     glyph in their accessible text plus a distinct (dashed) marker pattern.
 *   - Empty/sparse series render an honest empty message — never a fake flat
 *     line at zero.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react';
import type { MoneyTimeSeries } from '../../viz/models';
import { lineChartGeometry, netWorthTable, stepPointIndex } from '../../viz/selectors';
import { exactSignedCellText } from '../../viz/format';
import { ChartDataTable } from './ChartDataTable';
import './charts.css';

export interface FinancialLineChartProps {
  readonly series: MoneyTimeSeries;
  /** DOM id of the exact-equivalent table this SVG points to. */
  readonly tableId: string;
  /** Visible/accessible title of the chart. */
  readonly title: string;
  readonly onPointSelect?: (pointId: string) => void;
  /** Controlled selection (point id); when provided it wins over internal state. */
  readonly selectedPointId?: string;
  /** Drawing width in px (default 640). Pass the container's width so labels stay at their real size. */
  readonly width?: number;
  readonly height?: number;
  /**
   * Cap the exact table's height (px) inside a keyboard-scrollable region, for
   * dashboards where a long history would otherwise dominate the page. The
   * table stays rendered and visible; only its box is bounded.
   */
  readonly tableMaxHeight?: number;
  /** Hide the exact table visually (it stays in the accessibility tree). */
  readonly tableHidden?: boolean;
  /** Phone history fills to zero and lets a tap anywhere select the nearest month. */
  readonly area?: boolean;
}

const POINT_RADIUS = 3.5;

export function FinancialLineChart({
  series,
  tableId,
  title,
  onPointSelect,
  selectedPointId,
  width,
  height,
  tableMaxHeight,
  area = false,
  tableHidden = false,
}: FinancialLineChartProps): ReactElement {
  const geometry = useMemo(
    () => lineChartGeometry(series, { ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}) }),
    [series, width, height],
  );
  const table = useMemo(() => netWorthTable(series), [series]);
  // A bounded table opens on its newest rows (the end of the series).
  const tableScroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = tableScroll.current;
    if (box !== null) box.scrollTop = box.scrollHeight;
  }, [table, tableMaxHeight]);
  const [internalIndex, setInternalIndex] = useState(-1);

  const count = geometry.points.length;
  const indexOfPoint = (pointId: string): number => {
    for (let i = 0; i < geometry.points.length; i += 1) {
      if (geometry.points[i]!.id === pointId) {
        return i;
      }
    }
    return -1;
  };
  const activeIndex = selectedPointId !== undefined
    ? Math.max(0, indexOfPoint(selectedPointId))
    : internalIndex < count ? internalIndex : -1;
  const activeId = count === 0 || activeIndex < 0 ? undefined : `option-${geometry.points[activeIndex]!.id}`;

  const select = (pointId: string): void => {
    setInternalIndex(indexOfPoint(pointId));
    if (onPointSelect !== undefined) {
      onPointSelect(pointId);
    }
  };

  const active = geometry.points[activeIndex];
  const gradientId = `${tableId}-fill`;
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    const key = event.key;
    if (count === 0) {
      return;
    }
    let next: number | null = null;
    if (key === 'ArrowRight' || key === 'ArrowDown') {
      next = stepPointIndex(count, activeIndex, 1);
    } else if (key === 'ArrowLeft' || key === 'ArrowUp') {
      next = stepPointIndex(count, activeIndex, -1);
    } else if (key === 'Home') {
      next = 0;
    } else if (key === 'End') {
      next = count - 1;
    }
    if (next === null) {
      return;
    }
    event.preventDefault();
    select(geometry.points[next]!.id);
  };

  const summary =
    count === 0
      ? undefined
      : [
        `${geometry.points[0]!.label} ${exactSignedCellText(geometry.points[0]!.value)}`,
        `${geometry.points[count - 1]!.label} ${exactSignedCellText(geometry.points[count - 1]!.value)}`,
        `lowest ${exactSignedCellText(geometry.minValue)}`,
        `highest ${exactSignedCellText(geometry.maxValue)}`,
      ].join('; ');

  return (
    <figure className="meridian-chart" aria-label={title}>
      {/* The SVG and the keyboard listbox are siblings: a listbox may only
          own options, so the image cannot live inside it. The listbox is a
          transparent overlay of the plot; the plot draws its focus ring. */}
      <div className="meridian-chart__plot">
        <svg
          role="img"
          aria-label={title}
          aria-describedby={tableId}
          width={geometry.width}
          height={geometry.height}
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          className={area ? 'meridian-chart__svg meridian-chart__svg--area' : 'meridian-chart__svg'}
          onClick={area && count > 0 ? (event) => {
            const svg = event.currentTarget;
            const matrix = svg.getScreenCTM();
            if (!matrix) return;
            const { x } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
            const nearest = geometry.points.reduce((best, p) => Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best);
            select(nearest.id);
          } : undefined}
        >
          {count === 0 ? null : (
            <>
              {area && geometry.path && <>
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor="var(--m-chart-area-top)" />
                    <stop offset="1" stopColor="var(--m-chart-area-bottom)" />
                  </linearGradient>
                </defs>
                <path fill={`url(#${gradientId})`}
                  d={`${geometry.path} L${geometry.points[count - 1]!.x},${geometry.zeroY} L${geometry.points[0]!.x},${geometry.zeroY} Z`} />
              </>}
              {area && active && <line className="meridian-chart__guide"
                x1={active.x} x2={active.x} y1={active.y} y2={geometry.zeroY} />}
              {/* Explicit zero baseline, always present. */}
              <line
                className="meridian-chart__baseline"
                x1={geometry.points[0]!.x}
                y1={geometry.zeroY}
                x2={geometry.points[count - 1]!.x}
                y2={geometry.zeroY}
              />
              {geometry.path === '' ? null : (
                <path d={geometry.path} className="meridian-chart__series" />
              )}
              {geometry.points.map((point) => {
                const classes = ['meridian-chart__point'];
                if (point.tone === 'negative') classes.push('meridian-chart__point--negative');
                if (point.tone === 'positive') classes.push('meridian-chart__point--positive');
                if (activeId === `option-${point.id}`) classes.push('meridian-chart__point--selected');
                return (
                  <circle
                    key={point.id}
                    className={classes.join(' ')}
                    cx={point.x}
                    cy={point.y}
                    r={POINT_RADIUS}
                    onClick={area ? undefined : () => select(point.id)}
                  />
                );
              })}
            </>
          )}
        </svg>
        <div
          role="listbox"
          tabIndex={0}
          aria-label={`${title} data points — use arrow keys or Home/End to move the selection`}
          aria-activedescendant={activeId}
          className="meridian-chart__listbox"
          onKeyDown={onKeyDown}
        >
        {count > 0 && (
          <div className="meridian-chart__options">
            {geometry.points.map((point) => (
              <span
                id={`option-${point.id}`}
                key={point.id}
                role="option"
                aria-selected={activeId === `option-${point.id}`}
                className="meridian-chart__option"
              >
                {point.label}: {exactSignedCellText(point.value)}
              </span>
            ))}
          </div>
        )}
        </div>
      </div>

      {count === 0 ? (
        <p className="meridian-chart__empty">{table.emptyMessage}</p>
      ) : (
        <p className="meridian-chart__sr-only">{summary}</p>
      )}

      {tableHidden ? (
        <div className="meridian-chart__sr-only">
          <ChartDataTable table={table} id={tableId} captionHidden />
        </div>
      ) : tableMaxHeight === undefined ? (
        <ChartDataTable table={table} id={tableId} captionHidden />
      ) : (
        <div
          ref={tableScroll}
          className="meridian-chart__table-scroll"
          role="region"
          aria-label={`${title}, exact values`}
          tabIndex={0}
          style={{ maxHeight: tableMaxHeight }}
        >
          <ChartDataTable table={table} id={tableId} captionHidden />
        </div>
      )}
    </figure>
  );
}