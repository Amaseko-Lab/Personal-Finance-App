/**
 * Grouped income/spending columns per month (roadmap Stage 14).
 *
 * One shared scale spanning zero (`groupedBarGeometry`), two series with a
 * legend, thin columns (≤ 24 px) with rounded data ends and a 2 px gap, a
 * recessive grid with display-only axis labels, and a per-month hit target
 * that is a real button: hover or keyboard focus shows a tooltip with the exact
 * income, spending and signed net; activating it selects the month. The exact
 * table (`monthlyFlowTable`) always renders beside the plot, so nothing is
 * reachable only by hovering. No money is computed here.
 */

import { useMemo, useState, type CSSProperties, type ReactElement } from 'react';
import type { Month } from '../../domain/budget/month';
import type { MonthlyFlowSeries } from '../../viz/models';
import { groupedBarGeometry, monthlyFlowTable } from '../../viz/selectors';
import { exactSignedCellText, shortAxisMoneyLabel } from '../../viz/format';
import { ChartDataTable } from './ChartDataTable';
import './charts.css';

export interface CashFlowChartProps {
  readonly series: MonthlyFlowSeries;
  readonly title: string;
  readonly tableId: string;
  /** The highlighted month, if any. */
  readonly selected?: Month;
  /** Called when a month is activated (click, Enter or Space). */
  readonly onSelect?: (month: Month) => void;
  /** Plot height in px. */
  readonly height?: number;
  /** Hide the exact table visually (it stays in the accessibility tree). */
  readonly tableHidden?: boolean;
  /**
   * Make each month's column a button (default). Turn it off where the columns
   * are narrower than a touch target (a phone); pair it with `monthList`.
   */
  readonly plotInteractive?: boolean;
  /**
   * Also list the months as full-size buttons under the plot. They select the
   * same month as the plot's columns and carry the same pressed state.
   */
  readonly monthList?: boolean;
}

const pct = (fraction: number): string => `${(fraction * 100).toFixed(3)}%`;
const SERIES = [
  { key: 'income', label: 'Income', className: 'meridian-flowchart__bar--income' },
  { key: 'spending', label: 'Spending', className: 'meridian-flowchart__bar--spending' },
] as const;

