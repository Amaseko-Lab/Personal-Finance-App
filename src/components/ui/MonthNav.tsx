/**
 * MonthNav — the one month control for every month-addressable page
 * (Overview, Net worth, Budget, Goals, Reports).
 *
 * Previous and next arrows around the selected month. With `onSelect`, the
 * month is a button that opens a popover: a year stepper, a 3 by 4 month grid
 * (the selected month filled, the current month outlined), "This month" and
 * "Close". Picking a month closes it; Escape closes it too, and focus returns
 * to the month button. The month name is the only live region, so stepping
 * announces the new month and nothing else.
 */

import { useRef, useState, type ReactElement } from 'react';
import { month, type Month } from '../../domain/budget/month';
import { Button } from './Button';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from './Popover';
import './MonthNav.css';

export interface MonthNavProps {
  /** Id of the month button that opens the picker (unique per page). */
  readonly id: string;
  /** Accessible name of the group, e.g. "Overview month controls". */
  readonly label: string;
  /** The selected month as `YYYY-MM`. */
  readonly value: string;
  /** The selected month as people read it, e.g. "August 2026". */
  readonly display: string;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  /** Jump to a month picked in the month picker. */
  readonly onSelect?: (value: Month) => void;
  /** Return to the current month. */
  readonly onCurrent?: () => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

function monthOf(year: number, index: number): Month {
  return month(`${String(year).padStart(4, '0')}-${String(index + 1).padStart(2, '0')}`);
}

function thisMonth(): Month {
  const now = new Date();
  return monthOf(now.getFullYear(), now.getMonth());
}

export function MonthNav({ id, label, value, display, onPrevious, onNext, onSelect, onCurrent }: MonthNavProps): ReactElement {
  const current = (
    <strong className="meridian-month-nav__current" aria-live="polite" aria-atomic="true">
      {display}
    </strong>
  );
  return (
    <div className="meridian-month-nav" role="group" aria-label={label}>
      <div className="meridian-month-nav__stepper">
        <Button size="sm" aria-label="Previous month" onClick={onPrevious}>
          ‹
        </Button>
        {onSelect === undefined ? current : (
          <MonthPicker id={id} value={value} display={display} onSelect={onSelect} onCurrent={onCurrent}>
            {current}
          </MonthPicker>
        )}
        <Button size="sm" aria-label="Next month" onClick={onNext}>
          ›
        </Button>
      </div>
      {onCurrent !== undefined && (
        <Button variant="ghost" size="sm" onClick={onCurrent}>
          This month
        </Button>
      )}
    </div>
  );
}

interface MonthPickerProps {
  readonly id: string;
  readonly value: string;
  readonly display: string;
  readonly onSelect: (value: Month) => void;
  readonly onCurrent?: (() => void) | undefined;
  /** The live month name shown on the button. */
  readonly children: ReactElement;
}

function MonthPicker({ id, value, display, onSelect, onCurrent, children }: MonthPickerProps): ReactElement {
  const selectedYear = Number(value.slice(0, 4));
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(selectedYear);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const today = thisMonth();

  const changeOpen = (next: boolean): void => {
    if (next) setYear(selectedYear);
    setOpen(next);
  };
  const pick = (picked: Month): void => {
    setOpen(false);
    onSelect(picked);
  };

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        {/* The name starts with the visible month text, so speech input can still target it. */}
        <Button id={id} size="sm" variant="ghost" className="meridian-month-nav__trigger" aria-label={`Choose month, ${display}`}>
          {children}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        label="Choose a month"
        className="meridian-month-picker"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          selectedRef.current?.focus();
        }}
      >
        <div className="meridian-month-picker__year">
          <Button size="sm" aria-label="Previous year" onClick={() => setYear(year - 1)}>
            ‹
          </Button>
          <span aria-live="polite">{year}</span>
          <Button size="sm" aria-label="Next year" onClick={() => setYear(year + 1)}>
            ›
          </Button>
        </div>
        <div className="meridian-month-picker__grid" role="group" aria-label={`Months in ${year}`}>
          {MONTH_NAMES.map((name, index) => {
            const option = monthOf(year, index);
            const selected = option === value;
            const classes = ['meridian-month-picker__month'];
            if (selected) classes.push('meridian-month-picker__month--selected');
            if (option === today) classes.push('meridian-month-picker__month--today');
            return (
              <button
                key={name}
                ref={selected ? selectedRef : undefined}
                type="button"
                className={classes.join(' ')}
                aria-label={`${name} ${year}`}
                aria-pressed={selected}
                aria-current={option === today ? 'date' : undefined}
                onClick={() => pick(option)}
              >
                {name.slice(0, 3)}
              </button>
            );
          })}
        </div>
        <div className="meridian-month-picker__actions">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (onCurrent === undefined) pick(today);
              else {
                setOpen(false);
                onCurrent();
              }
            }}
          >
            This month
          </Button>
          <PopoverClose asChild>
            <Button size="sm">Close</Button>
          </PopoverClose>
        </div>
      </PopoverContent>
    </Popover>
  );
}
