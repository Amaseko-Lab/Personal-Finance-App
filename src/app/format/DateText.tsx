import type { ReactElement } from 'react';
import { formatDate, formatMonth, formatShortMonth } from './dates';

/**
 * A calendar date or month shown for people, with the machine-readable value
 * kept in `<time dateTime>`.
 */
export function DateText({
  value,
  format = 'date',
  className,
}: {
  readonly value: string;
  readonly format?: 'date' | 'month' | 'shortMonth';
  readonly className?: string;
}): ReactElement {
  const text = format === 'month' ? formatMonth(value) : format === 'shortMonth' ? formatShortMonth(value) : formatDate(value);
  return (
    <time dateTime={value} {...(className !== undefined ? { className } : {})}>
      {text}
    </time>
  );
}
