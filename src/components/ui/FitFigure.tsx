import type { ReactElement, ReactNode } from 'react';
import type { Money } from '../../domain/money/money';
import { formatMoney } from './MoneyText';
import './FitFigure.css';

/** How wide a money figure runs, by its rendered length ("$40,350.00" is 10 characters). */
export type FitSize = 's' | 'm' | 'l' | 'xl';

export function fitSize(text: string): FitSize {
  const n = [...text].length;
  if (n <= 9) return 's';
  if (n <= 11) return 'm';
  if (n <= 13) return 'l';
  return 'xl';
}

/**
 * A big money figure that never runs past its card: it keeps its design size
 * (`--fit-max`) and shrinks only when its card (the nearest `.m-fit-box`) is
 * too narrow for it, so it never wraps mid-number and never touches the edge.
 */
export function FitFigure({ value, sign = 'auto', className, children }: {
  readonly value: Money;
  readonly sign?: 'auto' | 'signed';
  readonly className?: string;
  readonly children: ReactNode;
}): ReactElement {
  return <span className={className === undefined ? 'm-fit' : `m-fit ${className}`} data-fit={fitSize(formatMoney(value, sign))}>{children}</span>;
}
