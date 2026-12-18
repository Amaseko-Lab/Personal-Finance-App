/**
 * One captured purchase to confirm, as on the Meridian board (Confirm).
 *
 * The top shows who and how much, then one line: "Everything filled in" or
 * "Check N things below". If the ledger may already hold this purchase, an
 * "Already recorded?" card offers to skip it. Below, every field Meridian
 * filled in is a row with where it came from and a mark: sure (read from the
 * alert, or a rule of yours), you (you changed it) or Check. A tap on a row
 * opens a small sheet to change it. Two boxes can teach Meridian for next
 * time: a category rule for this merchant and an account for this card.
 *
 * Money: the amount is a magnitude typed or read as text and parsed by
 * `Money.fromDecimalString` in the chosen account's currency when confirmed;
 * an alert in another currency than the account leaves it for the person.
 */

import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { ChevronRight, X } from 'lucide-react';
import type { CapturedPurchase } from '../../capture/alerts';
import type { Category } from '../../domain/categorization/category';
import type { Account } from '../../domain/ledger/account';
import type { Transaction, TransactionStatus } from '../../domain/ledger/transaction';
import { MAX_NOTE_LENGTH } from '../../domain/ledger';
import { Money } from '../../domain/money/money';
import { Button, Checkbox, IconButton, InlineSheet, SheetOptions, TextField } from '../../components/ui';
import { initialOf } from '../format/initial';
import { billTint } from '../recurring/UpcomingBills';
import { CategoryDot, CategorySheet } from './CategorySheet';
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
  /** Remember this card's account. */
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
  /** A line above the purchase, e.g. what the last action did, with its Undo. */
  readonly notice?: ReactNode;
}

type Field = 'direction' | 'merchant' | 'amount' | 'date' | 'account' | 'category' | 'status';
/** Money out is a payment; money in is money someone sent you. */
type Direction = 'out' | 'in';
type Mark = 'sure' | 'you' | 'check';

/** "Sat, 11 Oct 2026" from YYYY-MM-DD. */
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

