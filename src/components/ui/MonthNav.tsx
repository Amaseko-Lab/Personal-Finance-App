/**
 * MonthNav — the one month control for every month-addressable page
 * (Overview, Net worth, Budget, Goals, Reports).
 *
 * Previous and next arrows around the selected month. With `onSelect`, the
 * month is a button that opens a popover (a Drawer under 768px): a year stepper, a 3 by 4 month grid
 * (the selected month filled, the current month outlined), "This month" and
 * Close (×). On a phone the picker's "This month" replaces the separate one. Picking a month closes it; Escape closes it too, and focus returns
 * to the month button. The month name is the only live region, so stepping
 * announces the new month and nothing else.
 */

import { useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { month, type Month } from '../../domain/budget/month';
import { Button } from './Button';
import { Popover, PopoverContent, PopoverTrigger } from './Popover';
import { Drawer } from './Drawer';
import { Tooltip } from './Tooltip';
import './MonthNav.css';
import './MonthPickerSheet.css';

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
  const phone = useSyncExternalStore(subscribePhone, () => phoneMedia()?.matches ?? false, () => false);
  const current = (
    <strong className="meridian-month-nav__current" aria-live="polite" aria-atomic="true">
      {display}
    </strong>
  );
  return (
    <div className="meridian-month-nav" role="group" aria-label={label}>
      <div className="meridian-month-nav__stepper">
        <Button size="sm" aria-label="Previous month" onClick={onPrevious}>
          <ChevronLeft size={18} aria-hidden={true} />
        </Button>
        {onSelect === undefined ? current : (
          <MonthPicker id={id} value={value} display={display} onSelect={onSelect} onCurrent={onCurrent}>
            {current}
          </MonthPicker>
        )}
        <Button size="sm" aria-label="Next month" onClick={onNext}>
          <ChevronRight size={18} aria-hidden={true} />
        </Button>
      </div>
      {/* On a phone the picker sheet already offers "This month". */}
      {onCurrent !== undefined && !(phone && onSelect !== undefined) && (
        <Button variant="ghost" size="sm" onClick={onCurrent}>
          This month
        </Button>
      )}
    </div>
  );
}

export interface MonthPickerProps {
  readonly id: string;
  readonly value: string;
  readonly display: string;
  readonly onSelect: (value: Month) => void;
  readonly onCurrent?: (() => void) | undefined;
  /** Button contents: the live month label, or the mobile home's year and chevron. */
  readonly children: ReactElement;
}

// Keep the shared UI independent of app hooks, with the shell's phone breakpoint.
function phoneMedia(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 767px)') : null;
}
function subscribePhone(callback: () => void): () => void {
  const media = phoneMedia();
  media?.addEventListener('change', callback);
  return () => media?.removeEventListener('change', callback);
}

export function MonthPicker({ id, value, display, onSelect, onCurrent, children }: MonthPickerProps): ReactElement {
  const sheet = useSyncExternalStore(subscribePhone, () => phoneMedia()?.matches ?? false, () => false);
  const selectedYear = Number(value.slice(0, 4));
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(selectedYear);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const focusSelected = useRef(false);
  const today = thisMonth();

  const changeOpen = (next: boolean): void => {
    if (next) { setYear(selectedYear); focusSelected.current = true; }
    setOpen(next);
  };
  const pick = (picked: Month): void => {
    setOpen(false);
    onSelect(picked);
  };

  const trigger = (
    <Button id={id} size="sm" variant="ghost" className="meridian-month-nav__trigger"
      aria-label={`Choose month, ${display}`} {...(sheet ? { 'aria-haspopup': 'dialog' as const, 'aria-expanded': open, onClick: () => changeOpen(true) } : {})}>
      {children}
    </Button>
  );
  const content = (
    <div className={sheet ? 'meridian-month-picker-sheet' : undefined} onFocusCapture={() => {
      // Drawer remembers the opener before its first autofocus. Redirect that
      // first focus to the selected month without replacing the opener.
      if (sheet && focusSelected.current) {
        focusSelected.current = false;
        selectedRef.current?.focus();
      }
    }}>
        <div className="meridian-month-picker__year">
          <Button size="sm" aria-label="Previous year" onClick={() => setYear(year - 1)}>
            <ChevronLeft size={18} aria-hidden={true} />
          </Button>
          <span aria-live="polite">{year}</span>
          <Button size="sm" aria-label="Next year" onClick={() => setYear(year + 1)}>
            <ChevronRight size={18} aria-hidden={true} />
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
          <Tooltip content="Close">
            <Button size="sm" aria-label="Close" onClick={() => changeOpen(false)}><X size={18} aria-hidden={true} /></Button>
          </Tooltip>
        </div>
    </div>
  );
  if (sheet) return <>{trigger}<Drawer open={open} onOpenChange={changeOpen} title="Choose a month">{content}</Drawer></>;
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent label="Choose a month" className="meridian-month-picker" onOpenAutoFocus={(event) => {
        event.preventDefault();
        selectedRef.current?.focus();
      }}>{content}</PopoverContent>
    </Popover>
  );
}
