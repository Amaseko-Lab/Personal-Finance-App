/**
 * MonthNav — the one month control for every month-addressable page
 * (Overview, Net worth, Budget, Goals, Reports).
 *
 * A stepper (previous · the selected month · next) plus a native month input
 * for jumping straight to a month, and an optional "This month" reset. The
 * month name sits between the arrows, so the selected month is always in
 * view next to the control that changes it.
 */

import type { ChangeEvent, ReactElement } from 'react';
import { month, type Month } from '../../domain/budget/month';
import { Button } from './Button';
import './MonthNav.css';

export interface MonthNavProps {
  /** Id of the jump-to-month input (unique per page). */
  readonly id: string;
  /** Accessible name of the group, e.g. "Overview month controls". */
  readonly label: string;
  /** The selected month as `YYYY-MM`. */
  readonly value: string;
  /** The selected month as people read it, e.g. "August 2026". */
  readonly display: string;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  /** Jump to a month picked in the native month input. */
  readonly onSelect?: (value: Month) => void;
  /** Return to the current month. */
  readonly onCurrent?: () => void;
}

export function MonthNav({ id, label, value, display, onPrevious, onNext, onSelect, onCurrent }: MonthNavProps): ReactElement {
  const select = (event: ChangeEvent<HTMLInputElement>): void => {
    if (onSelect === undefined || event.target.value === '') return;
    try {
      onSelect(month(event.target.value));
    } catch {
      // The native month input already constrains the value; stay on the current month.
    }
  };
  return (
    <div className="meridian-month-nav" role="group" aria-label={label}>
      <div className="meridian-month-nav__stepper">
        <Button size="sm" aria-label="Previous month" onClick={onPrevious}>
          ‹
        </Button>
        <strong className="meridian-month-nav__current" aria-live="polite" aria-atomic="true">{display}</strong>
        <Button size="sm" aria-label="Next month" onClick={onNext}>
          ›
        </Button>
      </div>
      {onSelect !== undefined && (
        <div className="meridian-month-nav__jump">
          <label htmlFor={id}>Jump to month</label>
          <input id={id} className="meridian-input" type="month" value={value} onChange={select} />
        </div>
      )}
      {onCurrent !== undefined && (
        <Button variant="ghost" size="sm" onClick={onCurrent}>
          This month
        </Button>
      )}
    </div>
  );
}
