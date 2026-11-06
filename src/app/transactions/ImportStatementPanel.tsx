/**
 * Statement import (roadmap Stage 13): OFX, QFX and QIF files.
 *
 * The same review-before-write journey as the CSV import — choose a file, pick
 * the destination (an existing account, or a new account created from the
 * statement's own account details), validate, review exclusions and possible
 * duplicates, preview the exact signed total, commit one atomic batch, undo
 * it. After an OFX import that carries the bank's ledger balance, an honest
 * reconciliation line compares it with Meridian's cleared balance on the same
 * date; nothing is adjusted automatically.
 *
 * Like the CSV wizard, the statement wizard is a modal `Dialog` (repository
 * Stage 16): Escape cancels unless a write is in flight, focus starts on the
 * file field, moves to each new step's heading, and returns to the trigger
 * (or to the result after a completed import).
 */

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import type { Account, AccountType } from '../../domain/ledger/account';
import { Money } from '../../domain/money/money';
import {
  looksLikeOfx,
  looksLikeQif,
  maskedAccountId,
  ofxAmount,
  ofxDate,
  parseOfx,
  parseQif,
  suggestedAccountType,
  type OfxStatement,
  type ParsedOfx,
  type ParsedQif,
  type QifDateOrder,
} from '../../import';
import type { ImportBatch } from '../../store/import-repository';
import type { Store } from '../../store';
import { X } from 'lucide-react';
import { Button, Callout, Dialog, IconButton, InfoTip, MoneyText, SelectField, TextField } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import {
  commitImport,
  createOfxImportPreview,
  createQifImportPreview,
  createStatementAccount,
  reconcileStatement,
  undoImport,
  type ImportApplicationPreview,
  type StatementReconciliation,
} from './import-commands';
import { DownloadExcludedButton, PreviewTable, ReviewCounts, ReviewTable } from './ImportReview';
import './ImportCsvPanel.css';
import { assertFileSize, MAX_IMPORT_FILE_BYTES } from '../../import/limits';
import { DateText } from '../format/DateText';
import { accountTypeLabel } from '../format/account-types';

export const LATEST_STATEMENT_BATCH_KEY = 'meridian.stage13.latestStatementBatchId';
type Step = 'file' | 'setup' | 'review' | 'preview';
type Source = { readonly kind: 'ofx'; readonly parsed: ParsedOfx } | { readonly kind: 'qif'; readonly parsed: ParsedQif };
const NEW_ACCOUNT = '__new__';
const ACCOUNT_TYPES: readonly AccountType[] = ['checking', 'savings', 'credit', 'cash', 'liability', 'investment'];

const DUPLICATE_RULE = (account: string | undefined): string =>
  `Invalid and duplicate rows are excluded and cannot be included. Possible duplicates match a transaction already in ${account ?? 'this account'} with the same amount, on the same date or, for one you typed or scanned from a receipt, up to 3 days earlier or later; they are excluded unless you choose to import them.`;
function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function readStored(): string | null { try { return sessionStorage.getItem(LATEST_STATEMENT_BATCH_KEY); } catch { return null; } }
function writeStored(id: string | null): void {
  try { if (id === null) sessionStorage.removeItem(LATEST_STATEMENT_BATCH_KEY); else sessionStorage.setItem(LATEST_STATEMENT_BATCH_KEY, id); } catch { /* recovery after reload is best-effort */ }
}

function defaultAccountName(parsed: ParsedOfx, statement: OfxStatement): string {
  const who = parsed.institution ?? (statement.kind === 'credit-card' ? 'Credit card' : 'Bank');
  const kind = statement.kind === 'credit-card' ? 'card' : (statement.accountType ?? 'account').toLowerCase();
  return `${who} ${kind} ${maskedAccountId(statement.accountId)}`.trim();
}

function periodText(statement: OfxStatement): string {
  try {
    if (statement.startDate !== undefined && statement.endDate !== undefined) {
      return `${ofxDate(statement.startDate)} to ${ofxDate(statement.endDate)}`;
    }
  } catch { /* an unreadable period is simply not shown */ }
  return 'period not stated';
}

