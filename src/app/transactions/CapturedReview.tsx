/**
 * One captured purchase to confirm, as on the Meridian board (Confirm, and
 * ConfirmUnreadable for an alert Meridian could not read; redesigned by the
 * owner on 2026-12-20).
 *
 * Top to bottom: a "Couldn't read this alert" card when the alert had no
 * amount (with what it said); the purchase card, where the merchant, amount
 * and date are typed in place, with "All filled in" or what is left to check;
 * "Already recorded?" when the ledger may hold it already; Category and Paid
 * from as rows of chips, each with where Meridian's pick came from and a box
 * that teaches Meridian for next time; Type (and Status for a card
 * authorisation), kept from the earlier screen; a note; and the original
 * alert, folded away. The foot is a bin (not a purchase) and Confirm, which
 * says what is still missing until merchant, amount, account and category are
 * filled in.
 *
 * Money: the amount is a magnitude typed or read as text and parsed by
 * `Money.fromDecimalString` in the chosen account's currency when confirmed;
 * an alert in another currency than the account leaves it for the person.
 */

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Check, ChevronDown, Pencil, Plus, Trash2, TriangleAlert, X } from 'lucide-react';
import { alertAccountName, type CapturedPurchase } from '../../capture/alerts';
import type { Category } from '../../domain/categorization/category';
import type { Account } from '../../domain/ledger/account';
import type { Transaction, TransactionStatus } from '../../domain/ledger/transaction';
import { MAX_NOTE_LENGTH } from '../../domain/ledger';
import { Money } from '../../domain/money/money';
import { Checkbox, IconButton } from '../../components/ui';
import { initialOf } from '../format/initial';
import { billTint } from '../recurring/UpcomingBills';
import { CategoryDot } from './CategorySheet';
import type { CategorySuggestion } from './receipt-commands';
import type { ReceiptReviewValues } from './ReceiptReviewForm';
import './CapturedReview.css';

export const SOURCE_NAME = { dbs: 'DBS', mari: 'MariBank', wallet: 'Google Wallet' } as const;

/** Where the pre-filled account came from. */
export type AccountGuess =
  | { readonly kind: 'card'; readonly accountId: string }
  | { readonly kind: 'guess'; readonly accountId: string; readonly reason: string }
  | { readonly kind: 'none' };

export interface ReviewLearn {
  /** Make a rule: this merchant always gets this category. */
  readonly rule: boolean;
  /** Remember which account this card (or bank account number) is. */
  readonly card: boolean;
}

export interface CapturedReviewProps {
  readonly purchase: CapturedPurchase;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly suggestion: CategorySuggestion | undefined;
  readonly account: AccountGuess;
  /** "1 of 3" in a run through every purchase; null for a single one. */
  readonly counter: { readonly index: number; readonly total: number } | null;
  readonly busy: boolean;
  /** Transactions already in the ledger that may be this purchase. */
  readonly findDuplicates: (accountId: string, date: string, amount: Money) => Promise<readonly Transaction[]>;
  readonly onConfirm: (values: ReceiptReviewValues, learn: ReviewLearn) => void;
  readonly onSkipDuplicate: () => void;
  readonly onNotPurchase: () => void;
  readonly onClose: () => void;
  readonly onCreateCategory?: ((name: string) => Promise<string>) | undefined;
  /** A line above the buttons, e.g. what the last action did, with its Undo. */
  readonly notice?: ReactNode;
}

type Field = 'direction' | 'merchant' | 'amount' | 'date' | 'account' | 'category' | 'status';
/** Money out is a payment; money in is money someone sent you. */
type Direction = 'out' | 'in';

