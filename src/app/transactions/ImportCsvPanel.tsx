import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import type { Account } from '../../domain/ledger/account';
import { Money } from '../../domain/money/money';
import { parseCsv, validateColumnMapping, type AmountOrientation, type ColumnMapping } from '../../import';
import type { ImportBatch } from '../../store/import-repository';
import type { Store } from '../../store';
import { Button, ConfirmDialog, Dialog, MoneyText } from '../../components/ui';
import { commitCsvImport, createCsvImportPreview, undoCsvImport, type CsvImportApplicationPreview } from './import-commands';
import './ImportCsvPanel.css';

export const LATEST_IMPORT_BATCH_KEY = 'meridian.stage6.latestImportBatchId';
type Step = 'file' | 'map' | 'review' | 'preview';
const EMPTY_MAPPING: ColumnMapping = { date: '', memo: '', amount: '' };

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
 * The import wizard is a modal sheet (Stage 16): a native `Dialog`, so the
 * ledger behind it is inert, Tab stays inside, Escape cancels (unless a write
 * is in flight) and focus returns to "Import CSV". Each step change moves
 * focus to the new step's heading, because the control that advanced the step
 * no longer exists. Undo deletes every transaction the batch wrote (including
 * later edits to them), so it confirms up-front.
 */
export function ImportCsvPanel({ store, accounts, reload }: { readonly store: Store; readonly accounts: readonly Account[]; readonly reload: () => Promise<void> }): ReactElement {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('file');
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState('');
  const [headers, setHeaders] = useState<readonly string[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [orientation, setOrientation] = useState<AmountOrientation>('positive-is-income');
  const [preview, setPreview] = useState<CsvImportApplicationPreview | null>(null);
  const [result, setResult] = useState<ImportBatch | null>(null);
  const [undone, setUndone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const headingId = useId();
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const undoneRef = useRef<HTMLParagraphElement>(null);
  const lastStep = useRef<Step | null>(null);
  // Set when the wizard closes because the import was written (focus the result).
  const committed = useRef(false);
  // Set when the undo was confirmed and done (focus its status).
  const undoDone = useRef(false);

  useEffect(() => {
    if (accountId === '' && accounts[0] !== undefined) setAccountId(accounts[0].id);
  }, [accountId, accounts]);

  useEffect(() => {
    const stored = getStoredBatchId(); setStorageWarning(stored.error);
    if (stored.id !== null) void store.importBatches.get(stored.id).then((batch) => {
      if (batch !== undefined) setResult(batch); else setStorageWarning(storeBatchId(null));
    }).catch((e) => setError(`The last import result could not be recovered: ${errorText(e)}`));
  }, [store]);

  // A step change inside the open wizard: the control that advanced it is gone.
  useEffect(() => {
    if (!open) { lastStep.current = null; return; }
    if (lastStep.current !== null && lastStep.current !== step) stepHeadingRef.current?.focus();
    lastStep.current = step;
  }, [open, step]);

  const selectedAccount = accounts.find((account) => account.id === accountId);
  const mappingValidation = useMemo(() => headers.length === 0 ? null : validateColumnMapping(headers, mapping), [headers, mapping]);
  const options = ['', ...headers];
  const setRole = (role: keyof ColumnMapping, value: string): void => setMapping((current) => {
    const next = { ...current } as { date: string; memo: string; amount: string; status?: string; externalId?: string };
    if ((role === 'status' || role === 'externalId') && value === '') delete next[role]; else next[role] = value;
    return next;
  });

  async function chooseFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]; if (file === undefined) return;
    setError(null); setPreview(null);
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      setCsv(text); setFileName(file.name); setHeaders(parsed.headers); setMapping(EMPTY_MAPPING); setStep('map');
    } catch (e) { setCsv(''); setHeaders([]); setError(`CSV could not be read: ${errorText(e)}`); }
  }
  async function validateRows(): Promise<void> {
    if (mappingValidation === null || !mappingValidation.ok || selectedAccount === undefined || busy) return;
    setBusy(true); setError(null);
    try {
      setPreview(await createCsvImportPreview(store, { csv, mapping, accountId, orientation, currency: selectedAccount.currency })); setStep('review');
    } catch (e) { setError(`CSV validation failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }
  async function commit(): Promise<void> {
    if (preview === null || preview.acceptedCount === 0 || busy) return;
    setBusy(true); setError(null);
    try {
      const batch = await commitCsvImport(store, preview, fileName);
      await reload();
      committed.current = true;
      setResult(batch); setUndone(false); setOpen(false); setStorageWarning(storeBatchId(batch.id));
    } catch (e) { setError(`Import failed: ${errorText(e)}`); }
    finally { setBusy(false); }
  }
  /** The confirmed undo: the existing command, run once. */
  async function undo(): Promise<void> {
    if (result === null || busy) return;
    setBusy(true); setUndoError(null);
    try {
      await undoCsvImport(store, result.id); await reload();
      undoDone.current = true;
      setResult(null); setUndone(true); setConfirmUndo(false); setStorageWarning(storeBatchId(null));
    }
    catch (e) { setUndoError(`Undo failed: ${errorText(e)}. Nothing was changed.`); }
    finally { setBusy(false); }
  }
  function closeResult(): void {
    setResult(null); setStorageWarning(storeBatchId(null));
    // The result (and its Close button) leaves the page; keep focus on the importer.
    importButtonRef.current?.focus();
  }

  return <div className="csv-import">
    <Button ref={importButtonRef} onClick={() => { setOpen(true); setStep('file'); setError(null); setUndone(false); }}>Import CSV</Button>
    {storageWarning !== null && <p role="alert" className="csv-import__warning">{storageWarning}</p>}
    {undone && <p ref={undoneRef} role="status" tabIndex={-1} className="csv-import__result">Import undone</p>}
    {result !== null && <section className="csv-import__result" aria-labelledby={`${headingId}-result`}>
      <h2 id={`${headingId}-result`} ref={resultHeadingRef} tabIndex={-1}>Import complete</h2><p>{result.acceptedCount} transactions imported</p>
      <p><MoneyText value={Money.fromMinorUnits(result.acceptedTotalCents, result.currency)} sign="signed" testId="result-total" /></p>
      <div className="csv-import__actions"><Button disabled={busy} onClick={() => { setUndoError(null); setConfirmUndo(true); }}>Undo import</Button><Button disabled={busy} variant="ghost" onClick={closeResult}>Close result</Button></div>
    </section>}
    <ConfirmDialog
      open={confirmUndo && result !== null}
      title="Undo this import?"
      confirmLabel="Undo import"
      busy={busy}
      error={undoError}
      onCancel={() => setConfirmUndo(false)}
      onConfirm={() => void undo()}
      finalFocus={() => {
        const target = undoDone.current ? undoneRef.current : null;
        undoDone.current = false;
        return target;
      }}
    >
      {result !== null && <>
        <p>The <strong>{result.acceptedCount} transactions</strong> imported from <strong>“{result.sourceName}”</strong> (<MoneyText value={Money.fromMinorUnits(result.acceptedTotalCents, result.currency)} sign="signed" />) are deleted from the ledger — including any edits or categories you gave them since.</p>
        <p>Transactions that were not part of this import are not affected. This cannot be undone.</p>
      </>}
    </ConfirmDialog>
    <Dialog
      open={open}
      labelledBy={headingId}
      onDismiss={() => setOpen(false)}
      dismissible={!busy}
      initialFocus={fileInputRef}
      className="csv-import__panel"
      finalFocus={() => {
        const target = committed.current ? resultHeadingRef.current : null;
        committed.current = false;
        return target;
      }}
    >
      <div className="csv-import__panel-head"><h2 id={headingId}>Import transactions</h2><Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel import</Button></div>
      <ol className="csv-import__steps" aria-label="Import steps"><li aria-current={step === 'file' ? 'step' : undefined}>1. Select CSV</li><li aria-current={step === 'map' ? 'step' : undefined}>2. Map columns</li><li aria-current={step === 'review' ? 'step' : undefined}>3. Review</li><li aria-current={step === 'preview' ? 'step' : undefined}>4. Preview</li><li>5. Result</li></ol>
      {error !== null && <p role="alert" className="csv-import__error">{error}</p>}
      {step === 'file' && <div><h3 ref={stepHeadingRef} tabIndex={-1}>1. Select CSV</h3><label className="csv-import__file">CSV file<input ref={fileInputRef} type="file" accept=".csv,text/csv" onChange={(e) => void chooseFile(e)} /></label><p>The file is read locally. Its contents are not stored or logged.</p></div>}
      {step === 'map' && <div><h3 ref={stepHeadingRef} tabIndex={-1}>2. Map columns and amount direction</h3><p>File: {fileName}</p>
        <div className="csv-import__mapping"><label>Destination account<select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        {([['date','Date column'],['memo','Memo or payee column'],['amount','Amount column'],['status','Status column'],['externalId','External ID column']] as const).map(([role,label]) => <label key={role}>{label}<select value={mapping[role] ?? ''} onChange={(e) => setRole(role,e.target.value)}>{options.map((h) => <option key={h || 'none'} value={h} disabled={h !== '' && mapping[role] !== h && Object.values(mapping).includes(h)}>{h || (role === 'status' || role === 'externalId' ? 'Not mapped' : 'Select a column')}</option>)}</select></label>)}</div>
        <fieldset><legend>Amount orientation</legend><label><input type="radio" checked={orientation === 'positive-is-income'} onChange={() => setOrientation('positive-is-income')} />Positive values are money in; negative values are money out</label><label><input type="radio" checked={orientation === 'positive-is-expense'} onChange={() => setOrientation('positive-is-expense')} />Positive values are money out; negative values are money in</label></fieldset>
        {mappingValidation !== null && !mappingValidation.ok && <p className="csv-import__hint">Choose distinct columns for date, memo/payee, and amount.</p>}
        <Button disabled={busy || mappingValidation === null || !mappingValidation.ok || selectedAccount === undefined} onClick={() => void validateRows()}>Validate rows</Button></div>}
      {step === 'review' && preview !== null && <div><h3 ref={stepHeadingRef} tabIndex={-1}>3. Validate and review duplicates</h3><div className="csv-import__counts"><span>Accepted {preview.acceptedCount}</span><span>Invalid {preview.invalidCount}</span><span>Duplicate {preview.duplicateCount}</span><span>Excluded {preview.excludedCount}</span></div><p>Invalid and duplicate rows are automatically excluded and cannot be included.</p><ReviewTable preview={preview} /><Button onClick={() => setStep('preview')}>Preview import</Button></div>}
      {step === 'preview' && preview !== null && selectedAccount !== undefined && <div><h3 ref={stepHeadingRef} tabIndex={-1}>4. Preview</h3><p><strong>{preview.acceptedCount} transactions</strong> to {selectedAccount.name}</p><p>Signed total: <MoneyText value={preview.acceptedTotal} sign="signed" testId="import-total" /></p><p>Statuses are imported as cleared or pending. All rows are uncategorized, with no splits or transfers.</p><p><strong>Excluded rows will not be written.</strong> Accepted rows will be written together atomically.</p><PreviewTable preview={preview} /><Button disabled={busy || preview.acceptedCount === 0 || mappingValidation === null || !mappingValidation.ok} onClick={() => void commit()}>Import {preview.acceptedCount} transactions</Button></div>}
    </Dialog>
  </div>;
}

function ReviewTable({ preview }: { readonly preview: CsvImportApplicationPreview }): ReactElement {
  return <div className="csv-import__table-wrap"><table><thead><tr><th>Source</th><th>Memo / record</th><th>Status</th><th>Reason</th></tr></thead><tbody>{preview.rows.map((row) => {
    const invalid = 'reasons' in row; const duplicate = 'duplicateOf' in row;
    return <tr key={row.source.record}><td>Record {row.source.record} · line {row.source.line}</td><td>{invalid ? row.fields.join(' | ') : row.transaction.memo}</td><td>{invalid ? 'Invalid — excluded' : duplicate ? 'Duplicate — excluded' : 'Accepted'}</td><td>{invalid ? row.reasons.join('; ') : duplicate ? (row.duplicateOf === 'same-file' ? 'Duplicate in same file' : 'Already imported') : 'Will be imported'}</td></tr>;
  })}</tbody></table></div>;
}
function PreviewTable({ preview }: { readonly preview: CsvImportApplicationPreview }): ReactElement {
  return <div className="csv-import__table-wrap"><table><thead><tr><th>Source</th><th>Date</th><th>Memo / payee</th><th>Status</th><th>Amount</th></tr></thead><tbody>{preview.groups.accepted.map((row) => <tr key={row.source.record}><td>Record {row.source.record} · line {row.source.line}</td><td>{String(row.transaction.date)}</td><td>{row.transaction.memo}</td><td>{row.transaction.status === 'pending' ? 'Pending' : 'Cleared'}</td><td><MoneyText value={row.transaction.amount} sign="auto" /></td></tr>)}</tbody></table></div>;
}
