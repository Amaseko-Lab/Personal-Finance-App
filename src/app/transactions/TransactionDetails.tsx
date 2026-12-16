/**
 * Transaction details (Meridian phone redesign, "Transaction details" board).
 *
 * A phone tap on a ledger row opens this sheet first: who, how much, when, and
 * whether it has cleared, then a card with the category (changeable in place
 * for an unsplit income or expense), the account, and any split lines. Edit
 * opens the full form; Done closes. Every amount is the row's exact `Money`.
 */

import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { Maximize2, Minimize2, Pencil, X } from 'lucide-react';
import { Button, Dialog, FitFigure, IconButton, MoneyText, SelectField } from '../../components/ui';
import { billTint } from '../recurring/UpcomingBills';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';
import type { TransactionAttachment } from '../../domain/ledger';
import { useReceiptPhotoUrl } from './ReceiptPhotoField';
import { formatDate } from '../format/dates';
import { initialOf } from '../format/initial';
import { isCategorizable } from './categorization-commands';
import './TransactionDetails.css';

export interface TransactionDetailsProps {
  readonly transaction: Transaction;
  /** The row's primary text: the payee (memo), the transfer route, or what the row is. */
  readonly name: string;
  readonly accountName: string;
  readonly categories: readonly Category[];
  readonly onEdit: () => void;
  readonly onClose: () => void;
  /** Writes one category to this row; rejects with a message the sheet shows. */
  readonly onCategoryChange: (categoryId: string) => Promise<void>;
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

export function TransactionDetails({
  transaction: t,
  name,
  accountName,
  categories,
  onEdit,
  onClose,
  onCategoryChange,
  attachment,
}: TransactionDetailsProps): ReactElement {
  const titleId = useId();
  const photoUrl = useReceiptPhotoUrl(attachment?.receipt);
  const [photoLarge, setPhotoLarge] = useState(false);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  // After a saved change the select is replaced by Change again; focus follows, so keyboard users keep their place.
  const refocusChange = useRef(false);
  useEffect(() => {
    if (!changing && refocusChange.current) {
      refocusChange.current = false;
      changeRef.current?.focus();
    }
  }, [changing]);
  const categorizable = isCategorizable(t);
  const nameOf = (id: string | undefined): string => categories.find((c) => c.id === id)?.name ?? id ?? 'No category';
  const options = [
    ...(t.categoryId === undefined ? [{ value: '', label: 'Choose a category', disabled: true }] : []),
    ...categories
      .filter((c) => !c.archived || c.id === t.categoryId)
      .map((c) => ({ value: c.id, label: c.archived ? `${c.name} (archived)` : c.name })),
  ];
  const income = t.kind === 'income';

  async function change(categoryId: string): Promise<void> {
    if (categoryId === '' || categoryId === t.categoryId) return;
    setBusy(true);
    setError(null);
    try {
      await onCategoryChange(categoryId);
      refocusChange.current = true;
      setChanging(false);
      setStatus(`Category changed to ${nameOf(categoryId)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={true} labelledBy={titleId} onDismiss={onClose} dismissible={!busy} className="meridian-dialog txn-details">
      <div className="txn-details__head">
        <h2 id={titleId} className="txn-details__title">Transaction details</h2>
        <IconButton label="Close" icon={X} className="txn-details__close" onClick={onClose} disabled={busy} />
      </div>
      <div className="txn-details__hero m-fit-box">
        <span className={`txn-details__avatar m-tint--${billTint(name)}`} aria-hidden="true">{initialOf(name)}</span>
        <p className="txn-details__name">{name}</p>
        <FitFigure value={t.amount} sign="signed" className="txn-details__amount">
          <MoneyText value={t.amount} sign="signed" quietCode={true} tone={t.transferId !== undefined ? 'muted' : income ? 'positive' : 'neutral'} testId="txn-details-amount" />
        </FitFigure>
        <p className="txn-details__when">
          <span>{formatDate(String(t.date))}</span>
          <span className={t.status === 'pending' ? 'txn-details__status txn-details__status--pending' : 'txn-details__status'}>
            {t.status === 'pending' ? 'Pending' : 'Cleared'}
          </span>
        </p>
      </div>

      <dl className="txn-details__facts m-card">
        <div className="txn-details__fact">
          <dt>Category</dt>
          <dd>
            {changing && categorizable
              ? <SelectField ref={selectRef} label="Choose a category" options={options} value={t.categoryId ?? ''} disabled={busy}
                  onChange={(e) => void change(e.currentTarget.value)} />
              : <span className="txn-details__value">{categoryLabel(t, categories)}</span>}
            {categorizable && !changing && (
              <Button ref={changeRef} size="sm" variant="ghost" className="txn-details__change" aria-label="Change category"
                onClick={() => { setChanging(true); setStatus(null); requestAnimationFrame(() => selectRef.current?.focus()); }}>
                Change
              </Button>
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
        {attachment?.note !== undefined && (
          <div className="txn-details__fact">
            <dt>Note</dt>
            <dd><span className="txn-details__value txn-details__value--note">{attachment.note}</span></dd>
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

      {status !== null && <p role="status" className="txn-details__note">{status}</p>}
      {error !== null && <p role="alert" className="meridian-dialog__error">{error}</p>}

      <div className="txn-details__actions">
        <Button variant="secondary" onClick={onEdit} disabled={busy}><Pencil size={18} aria-hidden="true" /> Edit</Button>
        <Button variant="primary" onClick={onClose} disabled={busy}>Done</Button>
      </div>
    </Dialog>
  );
}
