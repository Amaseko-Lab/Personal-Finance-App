/**
 * Form primitives: TextField, TextArea, SelectField, Checkbox.
 *
 * Real visible labels (never placeholder-only), persistent helper text,
 * inline validation with aria-describedby, disabled state. Native elements
 * provide the accessible behavior; Radix is not warranted yet.
 */

import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import './Field.css';

export type FieldValidation = 'default' | 'invalid';

/** Shared aria wiring: `invalid` + aria-describedby pointing at helper/error. */
function describedByIds(
  id: string,
  helper: ReactNode | undefined,
  error: ReactNode | undefined,
  validation: FieldValidation,
): string | undefined {
  if (validation === 'invalid' && error !== undefined) {
    return helper !== undefined ? `${id}-helper ${id}-error` : `${id}-error`;
  }
  return helper !== undefined ? `${id}-helper` : undefined;
}

function HelperText({ id, children }: { readonly id: string; readonly children: ReactNode }): ReactElement {
  return (
    <div className="meridian-field__helper" id={id}>
      {children}
    </div>
  );
}

function ErrorText({ id, children }: { readonly id: string; readonly children: ReactNode }): ReactElement {
  return (
    <div className="meridian-field__error" id={id} role="alert">
      {children}
    </div>
  );
}

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  readonly label: string;
  readonly helper?: ReactNode;
  readonly error?: ReactNode;
  readonly validation?: FieldValidation;
  /** Optional prefix (e.g. a currency symbol) rendered inside the control. */
  readonly prefix?: ReactNode;
  readonly suffix?: ReactNode;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, helper, error, validation = 'default', prefix, suffix, id: idProp, ...rest },
  ref,
): ReactElement {
  const autoId = useId();
  const id = idProp ?? autoId;
  return (
    <div className="meridian-field">
      <label className="meridian-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="meridian-field__control">
        {prefix !== undefined && <span className="meridian-field__affix">{prefix}</span>}
        <input
          ref={ref}
          id={id}
          className="meridian-input"
          aria-invalid={validation === 'invalid' || undefined}
          aria-describedby={describedByIds(id, helper, error, validation)}
          {...rest}
        />
        {suffix !== undefined && <span className="meridian-field__affix">{suffix}</span>}
      </div>
      {helper !== undefined && <HelperText id={`${id}-helper`}>{helper}</HelperText>}
      {validation === 'invalid' && error !== undefined && (
        <ErrorText id={`${id}-error`}>{error}</ErrorText>
      )}
    </div>
  );
});

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  readonly label: string;
  readonly helper?: ReactNode;
  readonly error?: ReactNode;
  readonly validation?: FieldValidation;
  readonly rows?: number;
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { label, helper, error, validation = 'default', rows = 3, id: idProp, ...rest },
  ref,
): ReactElement {
  const autoId = useId();
  const id = idProp ?? autoId;
  return (
    <div className="meridian-field">
      <label className="meridian-field__label" htmlFor={id}>
        {label}
      </label>
      <textarea
        ref={ref}
        id={id}
        rows={rows}
        className="meridian-input meridian-textarea"
        aria-invalid={validation === 'invalid' || undefined}
        aria-describedby={describedByIds(id, helper, error, validation)}
        {...rest}
      />
      {helper !== undefined && <HelperText id={`${id}-helper`}>{helper}</HelperText>}
      {validation === 'invalid' && error !== undefined && (
        <ErrorText id={`${id}-error`}>{error}</ErrorText>
      )}
    </div>
  );
});

export interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  readonly label: string;
  readonly helper?: ReactNode;
  readonly error?: ReactNode;
  readonly validation?: FieldValidation;
  readonly options: readonly { readonly value: string; readonly label: string; readonly disabled?: boolean }[];
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, helper, error, validation = 'default', options, id: idProp, ...rest },
  ref,
): ReactElement {
  const autoId = useId();
  const id = idProp ?? autoId;
  return (
    <div className="meridian-field">
      <label className="meridian-field__label" htmlFor={id}>
        {label}
      </label>
      <select
        ref={ref}
        id={id}
        className="meridian-input meridian-select"
        aria-invalid={validation === 'invalid' || undefined}
        aria-describedby={describedByIds(id, helper, error, validation)}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      {helper !== undefined && <HelperText id={`${id}-helper`}>{helper}</HelperText>}
      {validation === 'invalid' && error !== undefined && (
        <ErrorText id={`${id}-error`}>{error}</ErrorText>
      )}
    </div>
  );
});

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  readonly label: string;
  readonly hint?: ReactNode;
}

/** Checkbox with a real `<label>` (whole text is the click target). */
export function Checkbox({ label, hint, id: idProp, ...rest }: CheckboxProps): ReactElement {
  const autoId = useId();
  const id = idProp ?? autoId;
  const hintId = `${id}-hint`;
  const describedBy = [rest['aria-describedby'], hint !== undefined ? hintId : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <div className="meridian-checkbox">
      <input id={id} type="checkbox" className="meridian-checkbox__input" {...rest} aria-describedby={describedBy} />
      <span className="meridian-checkbox__body">
        <label htmlFor={id} className="meridian-checkbox__label">
          {label}
        </label>
        {hint !== undefined && <span className="meridian-field__helper" id={hintId}>{hint}</span>}
      </span>
    </div>
  );
}
