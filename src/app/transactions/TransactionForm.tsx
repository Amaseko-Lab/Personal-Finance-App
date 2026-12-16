/**
 * Transaction form — add and edit, including transfers.
 *
 * Money is parsed by the domain parser (`Money.fromDecimalString`), which
 * rejects anything that is not `[+-]?digits[.dd]` rather than rounding. The
 * form's own validation only decides *what to say*; the domain remains the
 * authority, and a rejected domain value is surfaced as a field error.
 *
 * A transfer is one amount across two accounts. The form emits it through the
 * transfer command path so the two legs are always written as a pair.
 *
 * Focus (repository Stage 16): the page keys the form by its target, so it
 * mounts once per opened editor and focuses its first field; after a failed
 * submit focus moves to the first invalid field, or to the submit error when
 * the failure is not tied to a field.
 *
 * "Save and add another" (new entries only) saves, then the page re-mounts the
 * form keeping account, date, type and status, with focus on Amount — the
 * fast path for entering a run of receipts.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Trash2, X } from 'lucide-react';
import { Money } from '../../domain/money/money';
import type { Account } from '../../domain/ledger/account';
import type { Transaction, TransactionKind, TransactionStatus, TransactionSplit } from '../../domain/ledger/transaction';
import {
  Button,
  Callout,
  IconButton,
  InfoTip,
  SelectField,
  TextArea,
  TextField,
  useFocusFirstFieldOnMount,
  useFocusInvalidOnFailure,
} from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import { ReceiptPhotoField } from './ReceiptPhotoField';
import { MAX_NOTE_LENGTH, type ReceiptPhoto, type TransactionAttachment } from '../../domain/ledger';
import type { AttachmentDraft } from './commands';
import './TransactionForm.css';

export interface TransactionFormProps {
  readonly accounts: readonly Account[];
  readonly categories?: readonly { readonly id: string; readonly name: string; readonly archived: boolean }[];
  /** Present when editing; absent when adding. */
  readonly editing?: Transaction | undefined;
  /** The other leg of the transfer being edited, when applicable. */
  readonly transferPartner?: Transaction | undefined;
  /**
   * Editing only: the entry's stored Note and receipt photo. It may arrive after
   * the form opens; a field you have not touched is never sent, so a late load
   * can't clear it.
   */
  readonly attachment?: TransactionAttachment | undefined;
  /**
   * Starting values for a new entry — what "Save and add another" carries over
   * (account, date, type and status). With these the form opens on Amount.
   */
  readonly carryOver?: FormCarryOver | undefined;
  readonly onCancel: () => void;
  /** Editing only: delete this entry (the page's row delete, with Undo). */
  readonly onDelete?: (() => void) | undefined;
  /** Editing an unsplit expense only: open a repeating bill like this one. */
  readonly onMakeRepeating?: (() => void) | undefined;
  /** `addAnother` is true when "Save and add another" submitted the form. */
  readonly onSubmit: (values: TransactionFormValues, options: { readonly addAnother: boolean }) => Promise<void>;
}

/** The fields a follow-up entry keeps from the one just added. */
export interface FormCarryOver {
  readonly mode: 'single' | 'transfer';
  readonly accountId: string;
  readonly toAccountId: string;
  readonly date: string;
  readonly kind: Exclude<TransactionKind, 'transfer'>;
  readonly status: TransactionStatus;
}

export type TransactionFormValues =
  | {
      readonly mode: 'single';
      readonly accountId: string;
      readonly date: string;
      readonly amount: Money;
      /** Never `transfer`: a transfer has its own mode and its own command. */
      readonly kind: SingleKind;
      readonly status: TransactionStatus;
      readonly categoryId: string;
      readonly splits?: readonly TransactionSplit[];
      readonly memo: string;
      /** Only the Note or photo you changed; absent when neither changed. */
      readonly attachment?: AttachmentDraft;
    }
  | {
      readonly mode: 'transfer';
      readonly fromAccountId: string;
      readonly toAccountId: string;
      readonly date: string;
      readonly amount: Money;
      readonly status: TransactionStatus;
      readonly memo: string;
    };

