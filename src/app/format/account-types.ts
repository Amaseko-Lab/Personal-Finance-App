import type { AccountType } from '../../domain/ledger/account';

/** The label people see for each account type (the stored value stays lowercase). */
export const ACCOUNT_TYPE_LABELS: Readonly<Record<AccountType, string>> = {
  checking: 'Checking',
  savings: 'Savings',
  credit: 'Credit card',
  cash: 'Cash',
  investment: 'Investment',
  liability: 'Loan or other debt',
};

/** Account types in the order the pickers offer them. */
export const ACCOUNT_TYPE_OPTIONS: readonly { readonly value: AccountType; readonly label: string }[] = (
  ['checking', 'savings', 'credit', 'cash', 'investment', 'liability'] as const
).map((value) => ({ value, label: ACCOUNT_TYPE_LABELS[value] }));

/** Human label for an account type, e.g. `credit` → "Credit card". */
export function accountTypeLabel(type: AccountType): string {
  return ACCOUNT_TYPE_LABELS[type] ?? type;
}