export function ImportStatementPanel({ store, accounts, reload, openRequest, returnFocus }: { readonly store: Store; readonly accounts: readonly Account[]; readonly reload: () => Promise<void>; readonly openRequest?: number; readonly returnFocus?: () => HTMLElement | null }): ReactElement {
  // Phone (under 768px): "Step 2 of 5", an X, shorter labels, explainers behind Info (issue 139).
  const phone = useIsPhone();
  const activeAccounts = useMemo(() => accounts.filter((a) => !(a.archived ?? false)), [accounts]);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('file');
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const lastStep = useRef<Step | null>(null);
  // Set when the wizard closes because the import was written (focus the result).
  const committed = useRef(false);

  // A step change inside the open wizard: the control that advanced it is gone.
  useEffect(() => {
    if (!open) { lastStep.current = null; return; }
    if (lastStep.current !== null && lastStep.current !== step) stepHeadingRef.current?.focus();
    lastStep.current = step;
  }, [open, step]);
  const [fileName, setFileName] = useState('');
  const [source, setSource] = useState<Source | null>(null);
  const [statementIndex, setStatementIndex] = useState(0);
  const [destination, setDestination] = useState(activeAccounts[0]?.id ?? NEW_ACCOUNT);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<AccountType>('checking');
  const [dateOrder, setDateOrder] = useState<QifDateOrder>('month-first');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [include, setInclude] = useState<ReadonlySet<number>>(new Set());
  const [preview, setPreview] = useState<ImportApplicationPreview | null>(null);
  const [result, setResult] = useState<ImportBatch | null>(null);
  const [reconciliation, setReconciliation] = useState<StatementReconciliation | null>(null);
  const [undone, setUndone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = readStored();
    if (id !== null) void store.importBatches.get(id).then((batch) => {
      if (batch !== undefined) setResult(batch); else writeStored(null);
    }).catch(() => writeStored(null));
  }, [store]);

  const statement = source?.kind === 'ofx' ? source.parsed.statements[statementIndex] : undefined;
  const destinationAccount = accounts.find((a) => a.id === (accountId ?? destination));
  const currency = destination === NEW_ACCOUNT
    ? (statement?.currency?.toUpperCase() ?? activeAccounts[0]?.currency ?? 'USD')
    : (accounts.find((a) => a.id === destination)?.currency ?? 'USD');

  function reset(): void {
    setStep('file'); setError(null); setPreview(null); setSource(null); setAccountId(null); setInclude(new Set()); setReconciliation(null);
  }

  useEffect(() => {
    if (openRequest === undefined || openRequest === 0) return;
    setOpen(true); reset();
  }, [openRequest]);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]; if (file === undefined) return;
    setError(null); setPreview(null); setAccountId(null); setInclude(new Set());
    try {
      assertFileSize(file, MAX_IMPORT_FILE_BYTES, 'Download a shorter date range from your bank and import it in parts.');
      const text = await file.text();
      let next: Source;
      if (looksLikeOfx(text)) next = { kind: 'ofx', parsed: parseOfx(text) };
      else if (looksLikeQif(text)) next = { kind: 'qif', parsed: parseQif(text) };
      else throw new Error('this is not an OFX, QFX or QIF statement');
      setSource(next); setFileName(file.name); setStatementIndex(0);
      if (next.kind === 'ofx') {
        const first = next.parsed.statements[0]!;
        setNewName(defaultAccountName(next.parsed, first));
        setNewType(suggestedAccountType(first));
      } else {
        setNewName(`Imported ${next.parsed.type.toLowerCase()} account`);
        setNewType(next.parsed.type === 'Credit card' ? 'credit' : next.parsed.type === 'Other liability' ? 'liability' : next.parsed.type === 'Cash' ? 'cash' : 'checking');
      }
      // Default to the first active account (accounts may have loaded after mount).
      setDestination(activeAccounts[0]?.id ?? NEW_ACCOUNT);
      setStep('setup');
    } catch (e) { setSource(null); setError(`Statement could not be read: ${errorText(e)}`); }
  }

  function selectStatement(index: number): void {
    setStatementIndex(index);
    if (source?.kind === 'ofx') {
      const s = source.parsed.statements[index]!;
      setNewName(defaultAccountName(source.parsed, s));
      setNewType(suggestedAccountType(s));
    }
  }

  async function buildPreview(targetId: string, targetCurrency: string, nextInclude: ReadonlySet<number>): Promise<void> {
    if (source === null) return;
    const built = source.kind === 'ofx'
      ? await createOfxImportPreview(store, { statement: source.parsed.statements[statementIndex]!, accountId: targetId, currency: targetCurrency, includePossibleDuplicates: nextInclude })
      : await createQifImportPreview(store, { parsed: source.parsed, accountId: targetId, dateOrder, currency: targetCurrency, includePossibleDuplicates: nextInclude });
    setPreview(built);
  }

  async function validate(): Promise<void> {
    if (source === null || busy) return;
    setBusy(true); setError(null);
    try {
      let targetId = accountId ?? destination;
      let targetCurrency = currency;
      if (destination === NEW_ACCOUNT && accountId === null) {
        // Check the statement against the ledger before creating anything, so
        // a file Meridian cannot import never leaves an empty account behind.
        // The ledger is single-currency: a new account must share its currency.
        const ledgerCurrency = accounts[0]?.currency;
        if (ledgerCurrency !== undefined && targetCurrency !== ledgerCurrency) {
          throw new Error(`the statement is in ${targetCurrency} but your ledger is in ${ledgerCurrency}; currencies are never converted`);
        }
        targetId = await createStatementAccount(store, { name: newName, type: newType, currency: targetCurrency });
        setAccountId(targetId);
        await reload();
      } else {
        targetCurrency = accounts.find((a) => a.id === targetId)?.currency ?? targetCurrency;
      }
      const nextInclude = new Set<number>();
      setInclude(nextInclude);
      await buildPreview(targetId, targetCurrency, nextInclude);
      setStep('review');
    } catch (e) { setError(`Statement validation failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }

  async function toggleInclude(record: number, value: boolean): Promise<void> {
    const targetId = accountId ?? destination;
    const target = accounts.find((a) => a.id === targetId);
    if (busy || target === undefined) return;
    const next = new Set(include);
    if (value) next.add(record); else next.delete(record);
    setBusy(true); setError(null);
    try { setInclude(next); await buildPreview(targetId, target.currency, next); }
    catch (e) { setError(`Statement validation failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }

  async function commit(): Promise<void> {
    if (preview === null || preview.acceptedCount === 0 || busy) return;
    setBusy(true); setError(null);
    try {
      const batch = await commitImport(store, preview, fileName);
      await reload();
      writeStored(batch.id);
      committed.current = true;
      setResult(batch); setUndone(false); setOpen(false);
      setReconciliation(null);
      if (statement?.ledgerBalance !== undefined && statement.ledgerBalanceDate !== undefined) {
        try {
          const balance = ofxAmount(statement.ledgerBalance, batch.currency);
          setReconciliation(await reconcileStatement(store, batch.accountId, balance, ofxDate(statement.ledgerBalanceDate)));
        } catch { /* an unreadable bank balance just means no reconciliation line */ }
      }
    } catch (e) { setError(`Import failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }

  async function undo(): Promise<void> {
    if (result === null || busy) return;
    setBusy(true); setError(null);
    try { await undoImport(store, result.id); await reload(); setResult(null); setReconciliation(null); setUndone(true); writeStored(null); }
    catch (e) { setError(`Undo failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }

  return <div className="csv-import">
    {openRequest === undefined && <Button ref={importButtonRef} onClick={() => { setOpen(true); reset(); }}>Import OFX / QFX / QIF</Button>}
    {undone && <p role="status" className="csv-import__result">Statement import undone</p>}
    {result !== null && <section className="csv-import__result" aria-label="Latest statement import result">
      <h2 ref={resultHeadingRef} tabIndex={-1}>Statement imported</h2>
      <p>{result.acceptedCount} transactions imported from {result.sourceName}</p>
      <p><MoneyText value={Money.fromMinorUnits(result.acceptedTotalCents, result.currency)} sign="signed" testId="statement-result-total" /></p>
      {reconciliation !== null && (
        <p data-testid="statement-reconciliation">
          {reconciliation.difference.isZero()
            ? <>Reconciled: the bank's balance on <DateText value={String(reconciliation.asOf)} /> (<MoneyText value={reconciliation.statementBalance} sign="auto" />) equals Meridian's cleared balance.</>
            : <>The bank's balance on <DateText value={String(reconciliation.asOf)} /> is <MoneyText value={reconciliation.statementBalance} sign="auto" />; Meridian's cleared balance is <MoneyText value={reconciliation.ledgerCleared} sign="auto" /> — a difference of <MoneyText value={reconciliation.difference} sign="signed" />. Transactions before this statement, or an opening balance, may be missing. Nothing was adjusted.</>}
        </p>
      )}
      <div className="csv-import__actions">
        <Button disabled={busy} onClick={() => void undo()}>Undo statement import</Button>
        <Button disabled={busy} variant="ghost" onClick={() => { setResult(null); setReconciliation(null); writeStored(null); (returnFocus?.() ?? importButtonRef.current)?.focus(); }}>Close</Button>
      </div>
    </section>}
    <Dialog
      open={open}
      label="Import a bank statement"
      onDismiss={() => setOpen(false)}
      dismissible={!busy}
      initialFocus={fileInputRef}
      className="csv-import__panel"
      finalFocus={() => {
        const target = committed.current ? resultHeadingRef.current : (returnFocus?.() ?? null);
        committed.current = false;
        return target;
      }}
    >
      <h2>Import a bank statement</h2>
      <div className="csv-import__bar">
        {phone
          ? <p className="csv-import__step-count">Step {(['file', 'setup', 'review', 'preview'] as const).indexOf(step) + 1} of 5</p>
          : <ol className="csv-import__steps" aria-label="Statement import steps"><li aria-current={step === 'file' ? 'step' : undefined}>1. Select file</li><li aria-current={step === 'setup' ? 'step' : undefined}>2. Destination</li><li aria-current={step === 'review' ? 'step' : undefined}>3. Review</li><li aria-current={step === 'preview' ? 'step' : undefined}>4. Preview</li><li>5. Result</li></ol>}
        {phone
          ? <IconButton label="Cancel statement import" icon={X} disabled={busy} onClick={() => setOpen(false)} />
          : <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel statement import</Button>}
      </div>
      {error !== null && <Callout tone="negative" role="alert">{error}</Callout>}
      {step === 'file' && <div><h3 ref={stepHeadingRef} tabIndex={-1}>1. Select a statement</h3>
        <TextField label="Statement file (OFX, QFX or QIF)" ref={fileInputRef} type="file" accept=".ofx,.qfx,.qif,application/x-ofx,application/vnd.intu.qfx,application/qif" onChange={(e) => void chooseFile(e)} />
        <p>The file is read on this device only. Its contents are not stored, logged or sent anywhere.</p></div>}
      {step === 'setup' && source !== null && <div><h3 ref={stepHeadingRef} tabIndex={-1}>2. Choose where the transactions go</h3>
        <p>File: {fileName} · {source.kind === 'ofx' ? `OFX (${source.parsed.version === 'xml' ? 'XML' : 'SGML'})` : `QIF · ${source.parsed.type}`}</p>
        {source.kind === 'ofx' && source.parsed.statements.length > 1 && (
          <SelectField label="Statement in this file" value={statementIndex} onChange={(e) => selectStatement(Number(e.target.value))}
            options={source.parsed.statements.map((s) => ({ value: String(s.index), label: `${s.kind === 'credit-card' ? 'Credit card' : (s.accountType ?? 'Bank')} ${maskedAccountId(s.accountId)} · ${s.transactions.length} transactions` }))} />
        )}
        {statement !== undefined && (
          <dl className="csv-import__facts" data-testid="statement-facts">
            <div><dt>Account</dt><dd>{statement.kind === 'credit-card' ? 'Credit card' : (statement.accountType ?? 'Bank account')} {maskedAccountId(statement.accountId)}</dd></div>
            <div><dt>Institution</dt><dd>{source.kind === 'ofx' ? (source.parsed.institution ?? 'Not stated') : '—'}</dd></div>
            <div><dt>Currency</dt><dd>{statement.currency ?? 'Not stated'}</dd></div>
            <div><dt>Period</dt><dd>{periodText(statement)}</dd></div>
            <div><dt>Transactions</dt><dd>{statement.transactions.length}</dd></div>
          </dl>
        )}
        {source.kind === 'qif' && <p>{source.parsed.records.length} records in a {source.parsed.type.toLowerCase()} register.</p>}
        <div className="csv-import__mapping">
          <SelectField label="Destination account" value={destination} disabled={accountId !== null} onChange={(e) => setDestination(e.target.value)}
            options={[...activeAccounts.map((a) => ({ value: a.id, label: a.name })), { value: NEW_ACCOUNT, label: 'Create a new account from this statement' }]} />
          {destination === NEW_ACCOUNT && accountId === null && <>
            <TextField label="New account name" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <SelectField label="New account type" value={newType} onChange={(e) => setNewType(e.target.value as AccountType)} options={ACCOUNT_TYPES.map((t) => ({ value: t, label: accountTypeLabel(t) }))} />
          </>}
        </div>
        {source.kind === 'ofx' && (phone
          ? <div className="meridian-with-info"><p>How OFX amounts are read</p><InfoTip label="OFX amounts">In OFX files the bank shows money in as positive and money out as negative. Every row is a posted (cleared) transaction and the bank's transaction id prevents re-imports.</InfoTip></div>
          : <Callout role="note">In OFX files the bank shows money in as positive and money out as negative. Every row is a posted (cleared) transaction and the bank's transaction id prevents re-imports.</Callout>)}
        {source.kind === 'qif' && <fieldset><legend>Date order in this file</legend>
          <label><input type="radio" checked={dateOrder === 'month-first'} onChange={() => setDateOrder('month-first')} />Month first (MM/DD/YYYY)</label>
          <label><input type="radio" checked={dateOrder === 'day-first'} onChange={() => setDateOrder('day-first')} />Day first (DD/MM/YYYY)</label>
        </fieldset>}
        {source.kind === 'qif' && (phone
          ? <div className="meridian-with-info"><p>How QIF amounts are read</p><InfoTip label="QIF amounts">In QIF files, positive amounts are money into the account. QIF has no pending state, so rows import as cleared.</InfoTip></div>
          : <Callout role="note">In QIF files, positive amounts are money into the account. QIF has no pending state, so rows import as cleared.</Callout>)}
        <Button disabled={busy || (destination === NEW_ACCOUNT && accountId === null && newName.trim() === '')} onClick={() => void validate()}>Validate statement</Button>
      </div>}
      {step === 'review' && preview !== null && <div><h3 ref={stepHeadingRef} tabIndex={-1}>3. Review</h3><ReviewCounts preview={preview} />
        {phone
          ? <div className="meridian-with-info"><p>Invalid and duplicate rows are excluded.</p><InfoTip label="excluded rows">{DUPLICATE_RULE(destinationAccount?.name)}</InfoTip></div>
          : <p>{DUPLICATE_RULE(destinationAccount?.name)}</p>}
        <ReviewTable preview={preview} busy={busy} onToggleInclude={(record, value) => void toggleInclude(record, value)} />
        <div className="csv-import__actions csv-import__actions--sticky"><Button onClick={() => setStep('preview')}>Preview statement import</Button><DownloadExcludedButton preview={preview} fileName={fileName} /></div></div>}
      {step === 'preview' && preview !== null && <div><h3 ref={stepHeadingRef} tabIndex={-1}>4. Preview</h3>
        <p><strong>{preview.acceptedCount} transactions</strong> to {destinationAccount?.name ?? 'the new account'}</p>
        <p>Net total: <MoneyText value={preview.acceptedTotal} sign="signed" testId="statement-import-total" /></p>
        {phone
          ? <p>All rows are uncategorized. <strong>Excluded rows will not be written.</strong></p>
          : <p>All rows are uncategorized, with no splits or transfers. <strong>Excluded rows will not be written.</strong> Accepted rows are saved in one step and can be undone.</p>}
        <PreviewTable preview={preview} />
        <div className="csv-import__actions csv-import__actions--sticky"><Button disabled={busy || preview.acceptedCount === 0} onClick={() => void commit()}>{phone ? `Import ${preview.acceptedCount}` : `Import ${preview.acceptedCount} statement transactions`}</Button></div></div>}
    </Dialog>
  </div>;
}
