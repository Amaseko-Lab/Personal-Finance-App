/**
 * Transaction details (Meridian phone redesign, "Transaction" board).
 *
 * A phone tap on a ledger row opens this sheet first: who, how much, when, and
 * whether it has settled, then a card with the category, the account, any
 * split lines, the Note and the receipt photo. For an unsplit income or
 * expense, the whole Category row is one button: it opens the category list
 * straight away, and a pick saves at once. "Add a note" opens a small sheet.
 * Edit opens the board's edit screen in place, in this same sheet; a split or
 * a transfer opens the full form on Transactions instead, which can edit it.
 * Every amount is the row's exact `Money`.
 */

import { useId, useState, type ReactElement } from 'react';
import { ChevronRight, Maximize2, Minimize2, Pencil, X } from 'lucide-react';
import { Button, Dialog, FitFigure, IconButton, InlineSheet, MoneyText } from '../../components/ui';
import { billTint } from '../recurring/UpcomingBills';
import type { Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';
import { MAX_NOTE_LENGTH, type TransactionAttachment } from '../../domain/ledger';
import { useReceiptPhotoUrl } from './ReceiptPhotoField';
import { initialOf } from '../format/initial';
import { isCategorizable } from './categorization-commands';
import { CategoryDot, CategorySheet } from './CategorySheet';
import { TransactionEditView } from './TransactionEditView';
import type { TransactionDraft } from './commands';
import './TransactionDetails.css';

export interface TransactionDetailsProps {
  readonly transaction: Transaction;
  /** The row's primary text: the payee (memo), the transfer route, or what the row is. */
  readonly name: string;
  readonly accountName: string;
  readonly categories: readonly Category[];
  /** Every account, for the in-place edit screen's account list. */
  readonly accounts?: readonly Account[];
  /** Opens the full form on Transactions: used for splits and transfers, and by "Split". */
  readonly onEdit: () => void;
  readonly onClose: () => void;
  /** Writes one category to this row; rejects with a message the sheet shows. */
  readonly onCategoryChange: (categoryId: string) => Promise<void>;
  /** Creates a category and returns its id; leave out to hide "New category". */
  readonly onCreateCategory?: (name: string) => Promise<string>;
  /** Saves only the separate Note (blank clears it). Leave out to hide "Add a note". */
  readonly onNoteChange?: (note: string) => Promise<void>;
  /** Saves the in-place edit. Leave out and Edit opens the full form for every row. */
  readonly onSave?: (draft: TransactionDraft) => Promise<void>;
  /** Deletes the row from the in-place edit; the page offers Undo and closes the sheet. */
  readonly onDelete?: () => Promise<void>;
  /** The entry's separate Note and receipt photo, when it has them. */
  readonly attachment?: TransactionAttachment;
}

function categoryLabel(t: Transaction, categories: readonly Category[]): string {
  if (t.kind === 'openingBalance') return 'Opening balance';
  if (t.transferId !== undefined) return 'Transfer';
  if (t.splits.length > 0) return `Split (${t.splits.length})`;
  if (t.categoryId === undefined) return 'Needs a category';
  return categories.find((c) => c.id === t.categoryId)?.name ?? t.categoryId;
}

/** "Sat, 14 Nov 2026", as on the board. The ledger keeps the day, not the time. */
export function detailsDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null) return iso;
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const weekday = day.toLocaleDateString('en-GB', { weekday: 'short' });
  const month = day.toLocaleDateString('en-GB', { month: 'short' });
  return `${weekday}, ${day.getDate()} ${month} ${day.getFullYear()}`;
}

type View = 'details' | 'edit';
type Sheet = 'category' | 'note' | null;

