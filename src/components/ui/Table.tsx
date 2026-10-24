/**
 * Table primitives — the ledger is a first-class instrument (Direction A).
 * Dense rows (--row-height), hairline separators, tabular right-aligned
 * numeric columns, subtle row hover, sticky header support.
 *
 * These are styling primitives, not a data-grid: composition stays with the
 * future feature screens (no transaction table is built in this stage).
 */

import {
  forwardRef,
  useId,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from 'react';
import { ScrollRegion } from './ScrollRegion';
import './Table.css';

export type NumericAlign = 'left' | 'right';

export interface TableProps {
  readonly children: ReactNode;
  /** Sticky header inside a scroll container. */
  readonly stickyHeader?: boolean;
  /** Visible caption; also the table's accessible name. */
  readonly caption?: ReactNode;
  /** Extra class on the `<table>` (a page can change its column layout). */
  readonly className?: string;
}

export function Table({ children, stickyHeader = false, caption, className }: TableProps): ReactElement {
  const captionId = useId();
  return (
    <ScrollRegion
      className={`meridian-table-wrap${stickyHeader ? ' meridian-table-wrap--sticky' : ''}`}
      {...(caption !== undefined ? { labelledBy: captionId } : {})}
    >
      <table className={className === undefined ? 'meridian-table' : `meridian-table ${className}`}>
        {caption !== undefined && <caption id={captionId} className="meridian-table__caption">{caption}</caption>}
        {children}
      </table>
    </ScrollRegion>
  );
}

export function THead({ children }: { readonly children: ReactNode }): ReactElement {
  return <thead className="meridian-table__head">{children}</thead>;
}

export function TBody({ children }: { readonly children: ReactNode }): ReactElement {
  return <tbody>{children}</tbody>;
}

export function TFoot({ children }: { readonly children: ReactNode }): ReactElement {
  return <tfoot className="meridian-table__foot">{children}</tfoot>;
}

export interface TRProps extends HTMLAttributes<HTMLTableRowElement> {
  readonly children: ReactNode;
  readonly clickable?: boolean;
}

export const TR = forwardRef<HTMLTableRowElement, TRProps>(function TR(
  { children, clickable = false, className, ...rest },
  ref,
): ReactElement {
  const classes: string[] = [];
  if (clickable) classes.push('meridian-table__row--clickable');
  if (className !== undefined) classes.push(className);
  return (
    <tr ref={ref} className={classes.length > 0 ? classes.join(' ') : undefined} {...rest}>
      {children}
    </tr>
  );
});

export interface THProps extends ThHTMLAttributes<HTMLTableCellElement> {
  readonly numeric?: boolean;
  readonly width?: string;
}

export function TH({ numeric = false, width, className, ...rest }: THProps): ReactElement {
  const classes = ['meridian-table__th'];
  if (numeric) classes.push('meridian-table__th--numeric');
  if (className !== undefined) classes.push(className);
  return <th className={classes.join(' ')} style={width !== undefined ? { width } : undefined} {...rest} />;
}

export interface TDProps extends TdHTMLAttributes<HTMLTableCellElement> {
  readonly numeric?: boolean;
}

export function TD({ numeric = false, className, ...rest }: TDProps): ReactElement {
  const classes = ['meridian-table__td'];
  if (numeric) classes.push('meridian-table__td--numeric');
  if (className !== undefined) classes.push(className);
  return <td className={classes.join(' ')} {...rest} />;
}
