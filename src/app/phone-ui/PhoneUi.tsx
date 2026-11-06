/**
 * Phone-layout helpers for Budget, Goals, Plan, Reports, Investments and Net
 * worth (issue 139: fewer words, less clutter), built on the shared
 * `IconButton` and `InfoTip` in the ui folder.
 *
 * - `ActionButton`: words on desktop, the icon on a phone (under 768px).
 * - `MoreFigures`: secondary figures behind one tap (native details).
 */

import { forwardRef, type ReactElement, type ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { Button, IconButton, type ButtonProps } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import './PhoneUi.css';

export interface ActionButtonProps extends Omit<ButtonProps, 'aria-label'> {
  readonly icon: LucideIcon;
  /** The icon's accessible name on a phone; the words on desktop unless `children` say otherwise. */
  readonly label: string;
  /** A short visible word beside the icon on a phone, e.g. "Add". */
  readonly word?: string;
}

export const ActionButton = forwardRef<HTMLButtonElement, ActionButtonProps>(function ActionButton(
  { icon, label, word, children, ...rest },
  ref,
): ReactElement {
  const phone = useIsPhone();
  // Short desktop words ("Edit") keep the longer name ("Edit contribution from …").
  if (!phone) return <Button ref={ref} {...(children !== undefined ? { 'aria-label': label } : {})} {...rest}>{children ?? label}</Button>;
  const { variant, size: _size, ...others } = rest;
  return (
    <IconButton
      ref={ref}
      icon={icon}
      label={label}
      {...(word !== undefined ? { text: word } : {})}
      variant={variant === 'primary' ? 'primary' : 'ghost'}
      {...others}
    />
  );
});

/** Secondary figures behind one tap. */
export function MoreFigures({ children, label = 'More figures', className }: {
  readonly children: ReactNode;
  readonly label?: string;
  readonly className?: string;
}): ReactElement {
  return (
    <details className={className === undefined ? 'phone-more' : `phone-more ${className}`}>
      <summary>
        <span>{label}</span>
        <ChevronDown size={18} aria-hidden={true} />
      </summary>
      {children}
    </details>
  );
}
