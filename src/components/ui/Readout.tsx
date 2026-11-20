/**
 * Readouts — the instrument's figure row (Direction A).
 *
 * A row of labelled figures laid on one hairline, each marked by a short
 * graduation tick: faint label,
 * tabular value, an optional quiet note and an optional drill link. It
 * replaces boxed stat tiles and KPI cards: no fills, no borders around each
 * figure, no shadows. The row wraps by itself (each figure keeps a minimum
 * width), so the same DOM works from 360px up.
 *
 * Semantics: a description list. Each figure is a `dt` (label) followed by
 * its `dd` value, note and action, grouped in a `div` as HTML allows.
 */

import { useId, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { IconButton } from './IconButton';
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
  /**
   * Help for the figure, behind an Info button on the label line (a 48px
   * target). `name` completes the button's name ("About <name>"); `note`
   * opens under the figure.
   */
  readonly help?: { readonly name: string; readonly note: ReactNode };
}

export function Readout({ label, value, note, action, testId, help }: ReadoutProps): ReactElement {
  const noteId = useId();
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div className="meridian-readout" data-testid={testId}>
      <dt className={help === undefined ? 'meridian-readout__label' : 'meridian-readout__label meridian-readout__label--help'}>
        {label}
        {help !== undefined && (
          <IconButton icon={Info} label={`About ${help.name}`} aria-expanded={helpOpen}
            {...(helpOpen ? { 'aria-controls': noteId } : {})} onClick={() => setHelpOpen((open) => !open)} />
        )}
      </dt>
      <dd className="meridian-readout__value">{value}</dd>
      {help !== undefined && helpOpen && <dd id={noteId} role="note" className="meridian-readout__note">{help.note}</dd>}
      {note !== undefined && <dd className="meridian-readout__note">{note}</dd>}
      {action !== undefined && <dd className="meridian-readout__action">{action}</dd>}
    </div>
  );
}
