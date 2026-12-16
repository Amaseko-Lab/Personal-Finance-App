/**
 * Edit transaction, as on the Meridian board (TransactionEdit): opened in place
 * from Transaction details, inside the same sheet, for an unsplit income or
 * expense. Out or In with the amount on top, then Where, the category chips,
 * the account, the date, a Note and the receipt photo, with Delete transaction
 * and Save changes at the bottom. Back (or Android Back, or Escape) returns to
 * the details, asking first when something was changed.
 *
 * Splits and transfers keep the full form on Transactions, which can edit them.
 * The amount is a magnitude in the account's currency, parsed by
 * `Money.fromDecimalString`; Out or In gives the sign, as in the Add screen.
 */

import { useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { ArrowLeft, Calendar, Check, ChevronDown, PenLine, Store, Trash2, Wallet } from 'lucide-react';
import { Money } from '../../domain/money/money';
import type { Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';
import { MAX_NOTE_LENGTH, type ReceiptPhoto, type TransactionAttachment } from '../../domain/ledger';
import { Button, CategoryChip, ErrorNote, InlineSheet } from '../../components/ui';
import { ReceiptPhotoField } from './ReceiptPhotoField';
import { CategorySheet } from './CategorySheet';
import { acceptAmount, amountLabel, currencyDecimals } from './AddScreen';
import type { TransactionDraft } from './commands';
import './AddScreen.css';
import './TransactionEditView.css';

/** Category chips shown before "More…": the board shows five. */
const FIRST_CATEGORIES = 5;

export interface TransactionEditViewProps {
  readonly transaction: Transaction;
  /** The row's name, for the delete question ("Delete McDonald's?"). */
  readonly name: string;
  readonly attachment?: TransactionAttachment | undefined;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  /** The heading's id, so the dialog around this view is named "Edit transaction". */
  readonly titleId: string;
  readonly onBack: () => void;
  /** Saves the changes; rejects with a message the view shows. */
  readonly onSave: (draft: TransactionDraft) => Promise<void>;
  /** Deletes the entry (the page offers Undo); rejects with a message the view shows. */
  readonly onDelete: () => Promise<void>;
  readonly onCreateCategory?: ((name: string) => Promise<string>) | undefined;
  /** Called with true while a sheet (category, delete, discard) is open, so the caller can make the rest inert. */
  readonly onBusyChange?: ((busy: boolean) => void) | undefined;
}

type Sheet = 'category' | 'delete' | 'discard' | null;

export function TransactionEditView({
  transaction: t, name, attachment, accounts, categories, titleId, onBack, onSave, onDelete, onCreateCategory, onBusyChange,
}: TransactionEditViewProps): ReactElement {
  const startAmount = t.amount.abs().toDecimalString();
  const [kind, setKind] = useState<'expense' | 'income'>(t.kind === 'income' ? 'income' : 'expense');
  const [amount, setAmount] = useState(startAmount);
  const [memo, setMemo] = useState(t.memo ?? '');
  const [categoryId, setCategoryId] = useState(t.categoryId ?? '');
  const [accountId, setAccountId] = useState(t.accountId);
  const [date, setDate] = useState(String(t.date));
  const [note, setNote] = useState(attachment?.note ?? '');
  const [receipt, setReceipt] = useState<ReceiptPhoto | null>(attachment?.receipt ?? null);
  // What was stored when the fields were last filled from it. The Note and photo are read
  // apart from the row and can arrive after this view opens: an untouched field follows
  // them, and only a field the person changed is written, so a late read never clears one.
  const [base, setBase] = useState({ note: attachment?.note ?? '', receipt: attachment?.receipt ?? null });
  useEffect(() => {
    const next = { note: attachment?.note ?? '', receipt: attachment?.receipt ?? null };
    if (next.note === base.note && next.receipt === base.receipt) return;
    if (note === base.note) setNote(next.note);
    if (receipt === base.receipt) setReceipt(next.receipt);
    setBase(next);
  }, [attachment]);
  const [sheet, setSheetState] = useState<Sheet>(null);
  const [saving, setSaving] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setSheet = (next: Sheet): void => { setSheetState(next); onBusyChange?.(next !== null); };
  const usable = accounts.filter((a) => !a.archived || a.id === t.accountId);
  const account = usable.find((a) => a.id === accountId) ?? usable[0];
  const currency = account?.currency ?? t.amount.currency;
  const decimals = currencyDecimals(currency);
  const live = categories.filter((c) => !c.archived || c.id === t.categoryId);
  const first = live.slice(0, FIRST_CATEGORIES);
  const chips = categoryId !== '' && !first.some((c) => c.id === categoryId) ? [...first, ...live.filter((c) => c.id === categoryId)] : first;
  const dirty = kind !== (t.kind === 'income' ? 'income' : 'expense') || amount !== startAmount || memo !== (t.memo ?? '')
    || categoryId !== (t.categoryId ?? '') || accountId !== t.accountId || date !== String(t.date)
    || note !== base.note || receipt !== base.receipt;

  function back(): void {
    if (dirty && !saving) setSheet('discard');
    else onBack();
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (account === undefined) return;
    const text = amount.replace(/\.$/, '');
    const magnitude = text === '' ? null : Money.fromDecimalString(text, account.currency);
    const badAmount = magnitude === null || magnitude.isZero();
    const badDate = !/^\d{4}-\d{2}-\d{2}$/.test(date);
    setAmountError(badAmount ? 'Enter an amount.' : null);
    setDateError(badDate ? 'Choose a date.' : null);
    if (badAmount || badDate || magnitude === null) return;
    const where = memo.trim();
    const extra = note.trim();
    setSaving(true);
    setError(null);
    try {
      await onSave({
        accountId: account.id,
        date,
        amount: kind === 'expense' ? magnitude.negated() : magnitude,
        kind,
        status: t.status,
        ...(categoryId !== '' ? { categoryId } : {}),
        ...(where !== '' ? { memo: where } : {}),
        // Only what was changed is written; a field left out keeps what is stored.
        attachment: {
          ...(note !== base.note ? { note: extra === '' ? null : extra } : {}),
          ...(receipt !== base.receipt ? { receipt } : {}),
        },
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setSaving(false);
    }
  }

  async function remove(): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      await onDelete();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setSaving(false);
      setSheet(null);
    }
  }

  return (
    <>
      <form className="txn-edit" aria-labelledby={titleId} onSubmit={(e) => void submit(e)} noValidate={true}
        {...(sheet !== null ? { inert: true } : {})}>
        <header className="txn-edit__top">
          <button type="button" className="add-flow__round m-press" aria-label="Back" onClick={back} disabled={saving}>
            <ArrowLeft size={22} aria-hidden={true} />
          </button>
          <h2 id={titleId} className="txn-edit__title" tabIndex={-1}>Edit transaction</h2>
          <span aria-hidden="true" />
        </header>

        <div className="txn-edit__body">
          <div className="txn-edit__money">
            <div className="add-flow__switch" role="radiogroup" aria-label="Money out or in">
              {(['expense', 'income'] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} className="add-flow__segment" data-mode={k}
                  onClick={() => setKind(k)}>
                  {k === 'expense' ? '− Out' : '+ In'}
                </button>
              ))}
            </div>
            <label className="txn-edit__amount">
              <span className="txn-edit__currency">{currency}</span>
              <input className="txn-edit__amount-input" aria-label={`Amount in ${currency}`} inputMode="decimal" autoComplete="off"
                placeholder="0" value={amount} aria-invalid={amountError !== null || undefined}
                onChange={(e) => { const next = acceptAmount(e.target.value, decimals); if (next !== null) { setAmount(next); setAmountError(null); } }}
                onBlur={() => { if (amount !== '' && amount !== '.') setAmount(amountLabel(amount, decimals).replace(/,/g, '')); }} />
            </label>
            {amountError !== null && <p className="add-flow__error" role="alert">{amountError}</p>}
          </div>

          <label className="add-flow__field">
            <span className="add-flow__label">Where</span>
            <span className="add-flow__row">
              <Store size={20} aria-hidden={true} />
              <input className="add-flow__input" value={memo} placeholder="Shop or person" autoComplete="off" onChange={(e) => setMemo(e.target.value)} />
            </span>
          </label>

          <div className="add-flow__field">
            <span id={`${titleId}-cat`} className="add-flow__label">Category</span>
            <div className="add-flow__chips" role="group" aria-labelledby={`${titleId}-cat`}>
              {chips.map((c) => (
                <button key={c.id} type="button" className="add-flow__chip m-press" aria-pressed={c.id === categoryId}
                  onClick={() => setCategoryId((current) => (current === c.id ? '' : c.id))}>
                  {c.id === categoryId && <Check size={16} strokeWidth={2.6} aria-hidden={true} />}
                  <CategoryChip categoryId={c.id} name={c.name} />
                </button>
              ))}
              {(live.length > FIRST_CATEGORIES || onCreateCategory !== undefined) && (
                <button type="button" className="add-flow__chip add-flow__chip--quiet m-press" aria-haspopup="dialog"
                  onClick={() => setSheet('category')}>More…</button>
              )}
            </div>
          </div>

          <div className="add-flow__field">
            <span id={`${titleId}-acct`} className="add-flow__label">Account</span>
            <span className="add-flow__row">
              <Wallet size={20} aria-hidden={true} />
              <select className="add-flow__select" aria-labelledby={`${titleId}-acct`} value={account?.id ?? ''}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  const next = usable.find((a) => a.id === e.target.value)?.currency ?? currency;
                  setAmount((current) => acceptAmount(current, currencyDecimals(next)) ?? '');
                }}>
                {usable.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <ChevronDown size={20} className="add-flow__chev" aria-hidden={true} />
            </span>
          </div>

          <label className="add-flow__field">
            <span className="add-flow__label">Date</span>
            <span className="add-flow__row">
              <Calendar size={20} aria-hidden={true} />
              <input className="add-flow__input" type="date" value={date} aria-invalid={dateError !== null || undefined}
                onChange={(e) => { setDate(e.target.value); setDateError(null); }} />
            </span>
            {dateError !== null && <span className="add-flow__error" role="alert">{dateError}</span>}
          </label>

          <label className="add-flow__field">
            <span className="add-flow__label">Note</span>
            <span className="add-flow__row">
              <PenLine size={20} aria-hidden={true} />
              <input className="add-flow__input" value={note} placeholder="Optional" autoComplete="off" maxLength={MAX_NOTE_LENGTH}
                onChange={(e) => setNote(e.target.value)} />
            </span>
          </label>

          <div className="add-flow__field">
            <span className="add-flow__label" aria-hidden="true">Receipt</span>
            <ReceiptPhotoField value={receipt} onChange={setReceipt} disabled={saving} />
          </div>

          {error !== null && <ErrorNote title="That didn't save" detail={error} />}

          <button type="button" className="txn-edit__delete m-press" disabled={saving} aria-haspopup="dialog" onClick={() => setSheet('delete')}>
            <Trash2 size={18} aria-hidden={true} /> Delete transaction
          </button>
        </div>

        <div className="add-flow__foot add-flow__foot--line txn-edit__foot">
          <button type="submit" className="add-flow__primary m-press" disabled={saving}>
            <Check size={20} strokeWidth={2.4} aria-hidden={true} />Save changes
          </button>
        </div>
      </form>

      {sheet === 'category' && (
        <CategorySheet categories={categories} selectedId={categoryId === '' ? undefined : categoryId}
          onPick={(id) => { setCategoryId(id); setSheet(null); }}
          {...(onCreateCategory !== undefined ? { onCreate: onCreateCategory } : {})}
          onClose={() => setSheet(null)} />
      )}
      {sheet === 'delete' && (
        <InlineSheet title={`Delete ${name}?`} onClose={() => { if (!saving) setSheet(null); }}>
          <p className="txn-edit__sheet-text">
            {`${t.amount.currency} ${amountLabel(t.amount.abs().toDecimalString(), currencyDecimals(t.amount.currency))} will come off your ${t.kind === 'income' ? 'income' : 'spending'}. You can undo for a few seconds after.`}
          </p>
          <div className="txn-edit__sheet-actions">
            <Button variant="secondary" disabled={saving} onClick={() => setSheet(null)}>Keep it</Button>
            <Button variant="destructive" disabled={saving} onClick={() => void remove()}>Delete</Button>
          </div>
        </InlineSheet>
      )}
      {sheet === 'discard' && (
        <InlineSheet title="Discard your changes?" onClose={() => setSheet(null)}>
          <p className="txn-edit__sheet-text">What you changed has not been saved.</p>
          <div className="txn-edit__sheet-actions">
            <Button variant="secondary" onClick={() => setSheet(null)}>Keep editing</Button>
            <Button variant="destructive" onClick={() => { setSheet(null); onBack(); }}>Discard</Button>
          </div>
        </InlineSheet>
      )}
    </>
  );
}
