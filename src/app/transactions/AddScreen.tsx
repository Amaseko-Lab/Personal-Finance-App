/**
 * The phone Add screen (`/add`), as on the approved Meridian board (Add A1–A3):
 *
 * 1. Amount: Money out or Money in (Transfer too, when there is a second
 *    account), the figure typed on a large number pad, then Next. Scan receipt
 *    and Import statement sit just above the pad.
 * 2. Details: Where (saved as the memo), the category with a suggestion, the
 *    account, the date, a Note and a receipt photo, then Save. The Note and
 *    photo are kept apart from the memo (store.transactionAttachments). A
 *    transfer asks for the To account instead, with a Note for its memo.
 * 3. Saved: Activity opens with "Saved · …" and Undo; Undo removes the entry
 *    and offers Put back.
 *
 * The amount is a magnitude in the chosen account's currency, parsed by
 * `Money.fromDecimalString`; the type gives the sign, as in TransactionForm.
 * Splits use the full form on Transactions, and on desktop the route opens that form.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactElement } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { ArrowLeft, Calendar, Check, ChevronDown, ChevronRight, Delete, PenLine, ScanLine, Store, Upload, Wallet, X } from 'lucide-react';
import { Money } from '../../domain/money/money';
import type { TransactionKind } from '../../domain/ledger/transaction';
import { CategoryChip, ConfirmDialog, ErrorNote, LoadingState, TextField, handOffToast, type ToastApi } from '../../components/ui';
import { useBackGuard } from '../../components/ui/overlayBack';
import { useStore } from '../store/StoreProvider';
import { useDataInvalidation } from '../store/data-revision';
import { ADD_TRANSACTION_STATE } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import { formatShortMonth } from '../format/dates';
import { useTransactionFacts } from './useTransactions';
import { addTransfer, deleteEntries, restoreEntries, saveTransaction } from './commands';
import { ReceiptPhotoField } from './ReceiptPhotoField';
import { MAX_NOTE_LENGTH, type ReceiptPhoto } from '../../domain/ledger';
import { todayIso } from './TransactionForm';
import { ReceiptScanPanel } from './ReceiptScanPanel';
import './AddScreen.css';

export const LAST_ADD_ACCOUNT_KEY = 'meridian.add.lastAccount.v1';
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
/** Categories shown before "More": the board shows five. */
const FIRST_CATEGORIES = 5;

type Mode = Extract<TransactionKind, 'expense' | 'income'> | 'transfer';
type Step = 'amount' | 'details';
interface Selection { ids?: string[]; transferIds?: string[] }

const MODES: readonly { readonly id: Mode; readonly label: string }[] = [
  { id: 'expense', label: '− Money out' }, { id: 'income', label: '+ Money in' }, { id: 'transfer', label: 'Transfer' },
];
/** What a link into the add screen may ask for: a starting mode, or the receipt scanner open at once (phone Home's quick actions). */
interface AddRequest { readonly mode?: Mode; readonly scan?: boolean }
function addRequest(state: unknown): AddRequest {
  if (typeof state !== 'object' || state === null) return {};
  const { mode, scan } = state as Record<string, unknown>;
  return { ...(mode === 'expense' || mode === 'income' || mode === 'transfer' ? { mode } : {}), ...(scan === true ? { scan: true } : {}) };
}

const NO_TARGET = 'Choose the account the money goes to.';
const OTHER_CURRENCY = 'Choose an account in the same currency; transfers between currencies are not supported.';

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Today", "Yesterday" or "12 Nov" (with the year when it is not this one). */
export function dateButtonLabel(date: string, today: string = todayIso()): string {
  if (date === today) return 'Today';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (m === null) return 'Choose a date';
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  if (t !== null && date === isoOf(new Date(Number(t[1]), Number(t[2]) - 1, Number(t[3]) - 1))) return 'Yesterday';
  const month = formatShortMonth(`${m[1]!}-${m[2]!}`).slice(0, 3);
  return `${Number(m[3])} ${month}${t !== null && t[1] !== m[1] ? ` ${m[1]!}` : ''}`;
}

