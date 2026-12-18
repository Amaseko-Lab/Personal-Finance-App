/**
 * Add or edit a money owed item: who, which way, how much, an optional note
 * and an optional reminder (a date and a time). Editing also offers Delete,
 * after a confirmation. Saving never touches the ledger.
 *
 * The amount is parsed by the domain parser in the ledger currency and
 * entered without a sign; the direction says which way it goes.
 */

import { useRef, useState, type FormEvent, type ReactElement } from 'react';
import {
  Button,
  ConfirmDialog,
  Dialog,
  TextField,
  useFocusInvalidOnFailure,
  useToast,
} from '../../components/ui';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { Money } from '../../domain/money/money';
import { createOwedItem, OWED_NOTE_MAX, OWED_PERSON_MAX, type OwedDirection, type OwedItem } from '../../domain/owed';
import { localDate } from '../../capture/alerts';
import { useStore } from '../store/StoreProvider';
import { newTransactionId } from '../transactions/commands';
import { plusDays } from '../recurring/bills-query';
import { deleteOwedItem, saveOwedItem } from './commands';
import { localReminderMs, remindersAllowed, requestReminderPermission } from './reminders';

/** The form's starting values; `id` is absent for a new item. */
export interface OwedSeed {
  readonly id?: string;
  readonly person: string;
  readonly direction: OwedDirection;
  /** The amount as typed, without a sign. */
  readonly amount: string;
  readonly note: string;
  /** `YYYY-MM-DD`, or empty for no reminder. */
  readonly remindDate: string;
  /** `HH:MM`. */
  readonly remindTime: string;
  readonly createdOn?: string;
}

export const DEFAULT_REMIND_TIME = '09:00';

/** A new item, owed to the person, with a reminder a week from `today` at 9 AM. */
export function newOwedSeed(today: string, direction: OwedDirection = 'owed_to_me'): OwedSeed {
  return { person: '', direction, amount: '', note: '', remindDate: plusDays(today, 7), remindTime: DEFAULT_REMIND_TIME };
}

export function seedFromOwedItem(item: OwedItem): OwedSeed {
  const [remindDate = '', remindTime = DEFAULT_REMIND_TIME] = item.remindAt?.split('T') ?? [];
  return {
    id: item.id,
    person: item.person,
    direction: item.direction,
    amount: item.amount.toDecimalString(),
    note: item.note ?? '',
    remindDate,
    remindTime,
    createdOn: item.createdOn,
  };
}

type FieldName = 'person' | 'amount' | 'remindDate' | 'remindTime';

export interface OwedItemDialogProps {
  readonly seed: OwedSeed;
  readonly currency: string;
  /** Kept as it was when editing a settled item. */
  readonly existing?: OwedItem | undefined;
  readonly onClose: () => void;
}

const DIRECTION_LABELS: Record<OwedDirection, string> = { owed_to_me: 'They owe me', i_owe: 'I owe them' };

