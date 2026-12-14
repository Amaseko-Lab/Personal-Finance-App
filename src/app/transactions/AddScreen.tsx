/**
 * The phone Add screen (`/add`, issues 138 and round 4): one focused screen for
 * recording a transaction. Expense, Income or Transfer, a large amount typed on
 * its own number pad, one row of category chips (most used first) or, for a
 * transfer, the To account, and the date, account and note behind three buttons.
 *
 * The amount is a magnitude in the chosen account's currency, parsed by
 * `Money.fromDecimalString`; the kind gives the sign, as in TransactionForm.
 * After Save the screen stays, cleared for the next entry, keeping the type,
 * account and date. A transfer is saved in place through `addTransfer`; splits
 * use the full form on Transactions, and on desktop the route opens that form.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactElement } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { Check, Delete, ScanLine, X } from 'lucide-react';
import { Money } from '../../domain/money/money';
import type { TransactionKind } from '../../domain/ledger/transaction';
import { Button, CategoryChip, ConfirmDialog, ErrorNote, LoadingState, SelectField, TextField, formatMoney, useToast } from '../../components/ui';
import { useBackGuard } from '../../components/ui/overlayBack';
import { useStore } from '../store/StoreProvider';
import { ADD_TRANSACTION_STATE } from '../shell/AppShell';
import { useIsPhone } from '../shell/useIsPhone';
import { formatShortMonth } from '../format/dates';
import { useTransactionFacts } from './useTransactions';
import { addTransfer, saveTransaction } from './commands';
import { todayIso } from './TransactionForm';
import { ReceiptScanPanel } from './ReceiptScanPanel';
import './AddScreen.css';

export const LAST_ADD_ACCOUNT_KEY = 'meridian.add.lastAccount.v1';
const DIGIT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

type Mode = Extract<TransactionKind, 'expense' | 'income'> | 'transfer';
type OpenField = 'date' | 'account' | 'note';

const MODES: readonly { readonly id: Mode; readonly label: string }[] = [
  { id: 'expense', label: 'Expense' }, { id: 'income', label: 'Income' }, { id: 'transfer', label: 'Transfer' },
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
const PANEL_ID = 'add-field-panel';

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
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [request] = useState(() => addRequest(location.state));
  const [mode, setMode] = useState<Mode>(request.mode ?? 'expense');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState(readLastAccount);
  const [toId, setToId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [memo, setMemo] = useState('');
  const [date, setDate] = useState(todayIso);
  const [openField, setOpenField] = useState<OpenField | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanRequest, setScanRequest] = useState(request.scan === true ? 1 : 0);
  const amountRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const scanRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);

  const active = data.accounts.filter((a) => !a.archived);
  const account = active.find((a) => a.id === accountId) ?? active[0];
  const decimals = account === undefined ? 2 : currencyDecimals(account.currency);
  const transferTargets = active.filter((a) => a.id !== account?.id);
  const isTransfer = mode === 'transfer';

  // Most used for this type first; ties keep the categories' own order.
  const ranked = useMemo(() => {
    const kind = mode === 'income' ? 'income' : 'expense';
    const uses = new Map<string, number>();
    for (const t of data.transactions) {
      if (t.kind === kind && t.categoryId !== undefined) uses.set(t.categoryId, (uses.get(t.categoryId) ?? 0) + 1);
    }
    return data.categories.filter((c) => !c.archived).sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0));
  }, [data.transactions, data.categories, mode]);

  useEffect(() => { if (!data.loading) amountRef.current?.focus(); }, [data.loading]);
  useEffect(() => { if (openField === 'note') noteRef.current?.focus(); }, [openField]);
  // The note keyboard shrinks the window (adjustResize): keep Save reachable as it opens.
  useEffect(() => {
    if (openField !== 'note') return undefined;
    const reveal = (): void => saveRef.current?.scrollIntoView?.({ block: 'nearest' });
    window.addEventListener('resize', reveal);
    return () => window.removeEventListener('resize', reveal);
  }, [openField]);

  // Android Back with something typed asks before the entry is lost (an open overlay, this
  // question included, closes first: see overlayBack).
  const dirty = amount !== '' || categoryId !== '' || memo.trim() !== '';
  useBackGuard(dirty && !saving, () => {
    setConfirmDiscard(true);
    return true;
  });

  if (data.loading) return <LoadingState title="Loading…" hideTitle={true} pageTitle="Add transaction" shape={true} />;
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

  function toggle(field: OpenField): void {
    setOpenField((current) => (current === field ? null : field));
  }

  /** Bring a just-picked chip fully into the scrolling row. */
  function reveal(el: HTMLElement): void {
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (account === undefined) return;
    const text = amount.replace(/\.$/, '');
    const magnitude = text === '' ? null : Money.fromDecimalString(text, account.currency);
    const badDate = !/^\d{4}-\d{2}-\d{2}$/.test(date);
    setDateError(badDate ? 'Choose a date.' : null);
    const to = isTransfer ? active.find((a) => a.id === toId) : undefined;
    let badTo: string | null = null;
    if (isTransfer) badTo = to === undefined || to.id === account.id ? NO_TARGET : to.currency !== account.currency ? OTHER_CURRENCY : null;
    setToError(badTo);
    if (magnitude === null || magnitude.isZero()) {
      setAmountError('Enter an amount.');
      amountRef.current?.focus();
      return;
    }
    if (badDate) { setOpenField('date'); return; }
    if (badTo !== null) return;
    setSaving(true);
    setSaveError(null);
    try {
      if (isTransfer && to !== undefined) {
        await addTransfer(store, {
          fromAccountId: account.id,
          toAccountId: to.id,
          date,
          amount: magnitude,
          status: 'cleared',
          ...(memo.trim() !== '' ? { memo: memo.trim() } : {}),
        });
      } else {
        await saveTransaction(store, null, {
          accountId: account.id,
          date,
          amount: mode === 'expense' ? magnitude.negated() : magnitude,
          kind: mode === 'income' ? 'income' : 'expense',
          status: 'cleared',
          ...(categoryId !== '' ? { categoryId } : {}),
          ...(memo.trim() !== '' ? { memo: memo.trim() } : {}),
        });
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      return;
    } finally {
      setSaving(false);
    }
    writeLastAccount(account.id);
    const picked = ranked.find((c) => c.id === categoryId);
    toast.show({
      message: isTransfer && to !== undefined
        ? `Added ${formatMoney(magnitude)} · ${account.name} → ${to.name}`
        : `Added ${formatMoney(magnitude)}${picked !== undefined ? ` · ${picked.name}` : ''}`,
    });
    setAmount('');
    setCategoryId('');
    setMemo('');
    void data.reload();
    amountRef.current?.focus();
  }

  const modes = active.length > 1 ? MODES : MODES.filter((m) => m.id !== 'transfer');
  const dateLabel = dateButtonLabel(date);
  const accountLabel = isTransfer ? `From ${account.name}` : account.name;
  const saveLabel = `Save ${mode}`;

  return (
    <>
    <form className="add-screen" aria-label="Add transaction" onSubmit={(e) => void save(e)} noValidate={true}>
      <div className="add-screen__top">
        <Button variant="ghost" className="add-screen__icon" aria-label="Close" onClick={close}>
          <X size={22} aria-hidden={true} />
        </Button>
        <h1 className="add-screen__title">Add transaction</h1>
        <Button ref={scanRef} variant="ghost" className="add-screen__icon" aria-label="Scan a receipt instead" aria-haspopup="dialog"
          onClick={() => setScanRequest((n) => n + 1)}>
          <ScanLine size={22} aria-hidden={true} />
        </Button>
      </div>

      <div className="add-screen__switch" role="group" aria-label="Type">
        {modes.map((m) => (
          <button key={m.id} type="button" className="add-screen__segment" aria-pressed={mode === m.id}
            onClick={() => { setMode(m.id); setToError(null); if (m.id === 'transfer' && toId === account.id) setToId(''); }}>
            {m.label}
          </button>
        ))}
      </div>

      <div className="add-screen__amount m-card" data-income={mode === 'income' || undefined}>
        <span className="add-screen__currency" aria-hidden="true">{account.currency}</span>
        <div className="add-screen__figure">
          {mode === 'income' && <span className="add-screen__plus" aria-hidden="true">+</span>}
          {/* The pad below types here; inputMode none keeps the phone's keyboard closed. */}
          <input ref={amountRef} className="add-screen__amount-input" aria-label={`Amount in ${account.currency}`}
            style={{ '--chars': Math.max(amount.length, 1) } as CSSProperties}
            inputMode="none" autoComplete="off" placeholder="0" value={amount}
            aria-invalid={amountError !== null || undefined} aria-describedby={amountError !== null ? 'add-amount-error' : undefined}
            onChange={(e) => type(e.target.value)} />
        </div>
      </div>
      {amountError !== null && <p id="add-amount-error" className="add-screen__error" role="alert">{amountError}</p>}

      {/* Meridian redesign: what it is for, when and where sit together on one card. */}
      <div className="add-screen__card m-card">
      {isTransfer ? (
        <>
          <div className="add-screen__chips" role="group" aria-label="To account">
            {/* The group's name says it to assistive technology; this says it on screen. */}
            <span className="add-screen__chips-label" aria-hidden="true">To</span>
            {transferTargets.map((a) => (
              <button key={a.id} type="button" className="add-screen__chip" aria-pressed={a.id === toId}
                onClick={(e) => { setToId((id) => (id === a.id ? '' : a.id)); setToError(null); if (a.id !== toId) reveal(e.currentTarget); }}>
                {a.id === toId && <Check size={16} aria-hidden={true} />}
                {a.name}
              </button>
            ))}
          </div>
          {toError !== null && <p className="add-screen__error" role="alert">{toError}</p>}
        </>
      ) : (
        <div className="add-screen__chips" role="group" aria-label="Category">
          {ranked.map((c) => (
            <button key={c.id} type="button" className="add-screen__chip" aria-pressed={c.id === categoryId}
              onClick={(e) => { setCategoryId((id) => (id === c.id ? '' : c.id)); if (c.id !== categoryId) reveal(e.currentTarget); }}>
              {c.id === categoryId && <Check size={16} aria-hidden={true} />}
              <CategoryChip categoryId={c.id} name={c.name} />
            </button>
          ))}
          <Link className="add-screen__chip" to="/transactions" state={ADD_TRANSACTION_STATE} aria-label="Split across categories">Split…</Link>
        </div>
      )}

      <div className="add-screen__details">
        <button type="button" className="add-screen__detail" aria-expanded={openField === 'date'} aria-controls={PANEL_ID}
          onClick={() => toggle('date')}>{dateLabel}</button>
        {active.length > 1
          ? <button type="button" className="add-screen__detail add-screen__detail--grow" aria-expanded={openField === 'account'} aria-controls={PANEL_ID}
              onClick={() => toggle('account')}>{accountLabel}</button>
          : <span className="add-screen__detail add-screen__detail--grow add-screen__detail--plain">{accountLabel}</span>}
        <button type="button" className={`add-screen__detail add-screen__detail--note${memo.trim() === '' ? ' add-screen__detail--muted' : ''}`}
          aria-expanded={openField === 'note'} aria-controls={PANEL_ID} onClick={() => toggle('note')}>
          {memo.trim() === '' ? 'Add a note' : memo.trim()}
        </button>
      </div>
      <div id={PANEL_ID} className="add-screen__panel">
        {openField === 'date' && (
          <TextField label="Date" type="date" value={date} validation={dateError !== null ? 'invalid' : 'default'} error={dateError ?? undefined}
            onChange={(e) => { setDate(e.target.value); setDateError(null); }} />
        )}
        {openField === 'account' && (
          <SelectField label={isTransfer ? 'From account' : 'Account'} value={account.id} options={active.map((a) => ({ value: a.id, label: a.name }))}
            onChange={(e) => {
              setAccountId(e.target.value);
              if (toId === e.target.value) setToId('');
              setToError(null);
              const currency = active.find((a) => a.id === e.target.value)?.currency ?? account.currency;
              setAmount((current) => acceptAmount(current, currencyDecimals(currency)) ?? '');
            }} />
        )}
        {openField === 'note' && (
          <TextField ref={noteRef} label="Note" value={memo} autoComplete="off" onChange={(e) => setMemo(e.target.value)} />
        )}
      </div>
      </div>

      <div className="add-screen__pad" role="group" aria-label="Number pad">
        {DIGIT_KEYS.map((key) => (
          <Button key={key} variant="ghost" className="add-screen__key" onClick={() => type(amount + key)}>{key}</Button>
        ))}
        {decimals > 0
          ? <Button variant="ghost" className="add-screen__key" aria-label="Decimal point" onClick={() => type(amount + '.')}>.</Button>
          : <span />}
        <Button variant="ghost" className="add-screen__key" onClick={() => type(amount + '0')}>0</Button>
        <Button variant="ghost" className="add-screen__key" aria-label="Delete last digit" onClick={() => setAmount((a) => a.slice(0, -1))}>
          <Delete size={22} aria-hidden={true} />
        </Button>
      </div>

      {saveError !== null && <ErrorNote title="That didn't save" detail={saveError} />}
      <Button ref={saveRef} type="submit" variant="primary" fullWidth={true} className="add-screen__save" disabled={saving}>{saveLabel}</Button>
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
