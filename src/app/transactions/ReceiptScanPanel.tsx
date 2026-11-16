/**
 * Scan a receipt into a transaction.
 *
 * Steps: choose a photo or PDF → (optionally) send it to the AI provider the
 * person set up, after naming where it goes and asking consent once per
 * session → review the pre-filled form → if it looks like a transaction
 * already in the ledger, decide what to do → saved. Nothing reaches the
 * ledger without the person submitting the form, and with no provider (or
 * when reading fails) the same form is filled in by hand.
 *
 * The receipt image is held in memory only while the dialog is open; it is
 * never stored.
 */

import { useEffect, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { AI_PROVIDERS, aiSettingsStore, readReceipt, readiness, useAiSettings, type AiSettingsStore, type ReceiptReaderDeps } from '../../ai';
import type { Category } from '../../domain/categorization/category';
import type { Account } from '../../domain/ledger/account';
import { calendarDate } from '../../domain/ledger/calendar-date';
import type { Transaction } from '../../domain/ledger/transaction';
import { isPdf, prepareReceiptFile, type ReceiptFile, type ReceiptReading } from '../../receipts';
import type { Store } from '../../store';
import { Link } from 'react-router';
import { Camera, Keyboard, Upload, X } from 'lucide-react';
import { Button, Callout, Dialog, IconButton } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import { ReceiptDuplicateChoice, type DuplicateDecision } from './ReceiptDuplicateChoice';
import { ReceiptReviewForm, type ReceiptReviewValues } from './ReceiptReviewForm';
import {
  fillMissingFromReceipt,
  findReceiptDuplicatesInStore,
  saveReceiptTransaction,
  suggestReceiptCategory,
  type CategorySuggestion,
} from './receipt-commands';
import './ReceiptScan.css';
import './AddTyping.css';

export const LAST_RECEIPT_ACCOUNT_KEY = 'meridian.receipts.lastAccount.v1';

type Step = 'file' | 'send' | 'review' | 'duplicates' | 'done';

export interface ReceiptScanPanelProps {
  readonly store: Store;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly reload: () => void | Promise<void>;
  readonly settingsStore?: AiSettingsStore;
  readonly openRequest?: number;
  readonly onType?: () => void;
  /** The page owns the trigger (phone: it sits in More); the panel only opens on `openRequest`. */
  readonly hideTrigger?: boolean;
  /** The trigger's weight; the ledger header makes it quiet. */
  readonly triggerVariant?: 'secondary' | 'ghost';
  /** The add form's trigger may be removed when switching to scanning. */
  readonly returnFocus?: () => HTMLElement | null;
  /** Test seams. */
  readonly readerDeps?: ReceiptReaderDeps;
  readonly prepareFile?: (file: File) => Promise<ReceiptFile>;
}

function readLastAccount(): string {
  try { return localStorage.getItem(LAST_RECEIPT_ACCOUNT_KEY) ?? ''; } catch { return ''; }
}
function writeLastAccount(id: string): void {
  try { localStorage.setItem(LAST_RECEIPT_ACCOUNT_KEY, id); } catch { /* remembered for this page only */ }
}
function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

export function ReceiptScanPanel({ store, accounts, categories, reload, settingsStore, openRequest, onType, hideTrigger = false, triggerVariant = 'secondary', returnFocus, readerDeps, prepareFile = prepareReceiptFile }: ReceiptScanPanelProps): ReactElement {
  // Phone (under 768px): icons for Type and Cancel, fewer words (issue 139).
  const phone = useIsPhone();
  const aiStore = settingsStore ?? aiSettingsStore();
  const settings = useAiSettings(aiStore);
  const ready = readiness(settings);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('file');
  const [file, setFile] = useState<ReceiptFile | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [reading, setReading] = useState<ReceiptReading>({});
  const [readNote, setReadNote] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<CategorySuggestion | undefined>(undefined);
  const [values, setValues] = useState<ReceiptReviewValues | null>(null);
  const [matches, setMatches] = useState<readonly Transaction[]>([]);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);

  // Release the preview when the image changes or the dialog closes.
  useEffect(() => () => { if (previewUrl !== null) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  useEffect(() => { if (open && step !== 'file') headingRef.current?.focus(); }, [open, step]);

  function reset(): void {
    setStep('file'); setFile(null); setFileName(null); setPreviewUrl(null); setConsent(false); setReading({}); setReadNote(null);
    setSuggestion(undefined); setValues(null); setMatches([]); setOutcome(null); setBusy(false); setError(null);
  }
  function close(): void { setOpen(false); reset(); }

  // Opened from the add form ("Scan a receipt instead"), whose button is gone by close time.
  const [viaRequest, setViaRequest] = useState(false);
  useEffect(() => {
    if (openRequest === undefined || openRequest === 0) return;
    reset(); setViaRequest(true); setOpen(true);
  }, [openRequest]);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (chosen === undefined) return;
    setBusy(true); setError(null); setFileName(chosen.name);
    try {
      const prepared = await prepareFile(chosen);
      setFile(prepared);
      setPreviewUrl(isPdf(chosen) ? null : URL.createObjectURL(chosen));
      setStep('send');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function startReview(next: ReceiptReading, note: string | null): Promise<void> {
    setReading(next);
    setReadNote(note);
    setSuggestion(await suggestReceiptCategory(store, next.merchant));
    setStep('review');
  }

  async function readWithProvider(): Promise<void> {
    if (file === null || (ready.state !== 'ready' && ready.state !== 'needs-consent')) return;
    if (ready.state === 'needs-consent') {
      if (!consent) return;
      aiStore.grantConsent(ready.provider, ready.model.id);
    }
    setBusy(true); setError(null);
    try {
      const result = await readReceipt({ provider: ready.provider, model: ready.model, apiKey: ready.apiKey, file }, readerDeps);
      // Phone: no note after a good read; the step heading already says "Check the details".
      await startReview(result, Object.keys(result).length === 0 ? 'Nothing could be read from this receipt. Enter the details yourself.' : phone ? null : 'Check every field against the receipt before saving.');
    } catch (caught) {
      await startReview({}, `The receipt could not be read: ${errorText(caught)} Enter the details yourself.`);
    } finally {
      setBusy(false);
    }
  }

  async function save(next: ReceiptReviewValues): Promise<void> {
    const saved = await saveReceiptTransaction(store, {
      accountId: next.accountId, date: next.date, amount: next.amount, kind: next.kind, status: next.status,
      ...(next.categoryId !== '' ? { categoryId: next.categoryId } : {}),
      ...(next.memo !== '' ? { memo: next.memo } : {}),
    }, suggestion);
    writeLastAccount(next.accountId);
    await reload();
    setOutcome(`Saved ${saved.amount.abs().toDecimalString()} ${saved.amount.currency}${saved.memo !== undefined ? ` at ${saved.memo}` : ''} on ${saved.date}.`);
    setFile(null); setPreviewUrl(null);
    setStep('done');
  }

  async function check(next: ReceiptReviewValues): Promise<void> {
    setBusy(true); setError(null);
    try {
      const found = await findReceiptDuplicatesInStore(store, { accountId: next.accountId, date: calendarDate(next.date), amount: next.amount });
      setValues(next);
      if (found.length === 0) await save(next);
      else { setMatches(found); setStep('duplicates'); }
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: DuplicateDecision): Promise<void> {
    if (values === null) return;
    setBusy(true); setError(null);
    try {
      if (decision.action === 'add') {
        await save(values);
        return;
      }
      if (decision.action === 'skip') {
        setOutcome('Not added: this purchase was already recorded.');
      } else {
        const filled = await fillMissingFromReceipt(store, decision.transactionId, {
          ...(values.memo !== '' ? { memo: values.memo } : {}),
          ...(values.categoryId !== '' ? { categoryId: values.categoryId } : {}),
        }, suggestion);
        writeLastAccount(values.accountId);
        await reload();
        setOutcome(filled === undefined
          ? 'Nothing was filled in: that transaction already has a memo and category (or cannot take one). Nothing was added.'
          : `Filled in the empty details of the transaction dated ${filled.date}. Nothing was added.`);
      }
      setFile(null); setPreviewUrl(null);
      setStep('done');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  const accountName = accounts.find((a) => a.id === values?.accountId)?.name ?? 'this account';
  const what = file?.kind === 'pdf' ? 'PDF' : 'photo';

  function sendStep(): ReactElement {
    const manual = <Button disabled={busy} onClick={() => void startReview({}, null)}>Enter details myself</Button>;
    if (ready.state === 'no-provider' || ready.state === 'no-key' || ready.state === 'no-model') {
      return <>
        {phone
          ? <p>No AI provider is set up, so the details will not be read for you. You can set one up in <Link to="/settings/ai-providers">Settings, under AI providers</Link>, or enter the details yourself now.</p>
          : <p>No AI provider is set up, so the details will not be read for you. You can set one up in Settings, under AI providers, or enter the details yourself now.</p>}
        <div className="txn-form__actions">{manual}</div>
      </>;
    }
    const provider = AI_PROVIDERS[ready.provider];
    if (file?.kind === 'pdf' && !ready.model.readsPdf) {
      return <>
        <p>{ready.model.label} cannot read PDFs itself, so this PDF will not be sent. Choose a model marked "reads PDFs" in Settings, scan a photo instead, or enter the details yourself.</p>
        <div className="txn-form__actions">{manual}</div>
      </>;
    }
    return <>
      <p>To read it, this {what} will be sent to <strong>{provider.label} → {ready.model.label}</strong>. It is seen by {provider.recipients}</p>
      {file?.kind === 'pdf'
        ? <p>A PDF is sent exactly as you chose it. Unlike a photo, nothing is removed from it: its text, and details inside the file such as the author and any embedded images, all go too.</p>
        : <p>The photo is shrunk and re-saved on this device first, which removes hidden details such as the location.</p>}
      {ready.state === 'needs-consent' && (
        <label className="receipt-scan__consent">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          I agree to send receipts to {provider.label} ({ready.model.label}) for {phone ? 'this session' : 'the rest of this browser session'}
        </label>
      )}
      <div className="txn-form__actions">
        <Button variant="primary" disabled={busy || (ready.state === 'needs-consent' && !consent)} onClick={() => void readWithProvider()}>{busy ? 'Reading receipt…' : 'Read receipt'}</Button>
        {manual}
      </div>
    </>;
  }

  const headings: Record<Step, string> = {
    file: 'Choose a receipt',
    send: 'Read the receipt',
    review: 'Check the details',
    duplicates: 'Possible duplicate',
    done: 'Receipt done',
  };

  return <div className="receipt-scan">
    {!hideTrigger && <Button variant={triggerVariant} onClick={() => { reset(); setViaRequest(false); setOpen(true); }}>Scan receipt</Button>}
    <Dialog open={open} label="Scan a receipt" onDismiss={close} dismissible={!busy} initialFocus={photoRef}
      {...(returnFocus !== undefined && viaRequest ? { finalFocus: returnFocus } : {})} className="receipt-scan__panel">
      <div className="receipt-scan__head">
        <h2>Scan a receipt</h2>
        <div className="receipt-type-actions">
          {onType !== undefined && (phone
            ? <IconButton label="Type instead" icon={Keyboard} disabled={busy} onClick={() => { close(); onType(); }} />
            : <Button variant="secondary" disabled={busy} onClick={() => { close(); onType(); }}>Type</Button>)}
          {phone
            ? <IconButton label={step === 'done' ? 'Close' : 'Cancel'} icon={X} disabled={busy} onClick={close} />
            : <Button variant="secondary" disabled={busy} onClick={close}>{step === 'done' ? 'Close' : 'Cancel'}</Button>}
        </div>
      </div>
      <h3 ref={headingRef} tabIndex={-1} className={phone && step === 'file' ? 'meridian-visually-hidden' : undefined}>{headings[step]}</h3>
      {error !== null && <p role="alert" className="receipt-scan__error">{error}</p>}
      <div className={previewUrl !== null && (step === 'send' || step === 'review') ? 'receipt-scan__body receipt-scan__body--with-image' : 'receipt-scan__body'}>
        {previewUrl !== null && (step === 'send' || step === 'review') && <img className="receipt-scan__image" src={previewUrl} alt="The receipt you chose" />}
        <div>
          {step === 'file' && <>
            {/* Said before a photo is taken, so nobody finds out after the effort. */}
            {(ready.state === 'no-provider' || ready.state === 'no-key' || ready.state === 'no-model') && (
              <Callout tone="attention" role="note">
                {phone
                  ? <>An AI provider is needed to read it. <Link to="/settings/ai-providers">Set one up</Link>, or type the details.</>
                  : <>An AI provider is needed to read a receipt for you. <Link to="/settings/ai-providers">Set one up in Settings, under AI providers</Link>, or choose a receipt and enter the details yourself.</>}
              </Callout>
            )}
            {/* The real inputs stay (label, camera, screen readers); the label is drawn as a button. */}
            <label className="meridian-btn meridian-btn--secondary meridian-btn--md receipt-scan__pick">{phone ? <><Camera size={22} aria-hidden={true} />Take photo</> : 'Take a photo'}<input ref={photoRef} type="file" accept="image/*" capture="environment" disabled={busy} onChange={(e) => void chooseFile(e)} /></label>
            <label className="meridian-btn meridian-btn--secondary meridian-btn--md receipt-scan__pick">{phone ? <><Upload size={22} aria-hidden={true} />Choose file</> : 'Or choose a photo or PDF'}<input type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf,.pdf" disabled={busy} onChange={(e) => void chooseFile(e)} /></label>
            {fileName !== null && <p className="receipt-scan__note" role="status">Chosen: {fileName}</p>}
            {!phone && <p className="receipt-scan__hint">Photos are shrunk on this device before anything is sent, which also removes their location data. The image is never stored.</p>}
          </>}
          {step === 'send' && <>
            {fileName !== null && !(phone && previewUrl !== null) && <p className="receipt-scan__note">Chosen: {fileName}</p>}
            {sendStep()}
          </>}
          {/* Kept mounted (hidden) while deciding about a duplicate, so "Back to details" keeps what was typed. */}
          {(step === 'review' || step === 'duplicates') && <div hidden={step !== 'review'}>
            {readNote !== null && <p role="status" className="receipt-scan__note">{readNote}</p>}
            <ReceiptReviewForm accounts={accounts} categories={categories} reading={reading} suggestion={suggestion}
              initialAccountId={readLastAccount()} busy={busy} onSubmit={(next) => void check(next)} onCancel={close} hideCancel={phone} />
          </div>}
          {step === 'duplicates' && <ReceiptDuplicateChoice matches={matches} accountName={accountName} categories={categories}
            busy={busy} onDecide={(decision) => void decide(decision)} onBack={() => setStep('review')} />}
          {step === 'done' && <>
            <p role="status">{outcome}</p>
            <div className="txn-form__actions"><Button variant="primary" onClick={reset}>Scan another receipt</Button><Button onClick={close}>Close</Button></div>
          </>}
        </div>
      </div>
    </Dialog>
  </div>;
}
