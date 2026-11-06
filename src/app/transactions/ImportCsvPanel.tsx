import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import type { Account } from '../../domain/ledger/account';
import { Money } from '../../domain/money/money';
import {
  parseCsv,
  suggestDelimiter,
  usesDebitCredit,
  validateColumnMapping,
  type AmountOrientation,
  type ColumnMapping,
  type CsvAmountFormat,
  type CsvDateFormat,
  type CsvDelimiter,
} from '../../import';
import type { ImportBatch } from '../../store/import-repository';
import type { Store } from '../../store';
import { X } from 'lucide-react';
import { Button, Callout, Checkbox, Dialog, IconButton, InfoTip, MoneyText, SelectField, TextField } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import { commitCsvImport, createCsvImportPreview, undoCsvImport, type CsvImportApplicationPreview } from './import-commands';
import { DownloadExcludedButton, PreviewTable, ReviewCounts, ReviewTable } from './ImportReview';
import { loadSavedMapping, saveMapping, type SavedCsvMapping } from './import-preferences';
import './ImportCsvPanel.css';
import { assertFileSize, MAX_IMPORT_FILE_BYTES } from '../../import/limits';

export const LATEST_IMPORT_BATCH_KEY = 'meridian.stage6.latestImportBatchId';
type Step = 'file' | 'map' | 'review' | 'preview';
const STEPS: readonly Step[] = ['file', 'map', 'review', 'preview'];
const POSSIBLE_DUPLICATE_RULE = 'Possible duplicates match a transaction already in this account with the same amount, on the same date or, for one you typed or scanned from a receipt, up to 3 days earlier or later; they are excluded unless you choose to import them.';
const EMPTY_MAPPING: ColumnMapping = { date: '', memo: '', amount: '' };

type MutableMapping = { date: string; memo: string; amount: string; status?: string; externalId?: string; debit?: string; credit?: string };
type Role = keyof MutableMapping;

const DELIMITERS: readonly (readonly [CsvDelimiter, string])[] = [[',', 'Comma (,)'], [';', 'Semicolon (;)'], ['\t', 'Tab']];
const DATE_FORMAT_LABELS: readonly (readonly [CsvDateFormat, string])[] = [
  ['iso-or-us', 'YYYY-MM-DD or MM/DD/YYYY'],
  ['YYYY-MM-DD', 'YYYY-MM-DD'],
  ['MM/DD/YYYY', 'MM/DD/YYYY (month first)'],
  ['DD/MM/YYYY', 'DD/MM/YYYY (day first)'],
  ['DD.MM.YYYY', 'DD.MM.YYYY (day first)'],
  ['YYYY/MM/DD', 'YYYY/MM/DD'],
];
const AMOUNT_FORMAT_LABELS: readonly (readonly [CsvAmountFormat, string])[] = [
  ['plain', 'Plain: -1234.56'],
  ['us-grouped', 'Grouped: $1,234.56 or (1,234.56)'],
  ['eu-grouped', 'European: 1.234,56'],
];

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function getStoredBatchId(): { id: string | null; error: string | null } {
  try { return { id: sessionStorage.getItem(LATEST_IMPORT_BATCH_KEY), error: null }; }
  catch { return { id: null, error: 'Import result recovery is unavailable because session storage could not be read. Your ledger is unaffected.' }; }
}
function storeBatchId(id: string | null): string | null {
  try { id === null ? sessionStorage.removeItem(LATEST_IMPORT_BATCH_KEY) : sessionStorage.setItem(LATEST_IMPORT_BATCH_KEY, id); return null; }
  catch { return 'This import succeeded, but its Undo result cannot be kept across a reload because session storage is unavailable.'; }
}

/**
 * The CSV import wizard is a modal sheet (repository Stage 16): a native
 * `Dialog`, so the ledger behind it is inert, Tab stays inside, Escape cancels
 * (unless a write is in flight) and focus returns to the Import trigger. Each step
 * change moves focus to the new step's heading, because the control that
 * advanced the step no longer exists; a completed import focuses its result.
 */