/** The kinds the single-transaction form can create (a transfer has its own mode). */
type SingleKind = Exclude<TransactionKind, 'transfer'>;

const KIND_OPTIONS: readonly { readonly value: SingleKind; readonly label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'openingBalance', label: 'Opening balance' },
];

/**
 * What the single Amount field *means* for each kind the form can create.
 *
 * `FINANCIAL_ENGINE.md` (Stage 1B ledger semantics): the **amount's sign is the
 * direction of the movement** and `kind` is the *classification* — the two are
 * never inferred from one another. Each kind therefore declares its entry model
 * instead of the code guessing one:
 *
 *   - `income`  — a **magnitude**; the kind fixes the direction (money in).
 *   - `expense` — a **magnitude**; the kind fixes the direction (money out).
 *   - `openingBalance` — **signed**: an account can open with money in it
 *     (positive) or overdrawn / as a liability (negative). Both are valid
 *     domain values, so the field itself carries the sign and it round-trips
 *     exactly. Assigning a direction here would silently re-sign a stored
 *     balance, which changes reported balances and net worth.
 */
type AmountEntry = 'magnitudeIn' | 'magnitudeOut' | 'signed';

const KIND_AMOUNT: Readonly<Record<SingleKind, AmountEntry>> = {
  income: 'magnitudeIn',
  expense: 'magnitudeOut',
  openingBalance: 'signed',
};

/** True when the field carries the sign itself rather than only a magnitude. */
function isSignedEntry(entry: AmountEntry): boolean {
  return entry === 'signed';
}

/**
 * The one place a form-entered single amount becomes a signed domain amount.
 *
 * A magnitude field discards whatever sign was typed (the kind above already
 * states the direction); a signed field is passed through exactly as entered,
 * so what the user sees is the value that is stored.
 */
function toDomainAmount(entry: AmountEntry, parsed: Money): Money {
  if (isSignedEntry(entry)) return parsed;
  const magnitude = parsed.abs();
  return entry === 'magnitudeOut' ? magnitude.negated() : magnitude;
}

/**
 * The text shown for an existing amount.
 *
 * A signed field shows the stored value with its sign; a magnitude field shows
 * the magnitude (its direction comes from the kind). Either way an unmodified
 * row round-trips to the exact stored amount.
 */
function amountFieldText(entry: AmountEntry, stored: Money): string {
  return isSignedEntry(entry) ? stored.toDecimalString() : stored.abs().toDecimalString();
}

/**
 * A split line's stored amount from what was typed.
 *
 * Lines are magnitudes in the parent's direction, like the parent Amount. A
 * leading minus flips a line to the opposite direction (a refund or reversal
 * inside an expense), so every stored split can be shown and saved back exactly.
 */
function toDomainSplitAmount(entry: AmountEntry, parsed: Money): Money {
  if (isSignedEntry(entry)) return parsed;
  const inParentDirection = toDomainAmount(entry, parsed);
  return parsed.isNegative() ? inParentDirection.negated() : inParentDirection;
}