export function CapturedReview({
  purchase, accounts, categories, suggestion, account: guess, counter, busy, findDuplicates,
  onConfirm, onSkipDuplicate, onNotPurchase, onClose, onCreateCategory, notice,
}: CapturedReviewProps): ReactElement {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Each purchase starts with focus on its title, so a screen reader hears which one this is.
  useEffect(() => { titleRef.current?.focus(); }, [purchase]);
  const parsed = purchase.parsed;
  const sources = [...new Set(purchase.alerts.map((a) => SOURCE_NAME[a.source]))].join(' and ');
  const active = accounts.filter((a) => !a.archived);
  const authorisation = parsed?.kind === 'authorisation';

  const [direction, setDirection] = useState<Direction>('out');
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
  const [sheet, setSheet] = useState<Field | 'note' | null>(null);
  const [draft, setDraft] = useState('');
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [learnRule, setLearnRule] = useState(false);
  const [learnCard, setLearnCard] = useState(true);
  const [matches, setMatches] = useState<readonly Transaction[]>([]);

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
  const category = categories.find((c) => c.id === categoryId);
  const categoryName = category?.name ?? '';

  const marks: Record<Field, { mark: Mark; source: string }> = {
    direction: touched.has('direction') ? { mark: 'you', source: 'You changed this' }
      : parsed !== undefined ? { mark: 'sure', source: `The ${sources} alert is a payment` }
      : { mark: 'check', source: 'Not in the alert. Choose Money in for money someone sent you.' },
    merchant: touched.has('merchant') ? { mark: 'you', source: 'You changed this' }
      : parsed?.merchant !== undefined ? { mark: 'sure', source: `Read from the ${sources} alert` }
      : { mark: 'check', source: incoming ? 'Not in the alert. Add who sent it.' : 'Not in the alert. Add who you paid.' },
    amount: touched.has('amount') ? { mark: 'you', source: 'You changed this' }
      : mismatch ? { mark: 'check', source: `The alert is in ${parsed?.currency ?? ''}. Enter what ${account?.name ?? 'the account'} was charged in ${account?.currency ?? ''}.` }
      : parsed?.total !== undefined ? { mark: 'sure', source: `Read from the ${sources} alert` }
      : { mark: 'check', source: incoming ? 'Not in the alert. Enter the amount received.' : 'Not in the alert. Enter the amount paid.' },
    date: touched.has('date') ? { mark: 'you', source: 'You changed this' } : { mark: 'sure', source: 'When the alert arrived' },
    account: touched.has('account') ? { mark: 'you', source: 'You changed this' }
      : guess.kind === 'card' && account !== undefined ? { mark: 'sure', source: `Card ending ${parsed?.cardLast4 ?? ''} always goes to this account` }
      : guess.kind === 'guess' && account !== undefined ? { mark: 'check', source: `Best guess: ${guess.reason}` }
      : { mark: 'check', source: incoming ? 'Choose the account this was paid into' : 'Choose the account this was paid from' },
    category: touched.has('category') ? { mark: 'you', source: 'You changed this' }
      : suggestion !== undefined && categoryId === suggestion.categoryId ? { mark: 'sure', source: `Your rule: payee contains "${suggestion.rulePattern}"` }
      : { mark: 'check', source: 'Pick a category, or leave it for later' },
    status: touched.has('status') ? { mark: 'you', source: 'You changed this' }
      : authorisation ? { mark: 'sure', source: `${sources} asked you to approve this payment, so it stays Pending until it goes through` }
      : { mark: 'sure', source: incoming ? 'Money received counts as settled' : 'Card payments count as settled' },
  };
  const fields: readonly Field[] = authorisation
    ? ['direction', 'merchant', 'amount', 'date', 'account', 'category', 'status']
    : ['direction', 'merchant', 'amount', 'date', 'account', 'category'];
  const checks = fields.filter((f) => marks[f].mark === 'check').length;
  const name = memo.trim() !== '' ? memo.trim() : incoming ? 'Money in to check' : 'Purchase to check';
  const values: Record<Field, string> = {
    direction: incoming ? 'Money in' : 'Money out',
    merchant: memo.trim() !== '' ? memo.trim() : incoming ? 'Add who sent it' : 'Add who you paid',
    amount: magnitude !== null ? `${currency} ${magnitude.toDecimalString()}` : 'Enter the amount',
    date: `${dayText(date)}${touched.has('date') ? '' : `, ${timeOf(purchase.postedAt)}`}`,
    account: account?.name ?? 'Choose an account',
    category: categoryName !== '' ? categoryName : 'Uncategorized',
    status: status === 'pending' ? 'Pending' : 'Settled',
  };
  const labels: Record<Field, string> = { direction: 'Type', merchant: incoming ? 'From' : 'Merchant', amount: 'Amount', date: 'Date', account: 'Account', category: 'Category', status: 'Status' };

  const showRule = categoryId !== '' && memo.trim() !== '' && !(suggestion !== undefined && suggestion.categoryId === categoryId);
  const showCard = parsed?.cardLast4 !== undefined && account !== undefined && !(guess.kind === 'card' && guess.accountId === account.id);

  function open(field: Field | 'note'): void {
    setSheetError(null);
    setDraft(field === 'merchant' ? memo : field === 'amount' ? amountText : field === 'date' ? date : field === 'note' ? note : '');
    setSheet(field);
  }

  function saveText(event: FormEvent): void {
    event.preventDefault();
    if (sheet === 'merchant') { setMemo(draft); change('merchant'); }
    if (sheet === 'note') setNote(draft.trim());
    if (sheet === 'amount') {
      if (magnitudeOf(draft, currency) === null) { setSheetError('Enter an amount above zero, with up to two decimals, e.g. 42.18.'); return; }
      setAmount(draft.trim().replace(/,/g, '')); change('amount');
    }
    if (sheet === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(draft)) { setSheetError('Choose the purchase date.'); return; }
      setDate(draft); change('date');
    }
    setSheet(null);
  }

  function confirm(): void {
    if (account === undefined) { open('account'); return; }
    if (magnitude === null) { open('amount'); return; }
    onConfirm({
      accountId: account.id, date, amount: incoming ? magnitude : magnitude.negated(), kind: incoming ? 'income' : 'expense',
      status, categoryId, memo: memo.trim(), ...(note !== '' ? { note } : {}),
    },
      { rule: showRule && learnRule, card: showCard && learnCard });
  }

  const duplicate = matches[0];
  const duplicateAccount = accounts.find((a) => a.id === duplicate?.accountId)?.name ?? 'This account';
  const primary = duplicate !== undefined ? 'Add as new' : checks === 0 ? 'Looks right, confirm' : 'Confirm';

  return (
    <>
      <section className="capture-review" aria-labelledby={titleId} {...(sheet !== null ? { inert: true } : {})}>
        <header className="capture-review__top">
          <IconButton label="Close" icon={X} disabled={busy} onClick={onClose} />
          <h3 id={titleId} ref={titleRef} className="capture-review__title" tabIndex={-1}>
            {counter !== null ? <>To confirm <span className="capture-review__count">{counter.index + 1} of {counter.total}</span></> : 'To confirm'}
          </h3>
          <span aria-hidden="true" />
        </header>
        {counter !== null && counter.total > 1 && (
          <div className="capture-review__progress" aria-hidden="true">
            {Array.from({ length: counter.total }, (_, i) => <span key={i} data-done={i < counter.index || undefined} data-now={i === counter.index || undefined} />)}
          </div>
        )}
        {notice}

        <div className="capture-review__hero">
          <span aria-hidden="true" className={`capture-review__avatar m-tint--${billTint(name)}`}>{initialOf(name)}</span>
          <p className="capture-review__name">{name}</p>
          <p className="capture-review__amount">
            {/* Until an amount is entered, show what the alert said. */}
            <span className="capture-review__code">{magnitude === null && parsed?.currency !== undefined ? parsed.currency : currency}</span>
            <span className="capture-review__figure">{incoming ? '+' : ''}{magnitude !== null ? magnitude.toDecimalString() : parsed?.total ?? '–'}</span>
          </p>
          <p className={checks === 0 ? 'capture-review__pill capture-review__pill--ok' : 'capture-review__pill capture-review__pill--check'}>
            {checks === 0 ? 'Everything filled in' : `Check ${checks} ${checks === 1 ? 'thing' : 'things'} below`}
          </p>
        </div>

        {parsed === undefined && (
          <p className="capture-review__raw">
            What the alert said: {purchase.alerts.map((a) => [a.title, a.text].filter(Boolean).join(': ')).join(' / ')}
          </p>
        )}

        {duplicate !== undefined && (
          <div className="capture-review__dup" role="note">
            <p className="capture-review__dup-title">Already recorded?</p>
            <p className="capture-review__dup-text">
              {duplicateAccount} already has a {duplicate.amount.currency} {duplicate.amount.abs().toDecimalString()} payment on {dayText(String(duplicate.date))}
              {duplicate.memo !== undefined && duplicate.memo.trim() !== '' ? ` (${duplicate.memo})` : ''}.
            </p>
            <Button variant="secondary" fullWidth={true} disabled={busy} onClick={onSkipDuplicate}>Same purchase, skip it</Button>
          </div>
        )}

        <p className="capture-review__lead">Filled in by Meridian. Tap anything to change it.</p>
        <ul className="capture-review__rows" aria-label="Filled in details">
          {fields.map((field) => (
            <li key={field}>
              <button type="button" className="capture-review__row m-press" disabled={busy} aria-haspopup="dialog" onClick={() => open(field)}
                aria-label={`${labels[field]}: ${values[field]}. ${marks[field].source}. ${marks[field].mark === 'check' ? 'Check this.' : marks[field].mark === 'you' ? 'Changed by you.' : 'Sure.'} Change`}>
                <span className="capture-review__label">{labels[field]}</span>
                <span className="capture-review__value">
                  {field === 'category' && <CategoryDot categoryId={categoryId === '' ? undefined : categoryId} />}
                  {values[field]}
                </span>
                <span className="capture-review__source">{marks[field].source}</span>
                <span className={`capture-review__mark capture-review__mark--${marks[field].mark}`} aria-hidden="true">
                  {marks[field].mark === 'sure' ? '✓ sure' : marks[field].mark === 'you' ? '✓ you' : 'Check'}
                </span>
                <ChevronRight size={18} aria-hidden="true" className="capture-review__chev" />
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="capture-review__row m-press" disabled={busy} aria-haspopup="dialog" onClick={() => open('note')}
              aria-label={note !== '' ? `Note: ${note}. Change` : 'Add a note'}>
              <span className="capture-review__label">Note</span>
              <span className={note !== '' ? 'capture-review__value capture-review__value--note' : 'capture-review__value capture-review__value--add'}>
                {note !== '' ? note : 'Add a note'}
              </span>
              <span className="capture-review__source">Optional. Kept with this {incoming ? 'payment in' : 'payment'}.</span>
              <ChevronRight size={18} aria-hidden="true" className="capture-review__chev" />
            </button>
          </li>
        </ul>

        {(showRule || showCard) && (
          <div className="capture-review__learn">
            {showRule && (
              <Checkbox label={`Always use ${categoryName} for ${memo.trim()}`} hint="Saved as a rule you can edit in Settings."
                checked={learnRule} disabled={busy} onChange={(e) => setLearnRule(e.target.checked)} />
            )}
            {showCard && account !== undefined && (
              <Checkbox label={`Use ${account.name} for card ending ${parsed?.cardLast4 ?? ''} from now on`}
                checked={learnCard} disabled={busy} onChange={(e) => setLearnCard(e.target.checked)} />
            )}
          </div>
        )}

        <div className="capture-review__foot">
          <Button variant="secondary" disabled={busy} onClick={onNotPurchase}>{incoming ? 'Skip it' : 'Not a purchase'}</Button>
          <Button variant="primary" disabled={busy} onClick={confirm}>{busy ? 'Saving…' : primary}</Button>
        </div>
      </section>

      {(sheet === 'merchant' || sheet === 'amount' || sheet === 'date') && (
        <InlineSheet title={labels[sheet]} note={marks[sheet].source} onClose={() => setSheet(null)}>
          <form className="meridian-inline-sheet__form" onSubmit={saveText} noValidate={true}>
            <TextField label={sheet === 'merchant' ? (incoming ? 'Who sent it' : 'Who you paid') : sheet === 'amount' ? `Amount in ${currency}` : 'Purchase date'}
              type={sheet === 'date' ? 'date' : 'text'} {...(sheet === 'amount' ? { inputMode: 'decimal' as const, placeholder: '0.00' } : {})}
              {...(sheet === 'merchant' ? { placeholder: 'Shop or person' } : {})} value={draft} autoFocus={true}
              onChange={(e) => { setDraft(e.target.value); setSheetError(null); }}
              validation={sheetError !== null ? 'invalid' : 'default'} {...(sheetError !== null ? { error: sheetError } : {})} />
            <Button type="submit" variant="primary" fullWidth={true}>Done</Button>
          </form>
        </InlineSheet>
      )}
      {sheet === 'direction' && (
        <InlineSheet title="Type" note={marks.direction.source} onClose={() => setSheet(null)}>
          <SheetOptions label="Type" selected={direction}
            options={[{ id: 'out', label: 'Money out', hint: 'You paid someone' }, { id: 'in', label: 'Money in', hint: 'Someone sent you money' }]}
            onPick={(id) => { setDirection(id === 'in' ? 'in' : 'out'); change('direction'); setSheet(null); }} />
        </InlineSheet>
      )}
      {sheet === 'note' && (
        <InlineSheet title={note !== '' ? 'Edit note' : 'Add a note'} onClose={() => setSheet(null)}>
          <form className="meridian-inline-sheet__form" onSubmit={saveText} noValidate={true}>
            <label className="capture-review__note-field">
              <span className="capture-review__note-label">Note</span>
              <textarea className="capture-review__textarea" rows={4} maxLength={MAX_NOTE_LENGTH} value={draft} autoFocus={true}
                placeholder="For example: dinner with Sam" onChange={(e) => setDraft(e.target.value)} />
            </label>
            <Button type="submit" variant="primary" fullWidth={true}>Done</Button>
          </form>
        </InlineSheet>
      )}
      {sheet === 'account' && (
        <InlineSheet title="Account" note={marks.account.source} onClose={() => setSheet(null)}>
          <SheetOptions label="Accounts" selected={accountId === '' ? undefined : accountId}
            options={active.map((a) => ({ id: a.id, label: a.name, hint: a.currency }))}
            onPick={(id) => { setAccountId(id); change('account'); setSheet(null); }} />
        </InlineSheet>
      )}
      {sheet === 'category' && (
        <CategorySheet categories={categories} selectedId={categoryId === '' ? undefined : categoryId} note={marks.category.source}
          onPick={(id) => { setCategoryId(id); change('category'); setSheet(null); }}
          {...(onCreateCategory !== undefined ? { onCreate: onCreateCategory } : {})} onClose={() => setSheet(null)} />
      )}
      {sheet === 'status' && (
        <InlineSheet title="Status" note="Pending stays out of reports until it goes through." onClose={() => setSheet(null)}>
          <SheetOptions label="Status" selected={status}
            options={[{ id: 'pending', label: 'Pending', hint: 'Waiting for approval' }, { id: 'cleared', label: 'Settled', hint: 'The payment went through' }]}
            onPick={(id) => { setStatus(id === 'pending' ? 'pending' : 'cleared'); change('status'); setSheet(null); }} />
        </InlineSheet>
      )}
    </>
  );
}