export function ImportCsvPanel({ store, accounts, reload, openRequest, returnFocus }: { readonly store: Store; readonly accounts: readonly Account[]; readonly reload: () => Promise<void>; readonly openRequest?: number; readonly returnFocus?: () => HTMLElement | null }): ReactElement {
  // Phone (under 768px): "Step 2 of 5", an X, shorter labels, explainers behind Info (issue 139).
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('file');
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState('');
  const [delimiter, setDelimiter] = useState<CsvDelimiter>(',');
  const [delimiterHint, setDelimiterHint] = useState<CsvDelimiter | null>(null);
  const [headers, setHeaders] = useState<readonly string[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [splitColumns, setSplitColumns] = useState(false);
  const [dateFormat, setDateFormat] = useState<CsvDateFormat>('iso-or-us');
  const [amountFormat, setAmountFormat] = useState<CsvAmountFormat>('plain');
  const [remember, setRemember] = useState(true);
  const [saved, setSaved] = useState<SavedCsvMapping | null>(null);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [orientation, setOrientation] = useState<AmountOrientation>('positive-is-income');
  const [include, setInclude] = useState<ReadonlySet<number>>(new Set());
  const [preview, setPreview] = useState<CsvImportApplicationPreview | null>(null);
  const [result, setResult] = useState<ImportBatch | null>(null);
  const [undone, setUndone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const lastStep = useRef<Step | null>(null);
  // Set when the wizard closes because the import was written (focus the result).
  const committed = useRef(false);

  useEffect(() => {
    if (openRequest === undefined || openRequest === 0) return;
    setOpen(true); setStep('file'); setError(null);
  }, [openRequest]);

  // A step change inside the open wizard: the control that advanced it is gone.
  useEffect(() => {
    if (!open) { lastStep.current = null; return; }
    if (lastStep.current !== null && lastStep.current !== step) stepHeadingRef.current?.focus();
    lastStep.current = step;
  }, [open, step]);

  useEffect(() => {
    if (accountId === '' && accounts[0] !== undefined) setAccountId(accounts[0].id);
  }, [accountId, accounts]);

  useEffect(() => {
    const stored = getStoredBatchId(); setStorageWarning(stored.error);
    if (stored.id !== null) void store.importBatches.get(stored.id).then((batch) => {
      if (batch !== undefined) setResult(batch); else setStorageWarning(storeBatchId(null));
    }).catch((e) => setError(`The last import result could not be recovered: ${errorText(e)}`));
  }, [store]);

  const selectedAccount = accounts.find((account) => account.id === accountId);
  const effectiveMapping = useMemo<ColumnMapping>(() => {
    if (!splitColumns) {
      const { debit: _d, credit: _c, ...rest } = mapping as MutableMapping;
      return rest;
    }
    return { ...mapping, amount: '', debit: mapping.debit ?? '', credit: mapping.credit ?? '' };
  }, [mapping, splitColumns]);
  const mappingValidation = useMemo(() => headers.length === 0 ? null : validateColumnMapping(headers, effectiveMapping), [headers, effectiveMapping]);
  const options = ['', ...headers];
  const usedHeaders = Object.values(effectiveMapping).filter((value): value is string => typeof value === 'string' && value !== '');
  const setRole = (role: Role, value: string): void => setMapping((current) => {
    const next = { ...current } as MutableMapping;
    if ((role === 'status' || role === 'externalId' || role === 'debit' || role === 'credit') && value === '') delete next[role]; else next[role] = value;
    return next;
  });

  function parseWith(text: string, sep: CsvDelimiter): void {
    const parsed = parseCsv(text, sep);
    setHeaders(parsed.headers);
    setMapping(EMPTY_MAPPING);
    setSplitColumns(false);
    setDelimiterHint(suggestDelimiter(parsed.headers, sep));
    setSaved(loadSavedMapping(parsed.headers, sep));
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]; if (file === undefined) return;
    setError(null); setPreview(null); setInclude(new Set());
    try {
      assertFileSize(file, MAX_IMPORT_FILE_BYTES, 'Export a shorter date range and import it in parts.');
      const text = await file.text();
      parseWith(text, delimiter);
      setCsv(text); setFileName(file.name); setStep('map');
    } catch (e) { setCsv(''); setHeaders([]); setError(`CSV could not be read: ${errorText(e)}`); }
  }
  function changeDelimiter(value: CsvDelimiter): void {
    setDelimiter(value);
    if (csv === '') return;
    setError(null);
    try { parseWith(csv, value); }
    catch (e) { setHeaders([]); setError(`CSV could not be read with this separator: ${errorText(e)}`); }
  }
  function applySaved(): void {
    if (saved === null) return;
    setMapping(saved.mapping);
    setSplitColumns(usesDebitCredit(saved.mapping));
    setOrientation(saved.orientation);
    setDateFormat(saved.dateFormat);
    setAmountFormat(saved.amountFormat);
  }
  async function buildPreview(nextInclude: ReadonlySet<number>): Promise<void> {
    if (selectedAccount === undefined) return;
    setPreview(await createCsvImportPreview(store, {
      csv, mapping: effectiveMapping, accountId, orientation, currency: selectedAccount.currency,
      delimiter, dateFormat, amountFormat, includePossibleDuplicates: nextInclude,
    }));
  }
  async function validateRows(): Promise<void> {
    if (mappingValidation === null || !mappingValidation.ok || selectedAccount === undefined || busy) return;
    setBusy(true); setError(null);
    try {
      const nextInclude = new Set<number>();
      setInclude(nextInclude);
      await buildPreview(nextInclude);
      if (remember) saveMapping(headers, delimiter, { mapping: effectiveMapping, orientation, dateFormat, amountFormat });
      setStep('review');
    } catch (e) { setError(`CSV validation failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }
  async function toggleInclude(record: number, value: boolean): Promise<void> {
    if (busy) return;
    const next = new Set(include);
    if (value) next.add(record); else next.delete(record);
    setBusy(true); setError(null);
    try { setInclude(next); await buildPreview(next); }
    catch (e) { setError(`CSV validation failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }
  async function commit(): Promise<void> {
    if (preview === null || preview.acceptedCount === 0 || busy) return;
    setBusy(true); setError(null);
    try {
      const batch = await commitCsvImport(store, preview, fileName);
      await reload();
      committed.current = true;
      setResult(batch); setOpen(false); setStorageWarning(storeBatchId(batch.id));
    } catch (e) { setError(`Import failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }
  async function undo(): Promise<void> {
    if (result === null || busy) return;
    setBusy(true); setError(null);
    try { await undoCsvImport(store, result.id); await reload(); setResult(null); setUndone(true); setStorageWarning(storeBatchId(null)); }
    catch (e) { setError(`Undo failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }
  function closeResult(): void {
    setResult(null); setStorageWarning(storeBatchId(null));
    // The result (and its Close button) leaves the page; keep focus on the importer.
    (returnFocus?.() ?? importButtonRef.current)?.focus();
  }

  const roleSelect = (role: Role, label: string, optional: boolean): ReactElement => (
    <SelectField key={role} label={label} value={(effectiveMapping as MutableMapping)[role] ?? ''} onChange={(e) => setRole(role, e.target.value)}
      options={options.map((h) => ({ value: h, label: h || (optional ? 'Not mapped' : 'Select a column'), disabled: h !== '' && (effectiveMapping as MutableMapping)[role] !== h && usedHeaders.includes(h) }))} />
  );

  return <div className="csv-import">
    {openRequest === undefined && <Button ref={importButtonRef} onClick={() => { setOpen(true); setStep('file'); setError(null); }}>Import CSV</Button>}
    {storageWarning !== null && <Callout tone="attention" role="alert">{storageWarning}</Callout>}
    {undone && <p role="status" className="csv-import__result">Import undone</p>}
    {result !== null && <section className="csv-import__result" aria-label="Latest import result">
      <h2 ref={resultHeadingRef} tabIndex={-1}>Import complete</h2><p>{result.acceptedCount} transactions imported</p>
      <p><MoneyText value={Money.fromMinorUnits(result.acceptedTotalCents, result.currency)} sign="signed" testId="result-total" /></p>
      <div className="csv-import__actions"><Button disabled={busy} onClick={() => void undo()}>Undo import</Button><Button disabled={busy} variant="ghost" onClick={closeResult}>Close result</Button></div>
    </section>}
    <Dialog
      open={open}
      label="Import transactions from CSV"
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
      <h2>Import transactions</h2>
      <div className="csv-import__bar">
        {phone
          ? <p className="csv-import__step-count">Step {STEPS.indexOf(step) + 1} of 5</p>
          : <ol className="csv-import__steps" aria-label="Import steps"><li aria-current={step === 'file' ? 'step' : undefined}>1. Select CSV</li><li aria-current={step === 'map' ? 'step' : undefined}>2. Map columns</li><li aria-current={step === 'review' ? 'step' : undefined}>3. Review</li><li aria-current={step === 'preview' ? 'step' : undefined}>4. Preview</li><li>5. Result</li></ol>}
        {phone
          ? <IconButton label="Cancel import" icon={X} disabled={busy} onClick={() => setOpen(false)} />
          : <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel import</Button>}
      </div>
      {error !== null && <Callout tone="negative" role="alert">{error}</Callout>}
      {step === 'file' && <div><h3 ref={stepHeadingRef} tabIndex={-1}>1. Select CSV</h3>
        <SelectField label="Column separator" value={delimiter} onChange={(e) => changeDelimiter(e.target.value as CsvDelimiter)} options={DELIMITERS.map(([value, label]) => ({ value, label }))} />
        <TextField label="CSV file" ref={fileInputRef} type="file" accept=".csv,text/csv" onChange={(e) => void chooseFile(e)} />
        <p>The file is read locally. Its contents are not stored or logged.</p></div>}
      {step === 'map' && <div><h3 ref={stepHeadingRef} tabIndex={-1}>2. Map columns and amount direction</h3><p>File: {fileName}</p>
        {delimiterHint !== null && <Callout role="status">Only one column was found. This file may be separated by {delimiterHint === ';' ? 'semicolons' : delimiterHint === '\t' ? 'tabs' : 'commas'} — change the separator below.</Callout>}
        {saved !== null && <Callout role="note">You have a saved mapping for files with these columns. <Button size="sm" variant="ghost" onClick={applySaved}>Use saved mapping</Button></Callout>}
        <div className="csv-import__mapping">
          <SelectField label="Destination account" value={accountId} onChange={(e) => setAccountId(e.target.value)} options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
          <SelectField label="Column separator" value={delimiter} onChange={(e) => changeDelimiter(e.target.value as CsvDelimiter)} options={DELIMITERS.map(([value, label]) => ({ value, label }))} />
          {roleSelect('date', 'Date column', false)}
          {roleSelect('memo', 'Memo or payee column', false)}
          {!splitColumns && roleSelect('amount', 'Amount column', false)}
          {splitColumns && roleSelect('debit', 'Debit (money out) column', false)}
          {splitColumns && roleSelect('credit', 'Credit (money in) column', false)}
          {roleSelect('status', 'Status column', true)}
          {roleSelect('externalId', 'External ID column', true)}
          <SelectField label="Date format" value={dateFormat} onChange={(e) => setDateFormat(e.target.value as CsvDateFormat)} options={DATE_FORMAT_LABELS.map(([value, label]) => ({ value, label }))} />
          <SelectField label="Amount format" value={amountFormat} onChange={(e) => setAmountFormat(e.target.value as CsvAmountFormat)} options={AMOUNT_FORMAT_LABELS.map(([value, label]) => ({ value, label }))} />
        </div>
        <Checkbox label="Amounts are in separate debit and credit columns" checked={splitColumns} onChange={(e) => setSplitColumns(e.target.checked)} />
        {!splitColumns && <fieldset><legend>Amount orientation</legend><label><input type="radio" checked={orientation === 'positive-is-income'} onChange={() => setOrientation('positive-is-income')} />{phone ? 'Positive = money in' : 'Positive values are money in; negative values are money out'}</label><label><input type="radio" checked={orientation === 'positive-is-expense'} onChange={() => setOrientation('positive-is-expense')} />{phone ? 'Positive = money out' : 'Positive values are money out; negative values are money in'}</label></fieldset>}
        {splitColumns && <Callout role="note">Debit values are money out and credit values are money in. Each row must have exactly one of them; negative values are rejected.</Callout>}
        <Checkbox label={phone ? 'Remember this mapping' : 'Remember this mapping for files with these columns (column names only)'} checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        {mappingValidation !== null && !mappingValidation.ok && <Callout role="note">{splitColumns ? 'Choose distinct columns for date, memo/payee, debit and credit.' : 'Choose distinct columns for date, memo/payee, and amount.'}</Callout>}
        <Button disabled={busy || mappingValidation === null || !mappingValidation.ok || selectedAccount === undefined} onClick={() => void validateRows()}>Validate rows</Button></div>}
      {step === 'review' && preview !== null && <div><h3 ref={stepHeadingRef} tabIndex={-1}>3. Validate and review duplicates</h3><ReviewCounts preview={preview} />{phone
          ? <div className="meridian-with-info"><p>Invalid and duplicate rows are excluded.</p><InfoTip label="excluded rows">Invalid and duplicate rows are automatically excluded and cannot be included.{preview.possibleDuplicateCount > 0 && ` ${POSSIBLE_DUPLICATE_RULE}`}</InfoTip></div>
          : <p>Invalid and duplicate rows are automatically excluded and cannot be included.{preview.possibleDuplicateCount > 0 && ` ${POSSIBLE_DUPLICATE_RULE}`}</p>}<ReviewTable preview={preview} busy={busy} onToggleInclude={(record, value) => void toggleInclude(record, value)} /><div className="csv-import__actions csv-import__actions--sticky"><Button onClick={() => setStep('preview')}>Preview import</Button><DownloadExcludedButton preview={preview} fileName={fileName} /></div></div>}
      {step === 'preview' && preview !== null && selectedAccount !== undefined && <div><h3 ref={stepHeadingRef} tabIndex={-1}>4. Preview</h3><p><strong>{preview.acceptedCount} transactions</strong> to {selectedAccount.name}</p><p>Net total: <MoneyText value={preview.acceptedTotal} sign="signed" testId="import-total" /></p>{phone
          ? <p>All rows are uncategorized. <strong>Excluded rows will not be written.</strong></p>
          : <><p>Statuses are imported as cleared or pending. All rows are uncategorized, with no splits or transfers.</p><p><strong>Excluded rows will not be written.</strong> Accepted rows will be saved in one step.</p></>}<PreviewTable preview={preview} /><div className="csv-import__actions csv-import__actions--sticky"><Button disabled={busy || preview.acceptedCount === 0 || mappingValidation === null || !mappingValidation.ok} onClick={() => void commit()}>{phone ? `Import ${preview.acceptedCount}` : `Import ${preview.acceptedCount} transactions`}</Button></div></div>}
    </Dialog>
  </div>;
}