export function TransactionDetails({
  transaction: t,
  name,
  accountName,
  categories,
  accounts = [],
  onEdit,
  onClose,
  onCategoryChange,
  onCreateCategory,
  onNoteChange,
  onSave,
  onDelete,
  attachment,
}: TransactionDetailsProps): ReactElement {
  const titleId = useId();
  const editTitleId = useId();
  const photoUrl = useReceiptPhotoUrl(attachment?.receipt);
  const [photoLarge, setPhotoLarge] = useState(false);
  const [view, setView] = useState<View>('details');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const categorizable = isCategorizable(t);
  const editableHere = onSave !== undefined && onDelete !== undefined && categorizable;
  const nameOf = (id: string | undefined): string => categories.find((c) => c.id === id)?.name ?? id ?? 'No category';
  const income = t.kind === 'income';
  const note = attachment?.note;

  async function run(work: () => Promise<void>, done: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await work();
      setStatus(done);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function pickCategory(categoryId: string): Promise<void> {
    setSheet(null);
    if (categoryId === t.categoryId) return;
    await run(() => onCategoryChange(categoryId), `Category changed to ${nameOf(categoryId)}.`);
  }

  async function saveNote(): Promise<void> {
    if (onNoteChange === undefined) return;
    const next = noteText.trim();
    if (await run(() => onNoteChange(next), next === '' ? 'Note removed.' : 'Note saved.')) setSheet(null);
  }

  function edit(): void {
    setStatus(null);
    setError(null);
    if (editableHere) setView('edit');
    else onEdit();
  }

  // In the edit view, Escape and Android Back go back to the details, not out.
  const dismiss = view === 'edit' ? () => setView('details') : onClose;

  return (
    <Dialog open={true} labelledBy={view === 'edit' ? editTitleId : titleId} onDismiss={dismiss}
      dismissible={!busy && sheet === null && !editSheetOpen} className="meridian-dialog txn-details">
      {view === 'edit' && onSave !== undefined && onDelete !== undefined ? (
        <TransactionEditView transaction={t} name={name} attachment={attachment} accounts={accounts} categories={categories}
          titleId={editTitleId} onCreateCategory={onCreateCategory} onBusyChange={setEditSheetOpen}
          onBack={() => setView('details')}
          onSave={async (draft) => { await onSave(draft); setStatus('Changes saved.'); setView('details'); }}
          onDelete={onDelete} />
      ) : (
        <>
          <div className="txn-details__main" {...(sheet !== null ? { inert: true } : {})}>
            <div className="txn-details__head">
              <h2 id={titleId} className="txn-details__title">Transaction details</h2>
              <IconButton label="Close" icon={X} className="txn-details__close" onClick={onClose} disabled={busy} />
            </div>
            <div className="txn-details__body">
            <div className="txn-details__hero m-fit-box">
              <span className={`txn-details__avatar m-tint--${billTint(name)}`} aria-hidden="true">{initialOf(name)}</span>
              <p className="txn-details__name">{name}</p>
              <FitFigure value={t.amount} sign="signed" className="txn-details__amount">
                <MoneyText value={t.amount} sign="signed" quietCode={true} tone={t.transferId !== undefined ? 'muted' : income ? 'positive' : 'neutral'} testId="txn-details-amount" />
              </FitFigure>
              <p className="txn-details__when">
                <span>{detailsDate(String(t.date))}</span>
                <span className={t.status === 'pending' ? 'txn-details__status txn-details__status--pending' : 'txn-details__status'}>
                  {t.status === 'pending' ? 'Pending' : 'Settled'}
                </span>
              </p>
            </div>

            <dl className="txn-details__facts m-card">
              <div className="txn-details__fact">
                <dt>Category</dt>
                <dd>
                  {categorizable ? (
                    <button type="button" className="txn-details__pick m-press" aria-label={`Change category, now ${categoryLabel(t, categories)}`}
                      aria-haspopup="dialog" disabled={busy} onClick={() => { setStatus(null); setSheet('category'); }}>
                      <CategoryDot categoryId={t.categoryId} />
                      <span className="txn-details__value">{categoryLabel(t, categories)}</span>
                      <span className="txn-details__change-label">Change<ChevronRight size={16} aria-hidden="true" /></span>
                    </button>
                  ) : (
                    <span className="txn-details__value">{categoryLabel(t, categories)}</span>
                  )}
                </dd>
              </div>
              <div className="txn-details__fact">
                <dt>Account</dt>
                <dd><span className="txn-details__value">{accountName}</span></dd>
              </div>
              {t.splits.length > 0 && (
                <div className="txn-details__fact txn-details__fact--splits">
                  <dt>Split</dt>
                  <dd>
                    <ul className="txn-details__splits">
                      {t.splits.map((s, i) => (
                        <li key={`${s.categoryId}-${i}`}>
                          <span className="txn-details__value">{nameOf(s.categoryId)}</span>
                          <MoneyText value={s.amount} sign="auto" />
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
              {(note !== undefined || onNoteChange !== undefined) && (
                <div className="txn-details__fact">
                  <dt>Note</dt>
                  <dd>
                    {note !== undefined && <span className="txn-details__value txn-details__value--note">{note}</span>}
                    {onNoteChange !== undefined && (
                      <button type="button" className="txn-details__link m-press" aria-haspopup="dialog" disabled={busy}
                        onClick={() => { setNoteText(note ?? ''); setStatus(null); setSheet('note'); }}>
                        {note !== undefined ? 'Edit note' : 'Add a note'}
                      </button>
                    )}
                  </dd>
                </div>
              )}
              {photoUrl !== null && (
                <div className="txn-details__fact txn-details__fact--photo">
                  <dt>Receipt</dt>
                  <dd>
                    <img className={photoLarge ? 'txn-details__photo txn-details__photo--large' : 'txn-details__photo'} src={photoUrl} alt="Receipt photo" />
                    <Button size="sm" variant="ghost" className="txn-details__change" aria-pressed={photoLarge} onClick={() => setPhotoLarge((v) => !v)}>
                      {photoLarge ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
                      {photoLarge ? 'Smaller' : 'Show larger'}
                    </Button>
                  </dd>
                </div>
              )}
            </dl>

            {categorizable && (
              <div className="txn-details__more m-card">
                <button type="button" className="txn-details__row-link m-press" aria-label="Split across categories" disabled={busy} onClick={onEdit}>
                  <span className="txn-details__row-text">
                    <span className="txn-details__value">Split</span>
                    <span className="txn-details__hint">Across categories</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            )}

            {status !== null && <p role="status" className="txn-details__note">{status}</p>}
            {error !== null && sheet === null && <p role="alert" className="meridian-dialog__error">{error}</p>}
            </div>

            <div className="txn-details__actions">
              <Button variant="secondary" onClick={edit} disabled={busy}><Pencil size={18} aria-hidden="true" /> Edit</Button>
              <Button variant="primary" onClick={onClose} disabled={busy}>Done</Button>
            </div>
          </div>

          {sheet === 'category' && (
            <CategorySheet categories={categories} selectedId={t.categoryId} onPick={(id) => void pickCategory(id)}
              {...(onCreateCategory !== undefined ? { onCreate: onCreateCategory } : {})} onClose={() => setSheet(null)} />
          )}
          {sheet === 'note' && (
            <InlineSheet title={note !== undefined ? 'Edit note' : 'Add a note'} onClose={() => { if (!busy) { setSheet(null); setError(null); } }}>
              <form className="meridian-inline-sheet__form" onSubmit={(e) => { e.preventDefault(); void saveNote(); }}>
                <label className="txn-details__note-field">
                  <span className="txn-details__note-label">Note</span>
                  <textarea className="txn-details__textarea" rows={4} maxLength={MAX_NOTE_LENGTH} value={noteText}
                    placeholder="For example: shared with Sam" onChange={(e) => setNoteText(e.target.value)} />
                </label>
                {error !== null && <p role="alert" className="meridian-dialog__error">{error}</p>}
                <Button type="submit" variant="primary" fullWidth={true} disabled={busy}>Save note</Button>
              </form>
            </InlineSheet>
          )}
        </>
      )}
    </Dialog>
  );
}