/** "Sun, 11 Oct 2026" from YYYY-MM-DD. */
function dayText(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null) return iso;
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${day.toLocaleDateString('en-GB', { weekday: 'short' })}, ${day.getDate()} ${day.toLocaleDateString('en-GB', { month: 'short' })} ${day.getFullYear()}`;
}

function timeOf(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** A valid magnitude in this currency, or null. */
function magnitudeOf(text: string, currency: string): Money | null {
  const raw = text.trim().replace(/^\+/, '').replace(/,/g, '');
  if (raw === '') return null;
  try {
    const parsed = Money.fromDecimalString(raw, currency).abs();
    return parsed.isZero() ? null : parsed;
  } catch {
    return null;
  }
}

/** A row of chips that work as one choice: arrows move along, the picked one is the tab stop. */
function Chips<T extends string>({ label, options, selected, disabled, wrap, onPick, children }: {
  readonly label: string;
  readonly options: readonly { readonly id: T; readonly label: string; readonly lead?: ReactNode }[];
  readonly selected: T | '';
  readonly disabled: boolean;
  readonly wrap: boolean;
  readonly onPick: (id: T) => void;
  readonly children?: ReactNode;
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  // The picked chip is scrolled into view, so a long row of categories shows it.
  useEffect(() => {
    const on = ref.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (on !== null && on !== undefined && typeof on.scrollIntoView === 'function') on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  const focusable = options.some((o) => o.id === selected) ? selected : options[0]?.id;
  function move(event: KeyboardEvent, index: number): void {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 || options.length === 0) return;
    event.preventDefault();
    const next = options[(index + step + options.length) % options.length]!;
    onPick(next.id);
    ref.current?.querySelectorAll<HTMLElement>('[role="radio"]')[(index + step + options.length) % options.length]?.focus();
  }
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={wrap ? 'capture-review__chips capture-review__chips--wrap' : 'capture-review__chips'}>
      {options.map((o, i) => {
        const on = o.id === selected;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} tabIndex={o.id === focusable ? 0 : -1} disabled={disabled}
            className={on ? 'capture-review__chip capture-review__chip--on' : 'capture-review__chip'}
            onClick={() => onPick(o.id)} onKeyDown={(e) => move(e, i)}>
            {on && o.lead === undefined && <Check size={16} strokeWidth={2.6} aria-hidden="true" className="capture-review__chip-check" />}
            {o.lead}
            {o.label}
          </button>
        );
      })}
      {children}
    </div>
  );
}

export function CapturedReview({
  purchase, accounts, categories, suggestion, account: guess, counter, busy, findDuplicates,
  onConfirm, onSkipDuplicate, onNotPurchase, onClose, onCreateCategory, notice,
}: CapturedReviewProps): ReactElement {
  const titleId = useId();
  const catHeadId = useId();
  const accHeadId = useId();
  const typeHeadId = useId();
  const statusHeadId = useId();
  const rawId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Each purchase starts with focus on its title, so a screen reader hears which one this is.
  useEffect(() => { titleRef.current?.focus(); }, [purchase]);
  const parsed = purchase.parsed;
  const sources = [...new Set(purchase.alerts.map((a) => SOURCE_NAME[a.source]))].join(' and ');
  const active = accounts.filter((a) => !a.archived);
  const authorisation = parsed?.kind === 'authorisation';
  /** The card or bank account the alert names, e.g. "card ending 1702". */
  const paidWith = alertAccountName(parsed);

  const [direction, setDirection] = useState<Direction>(parsed?.direction ?? 'out');
  const incoming = direction === 'in';
  const [memo, setMemo] = useState(parsed?.merchant ?? '');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState(guess.kind !== 'none' && active.some((a) => a.id === guess.accountId) ? guess.accountId : '');
  const account = active.find((a) => a.id === accountId);
  const mismatch = parsed?.currency !== undefined && account !== undefined && parsed.currency !== account.currency;
  const [amount, setAmount] = useState(parsed?.total ?? '');
  const [date, setDate] = useState(String(purchase.date));
  const [categoryId, setCategoryId] = useState(suggestion?.categoryId ?? '');
  const [status, setStatus] = useState<TransactionStatus>(authorisation ? 'pending' : 'cleared');
  const [touched, setTouched] = useState<ReadonlySet<Field>>(new Set());
  const [learnRule, setLearnRule] = useState(false);
  const [learnCard, setLearnCard] = useState(true);
  const [matches, setMatches] = useState<readonly Transaction[]>([]);
  const [rawOpen, setRawOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newError, setNewError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // An account in another currency than the alert: the amount read from the alert does not apply.
  const amountText = mismatch && !touched.has('amount') ? '' : amount;
  const currency = account?.currency ?? parsed?.currency ?? active[0]?.currency ?? 'SGD';
  const magnitude = magnitudeOf(amountText, currency);

  useEffect(() => {
    let live = true;
    if (account === undefined || magnitude === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { setMatches([]); return undefined; }
    findDuplicates(account.id, date, incoming ? magnitude : magnitude.negated()).then((found) => { if (live) setMatches(found); }, () => { if (live) setMatches([]); });
    return () => { live = false; };
  }, [account?.id, date, magnitude?.toDecimalString(), currency, incoming]);

  const change = (field: Field): void => setTouched((current) => new Set(current).add(field));
  const shownCategories = categories.filter((c) => !c.archived || c.id === categoryId);
  const category = categories.find((c) => c.id === categoryId);
  const categoryName = category?.name ?? '';

  // What is still needed before Confirm, in the board's order of the purchase card.
  const need: string[] = [];
  if (memo.trim() === '') need.push(incoming ? 'sender' : 'merchant');
  if (magnitude === null) need.push('amount');
  if (account === undefined) need.push('account');
  if (categoryId === '' || category === undefined) need.push('category');
  const accountGuessed = guess.kind === 'guess' && account !== undefined && !touched.has('account');
  const directionUnsure = parsed === undefined && !touched.has('direction');
  const unsure = need.length + (accountGuessed ? 1 : 0) + (directionUnsure ? 1 : 0);
  const pill = unsure === 0 ? null : need.length > 1 ? `Fill in ${need.length} things` : `Check ${unsure} ${unsure === 1 ? 'thing' : 'things'} below`;

  // "Couldn't read" shows while what the alert should have held is still empty.
  const unread = parsed === undefined && (memo.trim() === '' || magnitude === null);
  const amountUnread = parsed !== undefined && parsed.total === undefined && magnitude === null;
  const rawText = purchase.alerts.map((a) => [a.title, a.text].filter(Boolean).join('\n')).join('\n\n');

  const catSource = touched.has('category') ? 'Changed by you'
    : suggestion !== undefined && categoryId === suggestion.categoryId ? `Your rule: payee contains "${suggestion.rulePattern}"`
    : 'Pick one';
  const catCalm = catSource !== 'Pick one';
  const accSource = touched.has('account') ? 'Changed by you'
    : account === undefined ? 'Not in the alert, pick one'
    : guess.kind === 'card' ? `Usual for ${paidWith ?? 'this card'}`
    : guess.kind === 'guess' ? `Best guess: ${guess.reason}. Check it.`
    : 'Pick one';
  const accCalm = touched.has('account') || guess.kind === 'card' && account !== undefined;
  const typeSource = touched.has('direction') ? 'Changed by you'
    : parsed !== undefined ? `The ${sources} alert is ${parsed.direction === 'in' ? 'money in' : 'a payment'}`
    : 'Not in the alert. Pick Money in for money someone sent you.';
  const statusSource = touched.has('status') ? 'Changed by you'
    : `${sources} asked you to approve this, so it stays Pending until it goes through`;

  const name = memo.trim() !== '' ? memo.trim() : '?';
  const showRule = categoryId !== '' && memo.trim() !== '' && !(suggestion !== undefined && suggestion.categoryId === categoryId);
  const showCard = paidWith !== undefined && account !== undefined && !(guess.kind === 'card' && guess.accountId === account.id);

  async function addCategory(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = newName.trim();
    if (trimmed === '') { setNewError('Enter a name for the category.'); return; }
    const clash = categories.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    if (clash !== undefined) { setNewError(`You already have a category called ${clash.name}.`); return; }
    if (onCreateCategory === undefined) return;
    setCreating(true);
    try {
      const id = await onCreateCategory(trimmed);
      setCategoryId(id); change('category');
      setAdding(false); setNewName(''); setNewError(null);
    } catch (caught) {
      setNewError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setCreating(false);
    }
  }

  function confirm(): void {
    if (account === undefined || magnitude === null || need.length > 0) return;
    onConfirm({
      accountId: account.id, date, amount: incoming ? magnitude : magnitude.negated(), kind: incoming ? 'income' : 'expense',
      status, categoryId, memo: memo.trim(), ...(note.trim() !== '' ? { note: note.trim() } : {}),
    },
      { rule: showRule && learnRule, card: showCard && learnCard });
  }

  const duplicate = matches[0];
  const duplicateAccount = accounts.find((a) => a.id === duplicate?.accountId)?.name;
  const needLabel = need.length === 1 ? `Add the ${need[0]} to confirm` : `Fill in ${need.length} things to confirm`;

  return (
    <section className="capture-review" aria-labelledby={titleId}>
      <header className="capture-review__top">
        <IconButton label="Close" icon={X} disabled={busy} onClick={onClose} />
        <h3 id={titleId} ref={titleRef} className="capture-review__title" tabIndex={-1}>
          To confirm{counter !== null && <span className="meridian-visually-hidden"> {counter.index + 1} of {counter.total}</span>}
        </h3>
        <span className="capture-review__count" aria-hidden="true">{counter !== null ? `${counter.index + 1} of ${counter.total}` : ''}</span>
      </header>
      {counter !== null && counter.total > 1 && (
        <div className="capture-review__progress" aria-hidden="true">
          {Array.from({ length: counter.total }, (_, i) => <span key={i} data-done={i < counter.index || undefined} data-now={i === counter.index || undefined} />)}
        </div>
      )}

      <div className="capture-review__body">
        {(unread || amountUnread) && (
          <section role="alert" className="capture-review__fail">
            <TriangleAlert size={22} aria-hidden="true" className="capture-review__fail-icon" />
            <span className="capture-review__fail-body">
              <span className="capture-review__fail-title">{unread ? 'Couldn’t read this alert' : 'Couldn’t read the amount'}</span>
              <span className="capture-review__fail-text">
                {unread
                  ? `Meridian found no amount or shop in it. Fill in what you know, or tap the bin if it isn’t ${incoming ? 'money in' : 'a purchase'}.`
                  : `The alert didn’t show the amount. Type it, or tap the bin if it isn’t ${incoming ? 'money in' : 'a purchase'}.`}
              </span>
              <span className="capture-review__fail-raw">{rawText}</span>
            </span>
          </section>
        )}

        <section aria-label={incoming ? 'Money in' : 'Purchase'} className="capture-review__card">
          <div className="capture-review__card-top">
            <span aria-hidden="true" className={memo.trim() === '' ? 'capture-review__avatar capture-review__avatar--unknown' : `capture-review__avatar m-tint--${billTint(name)}`}>
              {memo.trim() === '' ? '?' : initialOf(name)}
            </span>
            <label className="capture-review__field">
              <span className="capture-review__field-label">{incoming ? 'From' : 'Merchant'}</span>
              <input className="capture-review__input capture-review__input--merchant" data-empty={memo.trim() === '' || undefined}
                value={memo} placeholder={incoming ? 'Who?' : 'Where?'} disabled={busy} maxLength={120}
                onChange={(e) => { setMemo(e.target.value); change('merchant'); }} />
            </label>
            <label className="capture-review__field capture-review__field--amount">
              <span className="capture-review__field-label">{magnitude === null && !mismatch && parsed?.currency !== undefined ? parsed.currency : currency}</span>
              <input className="capture-review__input capture-review__input--amount" data-empty={magnitude === null || undefined}
                inputMode="decimal" value={amountText} placeholder="?" disabled={busy} aria-label={`Amount in ${currency}`}
                aria-invalid={magnitude === null && amountText.trim() !== '' ? true : undefined}
                onChange={(e) => { setAmount(e.target.value.replace(/[^\d.,]/g, '')); change('amount'); }} />
            </label>
          </div>
          {mismatch && !touched.has('amount') && (
            <p className="capture-review__card-note">The alert is in {parsed?.currency}. Type what {account?.name} was charged in {account?.currency}.</p>
          )}
          <div className="capture-review__card-foot">
            <label className="capture-review__when">
              <span>When</span>
              <input type="date" className="capture-review__input capture-review__input--date" value={date} disabled={busy}
                aria-label={`Date, ${dayText(date)}`} onChange={(e) => { if (e.target.value !== '') { setDate(e.target.value); change('date'); } }} />
              {!touched.has('date') && <span className="capture-review__time">{timeOf(purchase.postedAt)}</span>}
            </label>
            {pill === null
              ? <span className="capture-review__pill capture-review__pill--ok"><Check size={14} strokeWidth={2.6} aria-hidden="true" />All filled in</span>
              : <span className="capture-review__pill capture-review__pill--check">{pill}</span>}
          </div>
        </section>

        {duplicate !== undefined && (
          <section className="capture-review__dup" aria-label="Already recorded?">
            <span className="capture-review__dup-body">
              <span className="capture-review__dup-title">Already recorded?</span>
              <span className="capture-review__dup-text">
                {duplicateAccount ?? 'This account'} already has {duplicate.amount.currency} {duplicate.amount.abs().toDecimalString()} on {dayText(String(duplicate.date))}
                {duplicate.memo !== undefined && duplicate.memo.trim() !== '' ? ` (${duplicate.memo})` : ''}.
              </span>
            </span>
            <button type="button" className="capture-review__dup-skip m-press" disabled={busy} onClick={onSkipDuplicate}
              aria-label="Skip it, it is already recorded">Skip it</button>
          </section>
        )}

        <section className="capture-review__group" aria-labelledby={catHeadId}>
          <div className="capture-review__group-head">
            <h4 id={catHeadId} className="capture-review__group-title">Category</h4>
            <span className={catCalm ? 'capture-review__group-src' : 'capture-review__group-src capture-review__group-src--check'}>{catSource}</span>
          </div>
          <Chips label="Category" selected={categoryId} disabled={busy} wrap={false}
            options={shownCategories.map((c) => ({ id: c.id, label: c.archived ? `${c.name} (archived)` : c.name, lead: <CategoryDot categoryId={c.id} /> }))}
            onPick={(id) => { setCategoryId(id); change('category'); }}>
            {onCreateCategory !== undefined && (
              <button type="button" className="capture-review__chip capture-review__chip--new" disabled={busy} aria-label="New category"
                aria-expanded={adding} onClick={() => { setAdding(true); setNewName(''); setNewError(null); }}>
                <Plus size={16} aria-hidden="true" />New
              </button>
            )}
          </Chips>
          {adding && (
            <form className="capture-review__new" onSubmit={(e) => void addCategory(e)} noValidate={true}>
              <label className="capture-review__new-field">
                <span className="meridian-visually-hidden">New category name</span>
                <input className="capture-review__new-input" value={newName} placeholder="New category, e.g. Pets" autoFocus={true} disabled={creating}
                  maxLength={60} aria-invalid={newError !== null ? true : undefined}
                  onChange={(e) => { setNewName(e.target.value); setNewError(null); }} />
              </label>
              <button type="submit" className="capture-review__new-add m-press" disabled={creating}>Add</button>
              <IconButton label="Cancel new category" icon={X} disabled={creating} onClick={() => { setAdding(false); setNewError(null); }} />
              {newError !== null && <p role="alert" className="capture-review__new-error">{newError}</p>}
            </form>
          )}
          {showRule && (
            <div className="capture-review__learn">
              <Checkbox label={`Always use ${categoryName} for ${memo.trim()}`}
                checked={learnRule} disabled={busy} onChange={(e) => setLearnRule(e.target.checked)} />
            </div>
          )}
        </section>

        <section className="capture-review__group" aria-labelledby={accHeadId}>
          <div className="capture-review__group-head">
            <h4 id={accHeadId} className="capture-review__group-title">{incoming ? 'Paid into' : 'Paid from'}</h4>
            <span className={accCalm ? 'capture-review__group-src' : 'capture-review__group-src capture-review__group-src--check'}>{accSource}</span>
          </div>
          <Chips label={incoming ? 'Paid into' : 'Paid from'} selected={accountId} disabled={busy} wrap={true}
            options={active.map((a) => ({ id: a.id, label: a.currency !== currency && account === undefined ? `${a.name} (${a.currency})` : a.name }))}
            onPick={(id) => { setAccountId(id); change('account'); }} />
          {showCard && account !== undefined && (
            <div className="capture-review__learn">
              <Checkbox label={`Use ${account.name} for ${paidWith ?? 'this card'} from now on`}
                checked={learnCard} disabled={busy} onChange={(e) => setLearnCard(e.target.checked)} />
            </div>
          )}
        </section>

        <section className="capture-review__group" aria-labelledby={typeHeadId}>
          <div className="capture-review__group-head">
            <h4 id={typeHeadId} className="capture-review__group-title">Type</h4>
            <span className={directionUnsure ? 'capture-review__group-src capture-review__group-src--check' : 'capture-review__group-src'}>{typeSource}</span>
          </div>
          <Chips label="Type" selected={direction} disabled={busy} wrap={true}
            options={[{ id: 'out' as const, label: 'Money out' }, { id: 'in' as const, label: 'Money in' }]}
            onPick={(id) => { setDirection(id); change('direction'); }} />
        </section>

        {authorisation && (
          <section className="capture-review__group" aria-labelledby={statusHeadId}>
            <div className="capture-review__group-head">
              <h4 id={statusHeadId} className="capture-review__group-title">Status</h4>
              <span className="capture-review__group-src">{statusSource}</span>
            </div>
            <Chips label="Status" selected={status} disabled={busy} wrap={true}
              options={[{ id: 'pending' as const, label: 'Pending' }, { id: 'cleared' as const, label: 'Settled' }]}
              onPick={(id) => { setStatus(id); change('status'); }} />
          </section>
        )}

        <label className="capture-review__note">
          <Pencil size={20} aria-hidden="true" className="capture-review__note-icon" />
          <span className="meridian-visually-hidden">Note</span>
          <input className="capture-review__note-input" value={note} placeholder="Add a note (optional)" disabled={busy}
            maxLength={MAX_NOTE_LENGTH} onChange={(e) => setNote(e.target.value)} />
        </label>

        <section className="capture-review__raw" aria-label="Original alert">
          <button type="button" className="capture-review__raw-toggle" aria-expanded={rawOpen} aria-controls={rawId} onClick={() => setRawOpen((open) => !open)}>
            <span>What the alert said</span>
            <ChevronDown size={18} aria-hidden="true" className="capture-review__raw-chev" data-open={rawOpen || undefined} />
          </button>
          {rawOpen && (
            <div id={rawId} className="capture-review__raw-body">
              {purchase.alerts.map((a) => (
                <div key={a.id} className="capture-review__raw-item">
                  <span className="capture-review__raw-from">{SOURCE_NAME[a.source]} alert · {timeOf(a.postedAt)}</span>
                  <p className="capture-review__raw-text">{[a.title, a.text].filter(Boolean).join('\n')}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {notice}

      <div className="capture-review__foot">
        <button type="button" className="capture-review__bin m-press" disabled={busy} onClick={onNotPurchase}
          aria-label={incoming ? 'Not money in, dismiss' : 'Not a purchase, dismiss'}>
          <Trash2 size={22} aria-hidden="true" />
        </button>
        {need.length === 0
          ? <button type="button" className="capture-review__confirm m-press" disabled={busy} onClick={confirm}>
              <Check size={20} strokeWidth={2.6} aria-hidden="true" />{busy ? 'Saving…' : duplicate !== undefined ? 'Add as new' : 'Confirm'}
            </button>
          : <button type="button" className="capture-review__confirm capture-review__confirm--need" disabled={true}>{needLabel}</button>}
      </div>
    </section>
  );
}
