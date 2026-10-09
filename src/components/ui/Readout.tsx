/**
 * Readouts — the instrument's figure row (Direction A).
 *
 * A row of labelled figures laid on one hairline, each marked by a short
 * graduation tick, the way the telemetry rail reads: faint uppercase label,
 * tabular value, an optional quiet note and an optional drill link. It
 * replaces boxed stat tiles and KPI cards: no fills, no borders around each
 * figure, no shadows. The row wraps by itself (each figure keeps a minimum
 * width), so the same DOM works from 360px up.
 *
 * Semantics: a description list. Each figure is a `dt` (label) followed by
 * its `dd` value, note and action, grouped in a `div` as HTML allows.
 */

import type { CSSProperties, ReactElement, ReactNode } from 'react';
import './Readout.css';

export interface ReadoutRowProps {
  readonly children: ReactNode;
  /** Minimum width of one figure before the row wraps (CSS length). */
  readonly minWidth?: string;
  /** Larger values, for the page's lead figures. */
  readonly emphasis?: boolean;
  readonly testId?: string;
}

export function ReadoutRow({ children, minWidth, emphasis = false, testId }: ReadoutRowProps): ReactElement {
  const style = minWidth !== undefined ? ({ '--readout-min': minWidth } as CSSProperties) : undefined;
  return (
    <dl
      className={`meridian-readouts${emphasis ? ' meridian-readouts--emphasis' : ''}`}
      style={style}
      data-testid={testId}
    >
      {children}
    </dl>
  );
}

export interface ReadoutProps {
  readonly label: ReactNode;
  /** The figure: usually a `MoneyText`, sometimes a date or percentage. */
  readonly value: ReactNode;
  /** A short explanation of where the figure comes from. */
  readonly note?: ReactNode;
  /** A drill link to the rows behind the figure. */
  readonly action?: ReactNode;
  readonly testId?: string;
}

export function Readout({ label, value, note, action, testId }: ReadoutProps): ReactElement {
  return (
    <div className="meridian-readout" data-testid={testId}>
      <dt className="meridian-readout__label">{label}</dt>
      <dd className="meridian-readout__value">{value}</dd>
      {note !== undefined && <dd className="meridian-readout__note">{note}</dd>}
      {action !== undefined && <dd className="meridian-readout__action">{action}</dd>}
    </div>
  );
}
