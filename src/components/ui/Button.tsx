/**
 * Button — the one interactive primitive. Four deliberate variants, two
 * sizes; flat and sharp (radius-sm), never pill-shaped. Calm interaction
 * states: tint changes only, no layout shifts.
 */

import { forwardRef, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import './Button.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** Stretch to the full width of its container. */
  readonly fullWidth?: boolean;
  readonly children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', fullWidth = false, type = 'button', className, children, ...rest },
  ref,
): ReactElement {
  const classes = ['meridian-btn', `meridian-btn--${variant}`, `meridian-btn--${size}`];
  if (fullWidth) classes.push('meridian-btn--full');
  if (className !== undefined) classes.push(className);
  return (
    <button ref={ref} type={type} className={classes.join(' ')} {...rest}>
      {children}
    </button>
  );
});