/** Decimal places the currency is written with; the ledger stores at most two. */
export function currencyDecimals(currency: string): number {
  return Math.min(2, new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2);
}

/** The amount text after an edit, or null when the edit would make it invalid. */
export function acceptAmount(text: string, decimals: number): string | null {
  const next = text.startsWith('.') ? `0${text}` : text.replace(/^0+(?=\d)/, '');
  // shortcut: nine whole digits keep the figure on one line at 375px; raise it if a ledger needs billions.
  const pattern = decimals === 0 ? /^\d{0,9}$/ : new RegExp(`^\\d{0,9}(\\.\\d{0,${decimals}})?$`);
  return pattern.test(next) ? next : null;
}

/** The typed amount as the board shows it: thousands grouped, the decimals filled ("1,250.00"). */
export function amountLabel(text: string, decimals: number): string {
  const [whole = '', fraction = ''] = text.replace(/\.$/, '').split('.');
  const grouped = (whole === '' ? '0' : whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decimals === 0 ? grouped : `${grouped}.${fraction.padEnd(decimals, '0')}`;
}

function readLastAccount(): string {
  try { return localStorage.getItem(LAST_ADD_ACCOUNT_KEY) ?? ''; } catch { return ''; }
}
function writeLastAccount(id: string): void {
  try { localStorage.setItem(LAST_ADD_ACCOUNT_KEY, id); } catch { /* remembered for this visit only */ }
}

/** The `/add` route: the capture screen on a phone, the add form on Transactions otherwise. */
export function AddRoute(): ReactElement {
  return useIsPhone() ? <AddScreen /> : <Navigate to="/transactions" replace={true} state={ADD_TRANSACTION_STATE} />;
}

function AddScreen(): ReactElement {
  const store = useStore();
  const data = useTransactionFacts(store);
  const invalidate = useDataInvalidation();
  const navigate = useNavigate();
  const location = useLocation();
  const [request] = useState(() => addRequest(location.state));
  const [step, setStep] = useState<Step>('amount');
  const [mode, setMode] = useState<Mode>(request.mode ?? 'expense');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState(readLastAccount);
  const [toId, setToId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  /** True while the category shown was picked by the suggestion, not by a tap. */
  const [suggested, setSuggested] = useState(false);
  const [allCategories, setAllCategories] = useState(false);
  const [memo, setMemo] = useState('');
  /** The separate Note (board): kept with the entry, apart from Where. Not used for a transfer, whose Note is its memo. */
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState<ReceiptPhoto | null>(null);
  const [date, setDate] = useState(todayIso);
  const [dateOpen, setDateOpen] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [scanRequest, setScanRequest] = useState(request.scan === true ? 1 : 0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLButtonElement>(null);

  const active = data.accounts.filter((a) => !a.archived);
  const account = active.find((a) => a.id === accountId) ?? active[0];
  const decimals = account === undefined ? 2 : currencyDecimals(account.currency);
  const transferTargets = active.filter((a) => a.id !== account?.id);
  const isTransfer = mode === 'transfer';
  const kind: Extract<TransactionKind, 'expense' | 'income'> = mode === 'income' ? 'income' : 'expense';

  // Most used for this type first; ties keep the categories' own order.
  const ranked = useMemo(() => {
    const uses = new Map<string, number>();
    for (const t of data.transactions) {
      if (t.kind === kind && t.categoryId !== undefined) uses.set(t.categoryId, (uses.get(t.categoryId) ?? 0) + 1);
    }
    return data.categories.filter((c) => !c.archived).sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0));
  }, [data.transactions, data.categories, kind]);

  /** The category used most often before with this Where, for this type ('' when none). */
  function suggestionFor(where: string): string {
    const key = where.trim().toLowerCase();
    if (key === '') return '';
    const live = new Set(ranked.map((c) => c.id));
    const uses = new Map<string, number>();
    for (const t of data.transactions) {
      if (t.kind === kind && t.categoryId !== undefined && live.has(t.categoryId) && t.memo?.trim().toLowerCase() === key) {
        uses.set(t.categoryId, (uses.get(t.categoryId) ?? 0) + 1);
      }
    }
    let best = '';
    for (const [id, n] of uses) if (best === '' || n > (uses.get(best) ?? 0)) best = id;
    return best;
  }

  useEffect(() => { if (!data.loading && step === 'amount') amountRef.current?.focus(); }, [data.loading, step]);

  // Android Back: on Details it goes back to the amount; with something typed it asks
  // before the entry is lost (an open overlay, this question included, closes first: see overlayBack).
  const dirty = amount !== '' || categoryId !== '' || memo.trim() !== '' || note.trim() !== '' || receipt !== null;
  useBackGuard((step === 'details' || dirty) && !saving && !saved, () => {
    if (step === 'details') setStep('amount');
    else setConfirmDiscard(true);
    return true;
  });

  if (data.loading) return <LoadingState title="Loading…" hideTitle={true} pageTitle="New transaction" shape={true} />;
  if (data.error !== null) {
    return <ErrorNote title="We couldn't read your accounts" headingLevel="h1" detail={`${data.error.message} Reload to try again.`} />;
  }
  // No account yet: Transactions walks through creating one.
  if (account === undefined) return <Navigate to="/transactions" replace={true} />;

  function type(text: string): void {
    const next = acceptAmount(text, decimals);
    if (next === null) return;
    setAmount(next);
    setAmountError(null);
  }

  function close(): void {
    // Opened straight from a link or a reload: there is no screen to go back to.
    void (location.key === 'default' ? navigate('/') : navigate(-1));
  }

  function magnitudeOf(): Money | null {
    if (account === undefined) return null;
    const text = amount.replace(/\.$/, '');
    const magnitude = text === '' ? null : Money.fromDecimalString(text, account.currency);
    return magnitude === null || magnitude.isZero() ? null : magnitude;
  }

  function goToDetails(): void {
    if (magnitudeOf() === null) {
      setAmountError('Enter an amount.');
      amountRef.current?.focus();
      return;
    }
    setStep('details');
  }

  function changeWhere(value: string): void {
    setMemo(value);
    // The suggestion follows Where until a category is tapped.
    if (categoryId === '' || suggested) {
      const guess = suggestionFor(value);
      setCategoryId(guess);
      setSuggested(guess !== '');
    }
  }

  function pickCategory(id: string): void {
    setCategoryId((current) => (current === id ? '' : id));
    setSuggested(false);
  }

  async function undo(selection: Selection, toast: ToastApi): Promise<void> {
    try {
      const snapshot = await deleteEntries(store, selection);
      invalidate();
      toast.show({
        message: 'Removed',
        action: {
          label: 'Put back',
          onAction: () => void restoreEntries(store, snapshot).then(invalidate, (err: unknown) => {
            toast.show({ message: err instanceof Error ? err.message : String(err) });
          }),
        },
      });
    } catch (err) {
      toast.show({ message: `Undo didn’t go through: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (step === 'amount') { goToDetails(); return; }
    if (account === undefined) return;
    const magnitude = magnitudeOf();
    if (magnitude === null) { setStep('amount'); setAmountError('Enter an amount.'); return; }
    const badDate = !/^\d{4}-\d{2}-\d{2}$/.test(date);
    setDateError(badDate ? 'Choose a date.' : null);
    const to = isTransfer ? active.find((a) => a.id === toId) : undefined;
    let badTo: string | null = null;
    if (isTransfer) badTo = to === undefined || to.id === account.id ? NO_TARGET : to.currency !== account.currency ? OTHER_CURRENCY : null;
    setToError(badTo);
    if (badDate) { setDateOpen(true); return; }
    if (badTo !== null) return;
    setSaving(true);
    setSaveError(null);
    const where = memo.trim();
    const extraNote = note.trim();
    let message: string;
    let selection: Selection;
    try {
      if (isTransfer && to !== undefined) {
        const [leg] = await addTransfer(store, {
          fromAccountId: account.id,
          toAccountId: to.id,
          date,
          amount: magnitude,
          status: 'cleared',
          ...(where !== '' ? { memo: where } : {}),
        });
        message = `Saved · ${account.name} → ${to.name}`;
        selection = leg.transferId !== undefined ? { transferIds: [leg.transferId] } : {};
      } else {
        const row = await saveTransaction(store, null, {
          accountId: account.id,
          date,
          amount: mode === 'expense' ? magnitude.negated() : magnitude,
          kind,
          status: 'cleared',
          ...(categoryId !== '' ? { categoryId } : {}),
          ...(where !== '' ? { memo: where } : {}),
          ...(extraNote !== '' || receipt !== null
            ? { attachment: { ...(extraNote !== '' ? { note: extraNote } : {}), ...(receipt !== null ? { receipt } : {}) } }
            : {}),
        });
        const picked = ranked.find((c) => c.id === categoryId);
        message = `Saved · ${where !== '' ? where : picked !== undefined ? picked.name : `${account.currency} ${amountLabel(amount, decimals)}`}`;
        selection = { ids: [row.id] };
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      setSaving(false);
      return;
    }
    writeLastAccount(account.id);
    setSaved(true);
    // Activity shows the new entry with Undo (board A3). The toast is handed to
    // Activity's own toast surface, since leaving this page drops this one's.
    handOffToast((api) => ({ message, action: { label: 'Undo', onAction: () => void undo(selection, api) } }));
    // Back from Activity does not reopen this screen.
    void navigate('/transactions', { replace: true });
  }

  const modes = active.length > 1 ? MODES : MODES.filter((m) => m.id !== 'transfer');
  const sign = mode === 'expense' ? '−' : mode === 'income' ? '+' : '';
  const shown = allCategories ? ranked : ranked.slice(0, FIRST_CATEGORIES);
  const categories = categoryId !== '' && !shown.some((c) => c.id === categoryId)
    ? [...shown, ...ranked.filter((c) => c.id === categoryId)]
    : shown;

  return (
    <>
    <form className="add-flow" aria-label="Add transaction" data-step={step} onSubmit={(e) => void submit(e)} noValidate={true}>
      <header className="add-flow__top">
        {step === 'amount'
          ? <button type="button" className="add-flow__round m-press" aria-label="Close" onClick={close}><X size={22} aria-hidden={true} /></button>
          : <button type="button" className="add-flow__round m-press" aria-label="Back" onClick={() => setStep('amount')}><ArrowLeft size={22} aria-hidden={true} /></button>}
        <h1 className="add-flow__title">{step === 'amount' ? 'New transaction' : 'Details'}</h1>
        <span aria-hidden="true" />
      </header>

      {step === 'amount' ? (
        <>
          <div className="add-flow__switch" role="radiogroup" aria-label="Money out or in">
            {modes.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className="add-flow__segment" data-mode={m.id}
                onClick={() => {
                  if (m.id === mode) return;
                  setMode(m.id); setToError(null); setCategoryId(''); setSuggested(false);
                  if (m.id === 'transfer' && toId === account.id) setToId('');
                }}>
                {m.label}
              </button>
            ))}
          </div>

          <div className="add-flow__amount">
            <span className="add-flow__figure">
              <span className="add-flow__currency" aria-hidden="true">{account.currency}</span>
              {/* The pad below types here; inputMode none keeps the phone's keyboard closed. */}
              <input ref={amountRef} className="add-flow__amount-input" aria-label={`Amount in ${account.currency}`}
                style={{ '--chars': Math.max(amount.length, 1) } as CSSProperties}
                inputMode="none" autoComplete="off" placeholder="0" value={amount}
                aria-invalid={amountError !== null || undefined} aria-describedby={amountError !== null ? 'add-amount-error' : undefined}
                onChange={(e) => type(e.target.value)} />
            </span>
            {/* The account it's saved to (the last one you used); changed on the next step. */}
            <span className="add-flow__account">{mode === 'income' ? `Into ${account.name}` : `From ${account.name}`}</span>
            {amountError !== null && <p id="add-amount-error" className="add-flow__error" role="alert">{amountError}</p>}
          </div>

          <nav className="add-flow__ways" aria-label="Other ways to add">
            <button ref={scanRef} type="button" className="add-flow__way m-press" aria-haspopup="dialog" onClick={() => setScanRequest((n) => n + 1)}>
              <ScanLine size={20} aria-hidden={true} />Scan receipt
            </button>
            <Link className="add-flow__way m-press" to="/transactions" state={{ importTransactions: true }}>
              <Upload size={20} aria-hidden={true} />Import statement
            </Link>
          </nav>

          <div className="add-flow__pad" role="group" aria-label="Number pad">
            {KEYS.map((key) => (
              <button key={key} type="button" className="add-flow__key m-press" onClick={() => type(amount + key)}>{key}</button>
            ))}
            {decimals > 0
              ? <button type="button" className="add-flow__key m-press" aria-label="Decimal point" onClick={() => type(amount + '.')}>.</button>
              : <span />}
            <button type="button" className="add-flow__key m-press" onClick={() => type(amount + '0')}>0</button>
            <button type="button" className="add-flow__key m-press" aria-label="Delete last digit" onClick={() => setAmount((a) => a.slice(0, -1))}>
              <Delete size={26} aria-hidden={true} />
            </button>
          </div>

          <div className="add-flow__foot">
            <button type="submit" className="add-flow__primary m-press">Next</button>
          </div>
        </>
      ) : (
        <>
          <div className="add-flow__details">
            <p className="add-flow__pill">
              <span className="add-flow__pill-cur">{account.currency}</span>
              <span className="add-flow__pill-value">{sign}{amountLabel(amount, decimals)}</span>
            </p>

            {isTransfer ? (
              <div className="add-flow__field">
                <span className="add-flow__label" aria-hidden="true">To</span>
                <div className="add-flow__chips" role="group" aria-label="To account">
                  {transferTargets.map((a) => (
                    <button key={a.id} type="button" className="add-flow__chip m-press" aria-pressed={a.id === toId}
                      onClick={() => { setToId((id) => (id === a.id ? '' : a.id)); setToError(null); }}>
                      {a.id === toId && <Check size={16} strokeWidth={2.6} aria-hidden={true} />}
                      {a.name}
                    </button>
                  ))}
                </div>
                {toError !== null && <p className="add-flow__error" role="alert">{toError}</p>}
              </div>
            ) : (
              <>
                <label className="add-flow__field">
                  <span className="add-flow__label">Where</span>
                  <span className="add-flow__row">
                    <Store size={20} aria-hidden={true} />
                    <input className="add-flow__input" value={memo} placeholder="Shop or person" autoComplete="off"
                      enterKeyHint="done" onChange={(e) => changeWhere(e.target.value)} />
                  </span>
                </label>
                <div className="add-flow__field">
                  <span id="add-cat-l" className="add-flow__label">
                    Category{suggested && categoryId !== '' && <span className="add-flow__suggested"> · suggested</span>}
                  </span>
                  <div className="add-flow__chips" role="group" aria-labelledby="add-cat-l">
                    {categories.map((c) => (
                      <button key={c.id} type="button" className="add-flow__chip m-press" aria-pressed={c.id === categoryId} onClick={() => pickCategory(c.id)}>
                        {c.id === categoryId && <Check size={16} strokeWidth={2.6} aria-hidden={true} />}
                        <CategoryChip categoryId={c.id} name={c.name} />
                      </button>
                    ))}
                    {ranked.length > FIRST_CATEGORIES && (
                      <button type="button" className="add-flow__chip add-flow__chip--quiet m-press" aria-expanded={allCategories}
                        onClick={() => setAllCategories((v) => !v)}>{allCategories ? 'Fewer' : 'More…'}</button>
                    )}
                    <Link className="add-flow__chip add-flow__chip--quiet m-press" to="/transactions" state={ADD_TRANSACTION_STATE} aria-label="Split across categories">Split…</Link>
                  </div>
                </div>
              </>
            )}

            <div className="add-flow__field">
              <span id="add-account-l" className="add-flow__label">{isTransfer ? 'From account' : 'Account'}</span>
              <span className="add-flow__row">
                <Wallet size={20} aria-hidden={true} />
                {active.length > 1 ? (
                  <>
                    <select className="add-flow__select" aria-labelledby="add-account-l" value={account.id}
                      onChange={(e) => {
                        setAccountId(e.target.value);
                        if (toId === e.target.value) setToId('');
                        setToError(null);
                        const currency = active.find((a) => a.id === e.target.value)?.currency ?? account.currency;
                        setAmount((current) => acceptAmount(current, currencyDecimals(currency)) ?? '');
                      }}>
                      {active.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                    <ChevronDown size={20} className="add-flow__chev" aria-hidden={true} />
                  </>
                ) : <span className="add-flow__value">{account.name}</span>}
              </span>
            </div>

            <div className="add-flow__field">
              <span id="add-date-l" className="add-flow__label">Date</span>
              <button type="button" className="add-flow__row add-flow__row--button m-press" aria-labelledby="add-date-l add-date-v"
                aria-expanded={dateOpen} aria-controls="add-date-panel" onClick={() => setDateOpen((v) => !v)}>
                <Calendar size={20} aria-hidden={true} />
                <span id="add-date-v" className="add-flow__value">{dateButtonLabel(date)}</span>
                <ChevronRight size={20} className="add-flow__chev" aria-hidden={true} />
              </button>
              <div id="add-date-panel">
                {dateOpen && (
                  <TextField label="Pick a date" type="date" value={date} validation={dateError !== null ? 'invalid' : 'default'} error={dateError ?? undefined}
                    onChange={(e) => { setDate(e.target.value); setDateError(null); }} />
                )}
              </div>
            </div>

            {isTransfer ? (
              <label className="add-flow__field">
                <span className="add-flow__label">Note</span>
                <span className="add-flow__row">
                  <PenLine size={20} aria-hidden={true} />
                  <input className="add-flow__input" value={memo} placeholder="Optional" autoComplete="off" onChange={(e) => setMemo(e.target.value)} />
                </span>
              </label>
            ) : (
              <>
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
              </>
            )}

            {saveError !== null && <ErrorNote title="That didn't save" detail={saveError} />}
          </div>

          <div className="add-flow__foot add-flow__foot--line">
            <button type="submit" className="add-flow__primary m-press" disabled={saving}>
              <Check size={20} strokeWidth={2.4} aria-hidden={true} />Save
            </button>
          </div>
        </>
      )}
    </form>
    <ConfirmDialog open={confirmDiscard} title="Discard this entry?" confirmLabel="Discard entry" cancelLabel="Keep editing"
      onCancel={() => setConfirmDiscard(false)} onConfirm={() => { setConfirmDiscard(false); close(); }}>
      What you typed has not been saved.
    </ConfirmDialog>
    {/* Outside the form: the scanner's own form would otherwise submit this one too. Type just
        closes the scanner, since this screen is the typing form. */}
    <ReceiptScanPanel store={store} accounts={data.accounts} categories={data.categories} reload={data.reload}
      openRequest={scanRequest} hideTrigger={true} onType={() => undefined} returnFocus={() => scanRef.current} />
    </>
  );
}
