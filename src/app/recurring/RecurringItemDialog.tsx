/**
 * Add or edit a repeating bill (issue 130): payee, amount, account,
 * category, how often and next date. Editing also offers "Stop repeating",
 * which removes the schedule after a confirmation; transactions already added
 * stay in the ledger. Saving never adds a transaction.
 *
 * The amount is parsed by the domain parser in the account's currency and
 * entered without a sign; a bill is always money going out.
 */

import { useRef, useState, type FormEvent, type ReactElement } from 'react';
import {
  Button,
  ConfirmDialog,
  Dialog,
  SelectField,
  TextField,
  useFocusInvalidOnFailure,
  useToast,
} from '../../components/ui';
import type { Account } from '../../domain/ledger/account';
import { calendarDate, type CalendarDate } from '../../domain/ledger/calendar-date';
import type { Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import {
  RECURRING_FREQUENCIES,
  createRecurringItem,
  followingDate,
  scheduleDay,
  type RecurringFrequency,
  type RecurringItem,
} from '../../domain/recurring';
import { useIsPhone } from '../shell/useIsPhone';
import { useStore } from '../store/StoreProvider';
import { newTransactionId } from '../transactions/commands';
import './UpcomingBills.css';

export const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  weekly: 'Weekly',
  fortnightly: 'Every 2 weeks',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

/** The form's starting values; `id` is absent for a new bill. */
export interface RecurringSeed {
  readonly id?: string;
  readonly payee: string;
  /** The amount as typed, without a sign. */
  readonly amount: string;
  readonly accountId: string;
  readonly categoryId: string;
  readonly frequency: RecurringFrequency;
  readonly nextDate: string;
  /** The schedule's day of month, kept while the next date still falls on it. */
  readonly dayOfMonth?: number;
}

export function seedFromItem(item: RecurringItem): RecurringSeed {
  return {
    id: item.id,
    payee: item.payee,
    amount: item.amount.abs().toDecimalString(),
    accountId: item.accountId,
    categoryId: item.categoryId ?? '',
    frequency: item.frequency,
    nextDate: item.nextDate,
    dayOfMonth: item.dayOfMonth,
  };
}

/** A monthly bill like `transaction`, next due one month after it. */
export function seedFromTransaction(transaction: Transaction): RecurringSeed {
  const dayOfMonth = Number(transaction.date.slice(8, 10));
  return {
    payee: transaction.memo ?? '',
    amount: transaction.amount.abs().toDecimalString(),
    accountId: transaction.accountId,
    categoryId: transaction.categoryId ?? '',
    frequency: 'monthly',
    nextDate: followingDate({ frequency: 'monthly', nextDate: transaction.date, dayOfMonth }),
    dayOfMonth,
  };
}

type FieldName = 'payee' | 'amount' | 'account' | 'nextDate';

export interface RecurringItemDialogProps {
  readonly seed: RecurringSeed;
  readonly accounts: readonly Account[];
  readonly categories: readonly { readonly id: string; readonly name: string; readonly archived: boolean }[];
  readonly onClose: () => void;
}

export function RecurringItemDialog({ seed, accounts, categories, onClose }: RecurringItemDialogProps): ReactElement {
  const store = useStore();
  const toast = useToast();
  const [values, setValues] = useState(seed);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusInvalid = useFocusInvalidOnFailure(formRef);
  const set = (patch: Partial<RecurringSeed>): void => setValues((current) => ({ ...current, ...patch }));
  // Phone (under 768px): no helper lines, as on the transaction form.
  const phone = useIsPhone();
  const editing = seed.id !== undefined;
  const fieldProps = (name: FieldName) =>
    errors[name] !== undefined ? { validation: 'invalid' as const, error: errors[name] } : {};

  const accountOptions = accounts
    .filter((a) => a.archived !== true || a.id === seed.accountId)
    .map((a) => ({ value: a.id, label: a.name }));
  const categoryOptions = [
    { value: '', label: 'Uncategorized' },
    ...categories.filter((c) => !c.archived || c.id === seed.categoryId).map((c) => ({ value: c.id, label: c.name })),
  ];

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    const account = accounts.find((a) => a.id === values.accountId);
    const found: Partial<Record<FieldName, string>> = {};
    if (values.payee.trim() === '') found.payee = 'Enter who you pay, such as “Rent”.';
    if (account === undefined) found.account = 'Choose the account the bill is paid from.';
    let amount: Money | undefined;
    try {
      amount = Money.fromDecimalString(values.amount.trim(), account?.currency ?? 'USD');
    } catch {
      amount = undefined;
    }
    if (amount === undefined || !amount.isPositive()) found.amount = 'Enter the amount without a sign, such as 1500 or 9.99.';
    let nextDate: CalendarDate | undefined;
    try {
      nextDate = calendarDate(values.nextDate);
    } catch {
      found.nextDate = 'Choose the next date the bill is due.';
    }
    setErrors(found);
    if (account === undefined || amount === undefined || nextDate === undefined || Object.keys(found).length > 0) {
      focusInvalid();
      return;
    }
    setBusy(true);
    setSaveError(null);
    try {
      const item = createRecurringItem({
        id: seed.id ?? newTransactionId(),
        accountId: account.id,
        payee: values.payee,
        amount: amount.negated(),
        categoryId: values.categoryId,
        frequency: values.frequency,
        nextDate,
        dayOfMonth: scheduleDay(nextDate, seed.dayOfMonth),
      });
      await store.recurringItems.save(item);
      toast.show({
        message: editing
          ? `Saved “${item.payee}”.`
          : `“${item.payee}” now repeats ${FREQUENCY_LABELS[item.frequency].toLowerCase()}. Confirm it on Overview when it is due.`,
      });
      onClose();
    } catch (err) {
      setSaveError(`The bill didn’t save: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  }

  async function stop(): Promise<void> {
    if (seed.id === undefined) return;
    setBusy(true);
    try {
      await store.recurringItems.delete(seed.id);
      toast.show({ message: `Stopped “${seed.payee}”. Transactions already added stay in your ledger.` });
      onClose();
    } catch (err) {
      setSaveError(`The bill didn’t stop: ${err instanceof Error ? err.message : String(err)}`);
      setConfirmStop(false);
      setBusy(false);
    }
  }

  return (
    <Dialog open labelledBy="recurring-dialog-title" onDismiss={onClose} dismissible={!busy}>
      <h2 id="recurring-dialog-title" className="meridian-dialog__title">{editing ? 'Edit repeating bill' : 'Add a repeating bill'}</h2>
      <form ref={formRef} className="meridian-dialog__body recurring-form" noValidate onSubmit={(event) => void save(event)}>
        <TextField label="Payee" autoComplete="off" value={values.payee} onChange={(e) => set({ payee: e.target.value })} {...fieldProps('payee')} />
        <TextField
          label="Amount"
          inputMode="decimal"
          autoComplete="off"
          value={values.amount}
          onChange={(e) => set({ amount: e.target.value })}
          {...(phone ? {} : { helper: 'Enter the amount without a sign. A bill is money going out.' })}
          {...fieldProps('amount')}
        />
        <SelectField label="Paid from" value={values.accountId} onChange={(e) => set({ accountId: e.target.value })} options={[{ value: '', label: 'Choose an account' }, ...accountOptions]} {...fieldProps('account')} />
        <SelectField label="Category" value={values.categoryId} onChange={(e) => set({ categoryId: e.target.value })} options={categoryOptions} {...(phone ? {} : { helper: 'Optional.' })} />
        <SelectField
          label="How often"
          value={values.frequency}
          onChange={(e) => set({ frequency: e.target.value as RecurringFrequency })}
          options={RECURRING_FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABELS[f] }))}
          {...(phone ? {} : { helper: 'Monthly and yearly bills on the 29th–31st fall on the last day of shorter months.' })}
        />
        <TextField label="Next date" type="date" value={values.nextDate} onChange={(e) => set({ nextDate: e.target.value })} {...fieldProps('nextDate')} />
        {saveError !== null && <p className="meridian-dialog__error" role="alert">{saveError}</p>}
        <div className="meridian-dialog__actions">
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add bill'}</Button>
          <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
          {editing && <Button type="button" variant="destructive" onClick={() => setConfirmStop(true)} disabled={busy}>Stop repeating</Button>}
        </div>
      </form>
      <ConfirmDialog
        open={confirmStop}
        title={`Stop repeating “${seed.payee}”?`}
        confirmLabel="Stop repeating"
        busy={busy}
        onConfirm={() => void stop()}
        onCancel={() => setConfirmStop(false)}
      >
        It won’t show as due again. Transactions already added stay in your ledger.
      </ConfirmDialog>
    </Dialog>
  );
}