export function OwedItemDialog({ seed, currency, existing, onClose }: OwedItemDialogProps): ReactElement {
  const store = useStore();
  const toast = useToast();
  const [values, setValues] = useState(seed);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusInvalid = useFocusInvalidOnFailure(formRef);
  const set = (patch: Partial<OwedSeed>): void => setValues((current) => ({ ...current, ...patch }));
  const editing = seed.id !== undefined;
  const fieldProps = (name: FieldName) =>
    errors[name] !== undefined ? { validation: 'invalid' as const, error: errors[name] } : {};

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    const found: Partial<Record<FieldName, string>> = {};
    const person = values.person.trim();
    if (person === '') found.person = 'Enter a name, such as “Sam”.';
    else if (person.length > OWED_PERSON_MAX) found.person = `Keep the name under ${OWED_PERSON_MAX} characters.`;
    let amount: Money | undefined;
    try {
      amount = Money.fromDecimalString(values.amount.trim(), currency);
    } catch {
      amount = undefined;
    }
    if (amount === undefined || !amount.isPositive()) found.amount = 'Enter the amount without a sign, such as 20 or 12.50.';
    let remindAt: string | undefined;
    if (values.remindDate !== '') {
      try {
        calendarDate(values.remindDate);
      } catch {
        found.remindDate = 'Choose a date, or clear it for no reminder.';
      }
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(values.remindTime)) found.remindTime = 'Choose a time.';
      if (found.remindDate === undefined && found.remindTime === undefined) {
        remindAt = `${values.remindDate}T${values.remindTime}`;
        const unchanged = seed.remindDate !== '' && remindAt === `${seed.remindDate}T${seed.remindTime}`;
        if (!unchanged && localReminderMs(remindAt) <= Date.now()) found.remindDate = 'Choose a time that hasn’t passed yet.';
      }
    }
    setErrors(found);
    if (amount === undefined || Object.keys(found).length > 0) {
      focusInvalid();
      return;
    }
    setBusy(true);
    setSaveError(null);
    try {
      const item = createOwedItem({
        id: seed.id ?? newTransactionId(),
        person,
        direction: values.direction,
        amount,
        note: values.note.slice(0, OWED_NOTE_MAX),
        createdOn: seed.createdOn ?? localDate(Date.now()),
        remindAt: remindAt ?? null,
        settledOn: existing?.settledOn ?? null,
        settledTransactionId: existing?.settledTransactionId ?? null,
      });
      await saveOwedItem(store, item);
      if (remindAt !== undefined && !(await remindersAllowed())) await requestReminderPermission();
      toast.show({ message: editing ? `Saved “${item.person}”.` : `Added “${item.person}”.` });
      onClose();
    } catch (err) {
      setSaveError(`That didn’t save: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  }

  async function remove(): Promise<void> {
    if (seed.id === undefined) return;
    setBusy(true);
    try {
      await deleteOwedItem(store, seed.id);
      toast.show({ message: `Deleted “${seed.person}”.` });
      onClose();
    } catch (err) {
      setSaveError(`That didn’t delete: ${err instanceof Error ? err.message : String(err)}`);
      setConfirmDelete(false);
      setBusy(false);
    }
  }

  return (
    <Dialog open labelledBy="owed-dialog-title" onDismiss={onClose} dismissible={!busy}>
      <h2 id="owed-dialog-title" className="meridian-dialog__title">{editing ? 'Edit money owed' : 'Add money owed'}</h2>
      <form ref={formRef} className="meridian-dialog__body owed-form" noValidate onSubmit={(event) => void save(event)}>
        <div className="owed-form__direction" role="group" aria-label="Who owes whom">
          {(['owed_to_me', 'i_owe'] as const).map((direction) => (
            <button key={direction} type="button" className="owed__pill" aria-pressed={values.direction === direction}
              onClick={() => set({ direction })}>{DIRECTION_LABELS[direction]}</button>
          ))}
        </div>
        <TextField label="Name" autoComplete="off" maxLength={OWED_PERSON_MAX} value={values.person}
          onChange={(e) => set({ person: e.target.value })} {...fieldProps('person')} />
        <TextField label="Amount" inputMode="decimal" autoComplete="off" value={values.amount}
          onChange={(e) => set({ amount: e.target.value })} {...fieldProps('amount')} />
        <TextField label="Note" autoComplete="off" maxLength={OWED_NOTE_MAX} value={values.note}
          onChange={(e) => set({ note: e.target.value })} helper="Optional, such as “Dinner on Friday”." />
        <div className="owed-form__when">
          <TextField label="Remind me on" type="date" value={values.remindDate}
            onChange={(e) => set({ remindDate: e.target.value })} {...fieldProps('remindDate')} />
          <TextField label="At" type="time" value={values.remindTime} disabled={values.remindDate === ''}
            onChange={(e) => set({ remindTime: e.target.value })} {...fieldProps('remindTime')} />
        </div>
        <p className="owed-form__hint">
          {values.remindDate === ''
            ? 'No reminder. Choose a date to get one.'
            : 'Your phone reminds you then. Clear the date for no reminder.'}
          {values.remindDate !== '' && <> <button type="button" className="owed-form__clear" onClick={() => set({ remindDate: '' })}>No reminder</button></>}
        </p>
        {saveError !== null && <p className="meridian-dialog__error" role="alert">{saveError}</p>}
        <div className="meridian-dialog__actions">
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add'}</Button>
          <Button type="button" onClick={onClose} disabled={busy}>Cancel</Button>
          {editing && <Button type="button" variant="destructive" onClick={() => setConfirmDelete(true)} disabled={busy}>Delete</Button>}
        </div>
      </form>
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete “${seed.person}”?`}
        confirmLabel="Delete"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      >
        It and its reminder go away. Your transactions don’t change.
      </ConfirmDialog>
    </Dialog>
  );
}
