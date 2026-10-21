/**
 * Select — a styled single-choice list, on `@radix-ui/react-select`, for the
 * places where a native `<select>` (`SelectField`) is not good enough.
 *
 * Same field layout as `SelectField`: a real visible label, persistent helper
 * text wired with `aria-describedby`. Radix gives the select-only combobox
 * pattern: the trigger is a `combobox`, Enter, Space or the arrow keys open
 * the list on the selected option, typeahead works, Escape closes it and
 * focus returns to the trigger.
 */

import * as RadixSelect from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { useId, type ReactElement, type ReactNode } from 'react';
import './Field.css';
import './Popover.css';
import './DropdownMenu.css';
import './Select.css';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectProps {
  readonly label: string;
  readonly options: readonly SelectOption[];
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onValueChange?: (value: string) => void;
  /** Shown while nothing is chosen. */
  readonly placeholder?: string;
  readonly helper?: ReactNode;
  readonly disabled?: boolean;
  /** Form field name (Radix renders a hidden native select for forms). */
  readonly name?: string;
  readonly id?: string;
}

export function Select({
  label,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  helper,
  disabled,
  name,
  id: idProp,
}: SelectProps): ReactElement {
  const autoId = useId();
  const id = idProp ?? autoId;
  return (
    <div className="meridian-field">
      <label className="meridian-field__label" htmlFor={id}>
        {label}
      </label>
      <RadixSelect.Root value={value} defaultValue={defaultValue} onValueChange={onValueChange} disabled={disabled} name={name}>
        <RadixSelect.Trigger
          id={id}
          className="meridian-input meridian-select-trigger"
          aria-describedby={helper !== undefined ? `${id}-helper` : undefined}
        >
          <RadixSelect.Value placeholder={placeholder} />
          <RadixSelect.Icon className="meridian-select-trigger__icon">
            <ChevronDown size={16} aria-hidden="true" />
          </RadixSelect.Icon>
        </RadixSelect.Trigger>
        <RadixSelect.Portal>
          <RadixSelect.Content className="meridian-menu meridian-select-list" position="popper" sideOffset={6} collisionPadding={16}>
            {/* Its scrollbar stays visible: Radix's inline <style> hiding it is removed by inline-style-guard. */}
            <RadixSelect.Viewport>
              {options.map((option) => (
                <RadixSelect.Item key={option.value} value={option.value} disabled={option.disabled} className="meridian-menu__item">
                  <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                  <RadixSelect.ItemIndicator className="meridian-select-list__check">
                    <Check size={16} aria-hidden="true" />
                  </RadixSelect.ItemIndicator>
                </RadixSelect.Item>
              ))}
            </RadixSelect.Viewport>
          </RadixSelect.Content>
        </RadixSelect.Portal>
      </RadixSelect.Root>
      {helper !== undefined && (
        <div className="meridian-field__helper" id={`${id}-helper`}>
          {helper}
        </div>
      )}
    </div>
  );
}