export function CashFlowChart({
  series,
  title,
  tableId,
  selected,
  onSelect,
  height = 180,
  tableHidden = false,
  plotInteractive = true,
  monthList = false,
}: CashFlowChartProps): ReactElement {
  const geometry = useMemo(
    () => groupedBarGeometry(series.periods.map((p) => ({ id: p.id, values: [p.income, p.spending] })), series.currency),
    [series],
  );
  const table = useMemo(() => monthlyFlowTable(series), [series]);
  const [active, setActive] = useState<string | null>(null);
  const hasData = series.periods.some((p) => p.income.isNonZero() || p.spending.isNonZero());

  return (
    <figure className="meridian-flowchart" aria-labelledby={`${tableId}-title`}>
      <figcaption className="meridian-flowchart__head">
        <span id={`${tableId}-title`} className="meridian-flowchart__title">{title}</span>
        <span className="meridian-flowchart__legend" aria-hidden="true">
          {SERIES.map((s) => (
            <span key={s.key} className="meridian-flowchart__key">
              <span className={`meridian-flowchart__swatch ${s.className}`} />
              {s.label}
            </span>
          ))}
        </span>
      </figcaption>
      {!hasData ? (
        <p className="meridian-chart__empty">No cleared income or spending in these months yet.</p>
      ) : (
        <div className="meridian-flowchart__frame">
          <div className="meridian-flowchart__axis" aria-hidden="true" style={{ height }}>
            <span style={{ bottom: '100%' }}>{shortAxisMoneyLabel(geometry.maxValue)}</span>
            {geometry.zero > 0.08 && geometry.zero < 0.92 && <span style={{ bottom: pct(geometry.zero) }}>$0</span>}
            {geometry.minValue.isNegative() && <span style={{ bottom: '0%' }}>{shortAxisMoneyLabel(geometry.minValue)}</span>}
          </div>
          <ol
            className="meridian-flowchart__plot"
            style={{ height }}
            {...(plotInteractive ? { 'aria-label': `${title} — select a month` } : { 'aria-hidden': true })}
          >
            <li className="meridian-flowchart__grid" aria-hidden="true">
              <span style={{ bottom: '100%' }} />
              <span className="meridian-flowchart__zero" style={{ bottom: pct(geometry.zero) }} />
            </li>
            {series.periods.map((period, index) => {
              const group = geometry.groups[index]!;
              const isSelected = selected !== undefined && period.month === selected;
              const label = `${period.label}: income ${exactSignedCellText(period.income)}, spending ${exactSignedCellText(period.spending)}, net ${exactSignedCellText(period.net, { showPlus: true })}`;
              const columns = (
                <>
                  <span className="meridian-flowchart__bars" aria-hidden="true">
                    {group.bars.map((bar) => {
                      const style: CSSProperties = { bottom: pct(bar.start), height: pct(bar.end - bar.start) };
                      const below = bar.value.isNegative();
                      return (
                        <span
                          key={bar.seriesIndex}
                          className={`meridian-flowchart__bar ${SERIES[bar.seriesIndex]!.className}${below ? ' meridian-flowchart__bar--below' : ''}`}
                          style={style}
                        />
                      );
                    })}
                  </span>
                  <span className="meridian-flowchart__label" aria-hidden="true">{period.label.slice(0, 3)}</span>
                </>
              );
              return (
                <li key={period.id} className="meridian-flowchart__group">
                  {plotInteractive ? (
                    <button
                      type="button"
                      className="meridian-flowchart__hit"
                      aria-label={label}
                      aria-pressed={onSelect !== undefined ? isSelected : undefined}
                      data-testid={`cashflow-${period.month}`}
                      onPointerEnter={() => setActive(period.id)}
                      onPointerLeave={() => setActive((current) => (current === period.id ? null : current))}
                      onFocus={() => setActive(period.id)}
                      onBlur={() => setActive((current) => (current === period.id ? null : current))}
                      onClick={() => onSelect?.(period.month)}
                    >
                      {columns}
                    </button>
                  ) : (
                    <span className={`meridian-flowchart__hit meridian-flowchart__hit--static${isSelected ? ' is-selected' : ''}`}>
                      {columns}
                    </span>
                  )}
                  {plotInteractive && active === period.id && (
                    <span role="tooltip" className={`meridian-flowchart__tooltip${index > series.periods.length / 2 ? ' meridian-flowchart__tooltip--left' : ''}`}>
                      <strong className="meridian-flowchart__tooltip-title">{period.label}</strong>
                      <span><span className="meridian-flowchart__line-key meridian-flowchart__bar--income" />Income <b>{exactSignedCellText(period.income)}</b></span>
                      <span><span className="meridian-flowchart__line-key meridian-flowchart__bar--spending" />Spending <b>{exactSignedCellText(period.spending)}</b></span>
                      <span>Net <b>{exactSignedCellText(period.net, { showPlus: true })}</b></span>
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {hasData && monthList && (
        <div className="meridian-flowchart__months" role="group" aria-label="Choose a month">
          {series.periods.map((period) => (
            <button
              key={period.id}
              type="button"
              className="meridian-flowchart__month"
              aria-label={period.label}
              aria-pressed={onSelect !== undefined ? selected !== undefined && period.month === selected : undefined}
              data-testid={`cashflow-month-${period.month}`}
              onClick={() => onSelect?.(period.month)}
            >
              <span aria-hidden="true">{period.label.slice(0, 3)}</span>
              <span className="meridian-flowchart__month-year" aria-hidden="true">{period.label.slice(-4)}</span>
            </button>
          ))}
        </div>
      )}
      <div
        className={tableHidden ? 'meridian-chart__sr-only' : 'meridian-flowchart__table'}
        {...(tableHidden ? {} : { role: 'region', 'aria-label': `${title}, exact values`, tabIndex: 0 })}
      >
        <ChartDataTable table={table} id={tableId} />
      </div>
    </figure>
  );
}
