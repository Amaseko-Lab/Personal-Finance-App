/**
 * A single exact-value bar (Stage 14 reports).
 *
 * Purely presentational and always `aria-hidden`: the exact value is rendered
 * as text next to it (the authoritative, accessible representation), so the
 * bar is never the sole carrier of meaning. Geometry comes only from
 * `barGeometry`; this component performs no money arithmetic. A net refund
 * sits on the opposite side of an explicit zero baseline and uses a hatched
 * fill — sign is conveyed by position, pattern and the adjacent text, never
 * by colour alone.
 */
import type { CSSProperties, ReactElement } from 'react';
import type { SpendingDirection } from '../../viz/models';
import type { BarGeometryItem } from '../../viz/selectors';
import './charts.css';

export interface MoneyBarProps {
  readonly bar: BarGeometryItem;
  /** Plot fraction of the zero baseline, from the same `barGeometry` call. */
  readonly zero: number;
  readonly direction: SpendingDirection;
  readonly orientation?: 'horizontal' | 'vertical';
}

const percent = (fraction: number): string => `${(fraction * 100).toFixed(3)}%`;

export function MoneyBar({ bar, zero, direction, orientation = 'horizontal' }: MoneyBarProps): ReactElement {
  const fill: CSSProperties = orientation === 'horizontal'
    ? { left: percent(bar.start), width: percent(bar.end - bar.start) }
    : { bottom: percent(bar.start), height: percent(bar.end - bar.start) };
  const baseline: CSSProperties = orientation === 'horizontal' ? { left: percent(zero) } : { bottom: percent(zero) };
  return (
    <span
      className={`meridian-bar meridian-bar--${orientation}`}
      data-direction={direction}
      aria-hidden="true"
    >
      <span className="meridian-bar__fill" style={fill} />
      <span className="meridian-bar__zero" style={baseline} />
    </span>
  );
}