/** The text shown for a stored split line; a leading minus marks the opposite direction. */
function splitFieldText(entry: AmountEntry, stored: Money): string {
  if (isSignedEntry(entry)) return stored.toDecimalString();
  const opposite = entry === 'magnitudeOut' ? !stored.isNegative() && !stored.isZero() : stored.isNegative();
  const magnitude = stored.abs().toDecimalString();
  return opposite ? `-${magnitude}` : magnitude;
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface Errors {
  amount?: string;
  date?: string;
  account?: string;
  toAccount?: string;
}

export function TransactionForm({
  accounts,
  categories = [],
  editing,
  attachment,
  transferPartner,
  carryOver,
  onCancel,
  onDelete,
  onMakeRepeating,
  onSubmit,
}: TransactionFormProps): ReactElement {
  // Phone (under 768px): no helper lines, short button words, icons for Cancel, Delete and Remove (issue 139).
  const phone = useIsPhone();
  // A transfer can only be edited as a transfer when both legs are present.
  // A lone leg is corrupt data; the page refuses to open the form for it, and
  // silently falling back to a single transaction here would "repair" it by
  // turning half a transfer into an unrelated expense.
  const isTransfer = editing?.transferId !== undefined && transferPartner !== undefined;

  // The source leg is the negative one. Reading the *clicked* leg's account
  // would swap From/To whenever the user opened the incoming side.
  const source = isTransfer ? (editing!.amount.isNegative() ? editing! : transferPartner!) : undefined;
  const target = isTransfer ? (source === editing ? transferPartner! : editing!) : undefined;

  const formLabel =
    editing === undefined ? 'Add transaction' : isTransfer ? 'Edit transfer' : 'Edit transaction';

  // Editing a transfer keeps you in transfer mode; editing a single transaction
  // stays single (switching would have to invent or drop a transferId).
  // Carried-over values only ever seed a new entry, never an edit.
  const carried = editing === undefined ? carryOver : undefined;

  const [mode, setMode] = useState<'single' | 'transfer'>(isTransfer ? 'transfer' : (carried?.mode ?? 'single'));

  // An archived account cannot receive a new transaction, so a new entry
  // defaults to the first active account, and "To" to a different active one.
  const initialAccountId =
    source?.accountId ?? editing?.accountId ?? carried?.accountId ?? accounts.find((a) => !a.archived)?.id ?? '';
  const [accountId, setAccountId] = useState(initialAccountId);
  const [toAccountId, setToAccountId] = useState(
    target?.accountId ??
      carried?.toAccountId ??
      accounts.find((a) => !a.archived && a.id !== initialAccountId)?.id ??
      '',
  );
  const [date, setDate] = useState(editing !== undefined ? String(editing.date) : (carried?.date ?? todayIso()));

  const initialKind: SingleKind =
    editing !== undefined && editing.kind !== 'transfer' ? editing.kind : (carried?.kind ?? 'expense');
  const [kind, setKind] = useState<SingleKind>(initialKind);

  // The field's text follows the kind's entry model, so an existing negative
  // opening balance opens showing its sign instead of being quietly inverted.
  const [amount, setAmount] = useState(
    editing === undefined ? '' : amountFieldText(KIND_AMOUNT[initialKind], editing.amount),
  );
  const [status, setStatus] = useState<TransactionStatus>(editing?.status ?? carried?.status ?? 'cleared');
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '');
  const [splitMode, setSplitMode] = useState((editing?.splits.length ?? 0) > 0);
  const [splitLines, setSplitLines] = useState(() => editing?.splits.map((split) => ({ categoryId: split.categoryId, amount: splitFieldText(KIND_AMOUNT[initialKind], split.amount) })) ?? [{ categoryId: '', amount: '' }]);
  const [memo, setMemo] = useState(editing?.memo ?? '');
  // The separate Note and receipt photo. Each is sent only once changed here.
  const [note, setNote] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptPhoto | null | undefined>(undefined);
  const shownNote = note ?? attachment?.note ?? '';
  const shownReceipt = receipt !== undefined ? receipt : (attachment?.receipt ?? null);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const submitErrorRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  // Which submit button sent the form (Enter in a field clicks the first one).
  const addAnotherRef = useRef(false);
  useFocusFirstFieldOnMount(formRef);
  // A carried-over entry already has its account, date and type: start on
  // Amount. Mount only — the page re-keys the form for each new entry.
  const startOnAmount = carried !== undefined;
  useEffect(() => {
    if (startOnAmount) amountRef.current?.focus();
  }, [startOnAmount]);
  const reportFailure = useFocusInvalidOnFailure(formRef, submitErrorRef);

  // Archived accounts remain in the ledger for history, but cannot receive
  // new transactions or be selected while editing an existing row.
  const accountOptions = accounts
    .filter((a) => !a.archived || a.id === editing?.accountId || a.id === source?.accountId || a.id === target?.accountId)
    .map((a) => ({ value: a.id, label: a.archived ? `${a.name} (Archived)` : a.name }));

  // Archived categories are not offered for new choices, but one already on the
  // row stays visible (and selected) so saving unchanged keeps it.
  function categoryOptions(selectedId: string): { value: string; label: string }[] {
    return categories
      .filter((c) => !c.archived || c.id === selectedId)
      .map((c) => ({ value: c.id, label: c.archived ? `${c.name} (archived)` : c.name }));
  }

  const amountEntry = KIND_AMOUNT[kind];
  const categoryAllowed = mode === 'single' && kind !== 'openingBalance';

  /**
   * Change the classification.
   *
   * An opening balance cannot carry a category — `createTransaction` rejects it
   * — so any category the user had selected is cleared on the way in. That
   * keeps stale form state from reaching the command and surfacing a domain
   * rejection for a value the new kind cannot legally hold. Switching back to a
   * classified kind restores the normal, editable Category field.
   */
  function changeKind(next: SingleKind): void {
    setKind(next);
    if (next === 'openingBalance') setCategoryId('');
  }

  // Amounts are entered in the chosen account's currency; the ledger rejects a
  // transaction whose currency differs from its account's.
  const selectedAccount = accounts.find((a) => a.id === accountId);

  function parseAmount(): Money | string {
    const raw = amount.trim();
    if (raw === '') return 'Enter an amount.';
    try {
      const magnitude = Money.fromDecimalString(raw.replace(/^\+/, ''), selectedAccount?.currency);
      if (magnitude.isZero()) return 'Amount must not be zero.';
      return magnitude;
    } catch {
      return 'Enter a valid amount with up to two decimals, e.g. -42.18.';
    }
  }

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const next: Errors = {};

    const parsed = parseAmount();
    if (typeof parsed === 'string') next.amount = parsed;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) next.date = 'Enter a date as YYYY-MM-DD.';
    if (accountId === '') next.account = 'Choose an account.';
    if (mode === 'transfer' && toAccountId === accountId) {
      next.toAccount = 'Choose a different account for the other side.';
    } else if (mode === 'transfer' && accounts.find((a) => a.id === toAccountId)?.currency !== selectedAccount?.currency) {
      next.toAccount = 'Choose an account in the same currency; transfers between currencies are not supported.';
    }

    setErrors(next);
    if (Object.keys(next).length > 0 || typeof parsed === 'string') {
      reportFailure();
      return;
    }
    if (mode === 'single' && categoryAllowed && splitMode && (splitLines.some((line) => line.categoryId === '' || line.amount.trim() === '') || splitLines.length < 2)) {
      setSubmitError('Add at least two split lines, each with a category and exact amount.');
      reportFailure();
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    const options = { addAnother: editing === undefined && addAnotherRef.current };
    try {
      if (mode === 'transfer') {
        await onSubmit({
          mode: 'transfer',
          fromAccountId: accountId,
          toAccountId,
          date,
          amount: parsed.abs(),
          status,
          memo: memo.trim(),
        }, options);
      } else {
        // The kind's entry model decides how the typed value becomes a signed
        // domain amount; see KIND_AMOUNT.
        await onSubmit({
          mode: 'single',
          accountId,
          date,
          amount: toDomainAmount(amountEntry, parsed),
          kind,
          status,
          // An opening balance is never categorised, so nothing is submitted for
          // one even if a value somehow survived in state.
          categoryId: categoryAllowed ? categoryId.trim() : '',
          ...(categoryAllowed && splitMode ? {
            splits: splitLines.map((line) => ({ categoryId: line.categoryId, amount: toDomainSplitAmount(amountEntry, Money.fromDecimalString(line.amount.trim().replace(/^\+/, ''), parsed.currency)) })),
          } : {}),
          memo: memo.trim(),
          ...(note !== null || receipt !== undefined ? {
            attachment: {
              ...(note !== null ? { note: note.trim() === '' ? null : note.trim() } : {}),
              ...(receipt !== undefined ? { receipt } : {}),
            },
          } : {}),
        }, options);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
      reportFailure();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      ref={formRef}
      className={mode === 'transfer' ? 'txn-form txn-form--paired txn-form--transfer' : 'txn-form txn-form--paired'}
      aria-label={formLabel}
      onSubmit={(e) => void handleSubmit(e)}
      noValidate={true}
    >
      <div className="txn-form__mode" role="group" aria-label="Transaction mode">
        <Button
          size="sm"
          variant={mode === 'single' ? 'primary' : 'secondary'}
          aria-pressed={mode === 'single'}
          onClick={() => setMode('single')}
          disabled={isTransfer}
        >
          Single
        </Button>
        <Button
          size="sm"
          variant={mode === 'transfer' ? 'primary' : 'secondary'}
          aria-pressed={mode === 'transfer'}
          onClick={() => setMode('transfer')}
          disabled={editing !== undefined && !isTransfer}
        >
          Transfer
        </Button>
      </div>

      <SelectField
        label={mode === 'transfer' ? 'From account' : 'Account'}
        value={accountId}
        onChange={(e) => setAccountId(e.target.value)}
        options={accountOptions}
        validation={errors.account !== undefined ? 'invalid' : 'default'}
        {...(errors.account !== undefined ? { error: errors.account } : {})}
      />

      {mode === 'transfer' && (
        <SelectField
          label="To account"
          value={toAccountId}
          onChange={(e) => setToAccountId(e.target.value)}
          options={accountOptions}
          validation={errors.toAccount !== undefined ? 'invalid' : 'default'}
          {...(errors.toAccount !== undefined ? { error: errors.toAccount } : {})}
        />
      )}

      <TextField
        label="Date"
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        validation={errors.date !== undefined ? 'invalid' : 'default'}
        {...(errors.date !== undefined ? { error: errors.date } : {})}
      />

      <TextField
        ref={amountRef}
        label="Amount"
        inputMode="decimal"
        prefix="$"
        placeholder="0.00"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        helper={
          mode === 'transfer'
            ? (phone ? undefined : 'Moved from the first account to the second.')
            : isSignedEntry(amountEntry)
              // Kept on a phone too: for an opening balance it is the only word on the sign.
              ? 'The balance as it stands — negative if the account is overdrawn.'
              : (phone ? undefined : 'Enter the amount without a sign. The type sets whether money comes in or goes out.')
        }
        validation={errors.amount !== undefined ? 'invalid' : 'default'}
        {...(errors.amount !== undefined ? { error: errors.amount } : {})}
      />

      {mode === 'single' && (
        <SelectField
          label="Type"
          value={kind}
          onChange={(e) => changeKind(e.target.value as SingleKind)}
          options={KIND_OPTIONS}
        />
      )}

      {/* An opening balance cannot carry a category (domain invariant), so the
          field is not offered for one rather than accepting a value the domain
          would have to reject. */}
      {categoryAllowed && (
        categories.length === 0
          ? (phone
            ? <Callout role="note">No categories yet. Add some in Settings.</Callout>
            : <Callout role="note" title="No categories yet">This will be saved uncategorized. You can create categories in Settings.</Callout>)
          : <SelectField
            label="Category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            options={[
              { value: '', label: 'Uncategorized' },
              ...categoryOptions(categoryId),
            ]}
            helper={phone ? undefined : 'Optional. Leave blank if you have not categorized this yet.'}
          />
      )}
      {categoryAllowed && (categories.length > 0 || splitMode) && (
        <div className="txn-form__splits">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              // A split transaction cannot also carry its own category.
              if (!splitMode) setCategoryId('');
              setSplitMode((value) => !value);
            }}
          >
            {splitMode ? 'Use one category' : 'Split transaction'}
          </Button>
          {splitMode && splitLines.map((line, index) => (
            <div className="txn-form__split-line" key={index}>
              <SelectField label={`Split ${index + 1} category`} value={line.categoryId} onChange={(e) => setSplitLines((lines) => lines.map((current, i) => i === index ? { ...current, categoryId: e.target.value } : current))} options={[{ value: '', label: 'Choose category' }, ...categoryOptions(line.categoryId)]} />
              <TextField label={`Split ${index + 1} amount`} inputMode="decimal" helper={index === 0 ? (phone ? 'Put a minus in front of a refund line.' : 'Enter amounts without a sign. Put a minus in front of a refund or reversal line.') : undefined} value={line.amount} onChange={(e) => setSplitLines((lines) => lines.map((current, i) => i === index ? { ...current, amount: e.target.value } : current))} />
              {splitLines.length > 1 && (phone
                ? <IconButton label={`Remove split ${index + 1}`} icon={X} onClick={() => setSplitLines((lines) => lines.filter((_, i) => i !== index))} />
                : <Button type="button" size="sm" aria-label={`Remove split ${index + 1}`} onClick={() => setSplitLines((lines) => lines.filter((_, i) => i !== index))}>Remove</Button>)}
            </div>
          ))}
          {splitMode && <Button type="button" size="sm" onClick={() => setSplitLines((lines) => [...lines, { categoryId: '', amount: '' }])}>Add split line</Button>}
        </div>
      )}

      {(() => {
        const statusField = (
          <SelectField
            label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as TransactionStatus)}
            options={[
              { value: 'cleared', label: 'Cleared' },
              { value: 'pending', label: 'Pending' },
            ]}
            helper={phone ? undefined : 'Pending transactions are left out of reports until they clear.'}
          />
        );
        // Phone: the helper moves behind an Info button beside the field.
        return phone
          ? <div className="meridian-with-info">{statusField}<InfoTip label="status">Pending transactions are left out of reports until they clear.</InfoTip></div>
          : statusField;
      })()}

      <TextArea
        label="Memo"
        rows={2}
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        helper={phone ? undefined : 'Optional; searchable.'}
      />

      {mode === 'single' && (
        <>
          <TextArea
            label="Note"
            rows={2}
            maxLength={MAX_NOTE_LENGTH}
            value={shownNote}
            onChange={(e) => setNote(e.target.value)}
            helper={phone ? undefined : 'Optional; kept apart from the memo and searchable.'}
          />
          <div className="txn-form__receipt">
            <span className="txn-form__receipt-label">Receipt photo</span>
            <ReceiptPhotoField value={shownReceipt} onChange={setReceipt} disabled={submitting} />
          </div>
        </>
      )}

      {submitError !== null && (
        <div ref={submitErrorRef} className="txn-form__error" role="alert" tabIndex={-1}>
          {submitError}
        </div>
      )}

      <div className="txn-form__actions">
        <Button
          type="submit"
          variant="primary"
          disabled={submitting}
          onClick={() => {
            addAnotherRef.current = false;
          }}
        >
          {submitting ? 'Saving…' : editing === undefined ? (phone ? 'Add' : 'Add transaction') : (phone ? 'Save' : 'Save changes')}
        </Button>
        {editing === undefined && (
          <Button
            type="submit"
            disabled={submitting}
            onClick={() => {
              addAnotherRef.current = true;
            }}
          >
            {phone ? 'Add another' : 'Save and add another'}
          </Button>
        )}
        {phone
          ? <IconButton label="Cancel" icon={X} onClick={onCancel} disabled={submitting} />
          : <Button type="button" onClick={onCancel} disabled={submitting}>Cancel</Button>}
        {editing?.kind === 'expense' && editing.splits.length === 0 && onMakeRepeating !== undefined && (
          <Button type="button" aria-haspopup="dialog" onClick={onMakeRepeating} disabled={submitting}>
            Make repeating
          </Button>
        )}
        {editing !== undefined && onDelete !== undefined && (phone
          ? <IconButton label="Delete" icon={Trash2} variant="destructive" onClick={onDelete} disabled={submitting} />
          : <Button type="button" variant="destructive" onClick={onDelete} disabled={submitting}>Delete</Button>)}
      </div>
    </form>
  );
}