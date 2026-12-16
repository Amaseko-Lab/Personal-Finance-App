/**
 * Public surface of the design system.
 * Components consume only tokens from `src/design-system/tokens.css`.
 */

export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from './Button';
export {
  TextField,
  TextArea,
  SelectField,
  Checkbox,
  type TextFieldProps,
  type TextAreaProps,
  type SelectFieldProps,
  type CheckboxProps,
  type FieldValidation,
} from './Field';
export {
  MoneyText,
  formatMoney,
  PercentageText,
  DeltaText,
  type MoneyTextProps,
  type PercentageTextProps,
  type DeltaTextProps,
  type Tone,
} from './MoneyText';
export { FitFigure, fitSize, type FitSize } from './FitFigure';
export { CategoryChip, type CategoryChipProps } from './CategoryChip';
export {
  Badge,
  StatusIndicator,
  type BadgeProps,
  type BadgeTone,
} from './Badge';
export { ScrollRegion, type ScrollRegionProps } from './ScrollRegion';
export { Table, THead, TBody, TFoot, TR, TH, TD, type TableProps, type TRProps, type THProps, type TDProps } from './Table';
export {
  Callout,
  EmptyState,
  ErrorNote,
  LoadingState,
  Skeleton,
  type CalloutProps,
  type CalloutTone,
  type EmptyStateProps,
  type ErrorNoteProps,
  type LoadingStateProps,
  type StateHeadingLevel,
} from './States';
export { Readout, ReadoutRow, type ReadoutProps, type ReadoutRowProps } from './Readout';
export { MonthNav, type MonthNavProps } from './MonthNav';
export { Meter, type MeterProps, type MeterTone } from './Meter';
export { Popover, PopoverTrigger, PopoverContent, PopoverClose, type PopoverContentProps } from './Popover';
export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  type DropdownMenuItemProps,
} from './DropdownMenu';
export { Select, type SelectProps, type SelectOption } from './Select';
export { Tooltip, type TooltipProps } from './Tooltip';
export { IconButton, InfoTip, type IconButtonProps } from './IconButton';
export { Drawer, type DrawerProps } from './Drawer';
export { InlineSheet, SheetOptions, type InlineSheetProps, type SheetOption } from './InlineSheet';
export { Dialog, type DialogProps } from './Dialog';
export { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog';
export {
  ToastProvider,
  handOffToast,
  useToast,
  TOAST_DURATION,
  type ToastApi,
  type ToastOptions,
  type ToastCloseReason,
} from './Toast';
export {
  focusFirstField,
  focusFirstInvalid,
  mainContent,
  useFocusFirstFieldOnMount,
  useFocusInvalidOnFailure,
  useReturnFocus,
  type ReturnFocus,
} from './focus';
