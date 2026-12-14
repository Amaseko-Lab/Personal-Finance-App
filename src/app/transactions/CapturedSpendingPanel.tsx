/**
 * Captured spending (Android app only): bank alerts the phone's notification
 * listener queued, turned into purchases to confirm.
 *
 * Each purchase opens the receipt review form pre-filled from the alert, then
 * the same duplicate check as a scanned receipt. Nothing reaches the ledger
 * until the person submits the form; confirming, skipping or dismissing
 * removes the alerts from the phone's queue. Unconfirmed alerts stay on the
 * phone: they are not in the ledger, backups or sync.
 */

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { filterQueuedAlerts, groupAlerts, purchaseReading, type CapturedPurchase } from '../../capture/alerts';
import { nativeCaptureQueue, type CaptureQueue, type CaptureStatus } from '../../capture/native';
import type { Category } from '../../domain/categorization/category';
import type { Account } from '../../domain/ledger/account';
import { calendarDate } from '../../domain/ledger/calendar-date';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Store } from '../../store';
import { initialOf } from '../format/initial';
import { billTint } from '../recurring/UpcomingBills';
import { ChevronRight, X } from 'lucide-react';
import { Button, Callout, Checkbox, Dialog, IconButton, InfoTip } from '../../components/ui';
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
import './CapturedSpending.css';

/** Which account each card (by last four digits) was last confirmed into. */
export const CARD_ACCOUNTS_KEY = 'meridian.capture.cardAccounts.v1';

type Step = 'list' | 'review' | 'duplicates';

// Keep only the identities of the groups the person chose to review.
// If a new alert joins a group, leave that changed purchase for the list.
interface Batch { readonly keys: readonly string[]; readonly index: number }
function purchaseKey(purchase: CapturedPurchase): string {
  return JSON.stringify(purchase.alerts.map((alert) => alert.id).sort());
}

export interface CapturedSpendingPanelProps {
  readonly store: Store;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly reload: () => void | Promise<void>;
  /** Test seam. */
  readonly queue?: CaptureQueue;
  /** A fresh router location key for each notification tap, including taps while already on this page. */
  readonly openRequest?: string | undefined;
  /** The page owns the trigger (phone: it sits in More); the panel only opens on `openRequest`. */
  readonly hideTrigger?: boolean;
  /** Where focus goes on close when the page owns the trigger. */
  readonly returnFocus?: () => HTMLElement | null;
  /** Purchases waiting, for a trigger the page owns. */
  readonly onCountChange?: (count: number) => void;
}

function readCardAccounts(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CARD_ACCOUNTS_KEY) ?? '{}');
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch { return {}; }
}
function rememberCardAccount(last4: string | undefined, accountId: string): void {
  if (last4 === undefined) return;
  try { localStorage.setItem(CARD_ACCOUNTS_KEY, JSON.stringify({ ...readCardAccounts(), [last4]: accountId })); } catch { /* remembered for this page only */ }
}
function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

const REMINDERS_HINT = "Meridian shows one notification on this phone while a captured purchase is waiting. Turning this off does not stop capture: purchases still appear here. Android's own notification permission for Meridian still applies, so no reminder appears if Android has notifications blocked.";

const SOURCE_LABEL = { dbs: 'DBS app', mari: 'MariBank', wallet: 'Google Wallet' } as const;

function timeText(epochMs: number): string {
  return new Date(epochMs).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function purchaseTitle(p: CapturedPurchase): string {
  if (p.parsed === undefined) return 'Alert not recognised';
  return `${p.parsed.currency ?? ''} ${p.parsed.total}${p.parsed.merchant !== undefined ? ` at ${p.parsed.merchant}` : ''}`.trim();
}

export function CapturedSpendingPanel({ store, accounts, categories, reload, queue = nativeCaptureQueue, openRequest, hideTrigger = false, returnFocus, onCountChange }: CapturedSpendingPanelProps): ReactElement {
  // Phone (under 768px): icons, Info notes and shorter lines (issue 139).
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CaptureStatus | null>(null);
  const [purchases, setPurchases] = useState<CapturedPurchase[]>([]);
  const [step, setStep] = useState<Step>('list');
  const [batch, setBatch] = useState<Batch | null>(null);
  const [current, setCurrent] = useState<CapturedPurchase | null>(null);
  const [suggestion, setSuggestion] = useState<CategorySuggestion | undefined>(undefined);
  const [values, setValues] = useState<ReceiptReviewValues | null>(null);
  const [matches, setMatches] = useState<readonly Transaction[]>([]);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [nextStatus, alerts] = await Promise.all([queue.status(), queue.list()]);
      const { kept, dropped } = filterQueuedAlerts(alerts);
      if (dropped.length > 0) await queue.remove(dropped.map((alert) => alert.id));
      setStatus({ ...nextStatus, queued: Math.max(0, nextStatus.queued - dropped.length) });
      const next = groupAlerts(kept);
      setPurchases(next);
      return next;
    } catch (caught) {
      setError(`Captured alerts could not be read: ${errorText(caught)}`);
      return undefined;
    }
  }, [queue]);

  // Re-read the queue on open and whenever the app comes back to the foreground.
  useEffect(() => {
    void refresh();
    const onVisible = (): void => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);
  useEffect(() => { if (open) headingRef.current?.focus(); }, [open, step, current]);
  useEffect(() => {
    if (openRequest === undefined) return;
    previewTrigger.current = null;
    setOpen(true);
    void refresh();
  }, [openRequest, refresh]);

  async function turnOnNotifications(): Promise<void> {
    setBusy(true); setError(null);
    try { await queue.requestNotifications(); await refresh(); }
    catch (caught) { setError(`Notifications could not be turned on: ${errorText(caught)}`); }
    finally { setBusy(false); }
  }

  async function setReminders(enabled: boolean): Promise<void> {
    setBusy(true); setError(null);
    try { await queue.setRemindersEnabled(enabled); await refresh(); }
    catch (caught) { setError(`Reminders could not be turned ${enabled ? 'on' : 'off'}: ${errorText(caught)}`); }
    finally { setBusy(false); }
  }

  function backToList(message: string | null): void {
    setBatch(null);
    setStep('list'); setCurrent(null); setSuggestion(undefined); setValues(null); setMatches([]); setOutcome(message);
  }
  function close(): void { setOpen(false); backToList(null); setError(null); }

  async function finish(purchase: CapturedPurchase, message: string): Promise<void> {
    await queue.remove(purchase.alerts.map((a) => a.id));
    const remaining = await refresh();
    await advance(remaining ?? [], message);
  }

  async function advance(remaining: readonly CapturedPurchase[], message: string): Promise<void> {
    if (batch) {
      const byKey = new Map(remaining.map((p) => [purchaseKey(p), p]));
      for (let index = batch.index + 1; index < batch.keys.length; index++) {
        const next = byKey.get(batch.keys[index]!);
        if (next) {
          await review(next, { keys: batch.keys, index }, message);
          return;
        }
      }
    }
    backToList(message);
  }

  async function review(purchase: CapturedPurchase, sequence: Batch | null = null, message: string | null = null): Promise<void> {
    setBusy(true); setError(null);
    try {
      const nextSuggestion = await suggestReceiptCategory(store, purchase.parsed?.merchant);
      setSuggestion(nextSuggestion);
      setBatch(sequence);
      setOutcome(message);
      setValues(null);
      setMatches([]);
      setCurrent(purchase);
      setStep('review');
    } catch (caught) {
      backToList(message);
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function dismiss(purchase: CapturedPurchase): Promise<void> {
    setBusy(true); setError(null);
    try { await finish(purchase, 'Dismissed. Nothing was added.'); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function save(purchase: CapturedPurchase, next: ReceiptReviewValues): Promise<void> {
    const saved = await saveReceiptTransaction(store, {
      accountId: next.accountId, date: next.date, amount: next.amount, kind: next.kind, status: next.status,
      ...(next.categoryId !== '' ? { categoryId: next.categoryId } : {}),
      ...(next.memo !== '' ? { memo: next.memo } : {}),
    }, suggestion);
    rememberCardAccount(purchase.parsed?.cardLast4, next.accountId);
    await reload();
    await finish(purchase, `Saved ${saved.amount.abs().toDecimalString()} ${saved.amount.currency}${saved.memo !== undefined ? ` at ${saved.memo}` : ''} on ${saved.date}.`);
  }

  async function check(next: ReceiptReviewValues): Promise<void> {
    if (current === null) return;
    setBusy(true); setError(null);
    try {
      const found = await findReceiptDuplicatesInStore(store, { accountId: next.accountId, date: calendarDate(next.date), amount: next.amount });
      setValues(next);
      if (found.length === 0) await save(current, next);
      else { setMatches(found); setStep('duplicates'); }
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function decide(decision: DuplicateDecision): Promise<void> {
    if (values === null || current === null) return;
    setBusy(true); setError(null);
    try {
      if (decision.action === 'add') { await save(current, values); return; }
      if (decision.action === 'skip') { await finish(current, 'Not added: this purchase was already recorded.'); return; }
      const filled = await fillMissingFromReceipt(store, decision.transactionId, {
        ...(values.memo !== '' ? { memo: values.memo } : {}),
        ...(values.categoryId !== '' ? { categoryId: values.categoryId } : {}),
      }, suggestion);
      rememberCardAccount(current.parsed?.cardLast4, values.accountId);
      await reload();
      await finish(current, filled === undefined
        ? 'Nothing was filled in: that transaction already has a memo and category. Nothing was added.'
        : `Filled in the empty details of the transaction dated ${filled.date}. Nothing was added.`);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  const initialAccountId = (current?.parsed?.cardLast4 !== undefined ? readCardAccounts()[current.parsed.cardLast4] : undefined) ?? '';
  const accountName = accounts.find((a) => a.id === values?.accountId)?.name ?? 'this account';
  const count = purchases.length;
  useEffect(() => { onCountChange?.(count); }, [count, onCountChange]);

  function statusLine(): ReactElement | null {
    if (status === null) return null;
    if (!status.accessGranted && phone) {
      return <Callout tone="attention" title="Notification access is off" role="note">
        <div className="meridian-with-info">
          <p>Allow Meridian to read DBS, MariBank and Google Wallet alerts.</p>
          <InfoTip label="notification access">Only those apps are kept; everything else is ignored and never stored. If Android says the setting is restricted, open App info for Meridian, choose the menu, then "Allow restricted settings".</InfoTip>
        </div>
        <Button onClick={() => void queue.openAccessSettings()}>Turn on notification access</Button>
      </Callout>;
    }
    // Phone: the "Listening for…" line is cut; only a problem is worth a line.
    if (phone) return null;
    if (!status.accessGranted) {
      return <Callout tone="attention" title="Notification access is off" role="note">
        <p>To capture DBS, MariBank and Google Wallet alerts, allow Meridian to read notifications. Only those apps are kept; everything else is ignored and never stored. If Android says the setting is restricted, open App info for Meridian, choose the menu, then "Allow restricted settings".</p>
        <Button onClick={() => void queue.openAccessSettings()}>Turn on notification access</Button>
      </Callout>;
    }
    return <p className="capture__status" role="status">
      Listening for DBS, MariBank and Google Wallet alerts. {status.lastCaptureAt !== undefined ? `Last alert kept ${timeText(status.lastCaptureAt)}.` : 'No alerts kept yet.'}
    </p>;
  }

  return <div className="receipt-scan">
    {!hideTrigger && <Button onClick={() => { void refresh(); setOpen(true); }}>
      {count > 0 ? `Captured spending (${count})` : 'Captured spending'}
    </Button>}
    {phone && hideTrigger && count > 0 && (
      <section className="capture-preview m-card" aria-label="To confirm">
        <header>
          <h2>To confirm <span>{count}</span></h2>
          <Button variant="ghost" aria-haspopup="dialog" onClick={(event) => {
            previewTrigger.current = event.currentTarget;
            setOpen(true);
            void refresh();
          }}>Review all</Button>
        </header>
        {purchases.slice(0, 5).map((purchase) => {
          const merchant = purchase.parsed?.merchant ?? 'Purchase details to check';
          return <button key={purchase.alerts[0]!.id} type="button" className="capture-preview__row m-press"
            disabled={busy} aria-haspopup="dialog" onClick={(event) => {
              previewTrigger.current = event.currentTarget;
              setOpen(true);
              void review(purchase);
            }}>
            <span aria-hidden="true" className={`capture__avatar m-tint--${billTint(merchant)}`}>{initialOf(merchant)}</span>
            <span className="capture-preview__name">{merchant}<small>{timeText(purchase.postedAt)}</small></span>
            {purchase.parsed && <span className="num"><span className="num__code">{purchase.parsed.currency}</span> {purchase.parsed.total}</span>}
            <ChevronRight size={16} aria-hidden="true" />
          </button>;
        })}
      </section>
    )}
    <Dialog open={open} label="Captured spending" onDismiss={close} dismissible={!busy} className="receipt-scan__panel capture-panel"
      {...(hideTrigger && returnFocus !== undefined ? { finalFocus: () => previewTrigger.current?.isConnected ? previewTrigger.current : returnFocus() } : {})}>
      <div className="receipt-scan__head">
        <h2>{phone ? 'To confirm' : 'Captured spending'}</h2>
        {phone
          ? <IconButton label="Close" icon={X} disabled={busy} onClick={close} />
          : <Button variant="ghost" disabled={busy} onClick={close}>Close</Button>}
      </div>
      <h3 ref={headingRef} tabIndex={-1} className={phone && step === 'list' ? 'meridian-visually-hidden' : undefined}>{step === 'list' ? 'Purchases to confirm' : step === 'duplicates' ? 'Possible duplicate'
        : batch ? `Purchase ${batch.index + 1} of ${batch.keys.length}` : 'Check the details'}</h3>
      {error !== null && <p role="alert" className="receipt-scan__error">{error}</p>}
      {outcome !== null && step !== 'duplicates' && <p role="status" className="capture__outcome">{outcome}</p>}
      {step === 'list' && <>
        {phone && count > 1 && <Button variant="primary" fullWidth disabled={busy || !accounts.some((a) => !a.archived)}
          onClick={() => void review(purchases[0]!, { keys: purchases.map(purchaseKey), index: 0 })}>
          Review {count} in order
        </Button>}
        {statusLine()}
        {status?.remindersEnabled === true && status.notificationsGranted === false && <Callout tone="attention" title="Notifications are off" role="note">
          <p>Meridian can still capture alerts. Turn on notifications to know when a purchase is waiting to confirm.</p>
          <Button disabled={busy} onClick={() => void turnOnNotifications()}>Turn on notifications</Button>
        </Callout>}
        {status !== null && <div className="capture__reminders">
          {phone
            ? <div className="meridian-with-info">
              <Checkbox label="Remind me about purchases to confirm" checked={status.remindersEnabled} disabled={busy}
                onChange={(event) => void setReminders(event.target.checked)} />
              <InfoTip label="reminders">{REMINDERS_HINT}</InfoTip>
            </div>
            : <Checkbox label="Remind me about purchases to confirm" checked={status.remindersEnabled} disabled={busy}
              onChange={(event) => void setReminders(event.target.checked)} hint={REMINDERS_HINT} />}
        </div>}
        {count === 0
          ? <p className="receipt-scan__hint">{phone ? 'No purchases left to review.' : 'No captured purchases waiting. New DBS card alerts appear here.'}</p>
          : <ul className="capture__list" aria-label="Captured purchases">
            {purchases.map((p) => (
              <li key={p.alerts[0]!.id} className="capture__item">
                <div>
                  {phone && p.parsed?.merchant && <span aria-hidden="true" className={`capture__avatar m-tint--${billTint(p.parsed.merchant)}`}>
                    {initialOf(p.parsed.merchant)}
                  </span>}
                  <strong>{purchaseTitle(p)}</strong>
                  <div className="capture__meta">
                    {timeText(p.postedAt)}
                    {p.parsed?.cardLast4 !== undefined && ` · card ending ${p.parsed.cardLast4}`}
                    {` · ${[...new Set(p.alerts.map((a) => SOURCE_LABEL[a.source]))].join(' + ')}`}
                  </div>
                  {p.parsed === undefined && <p className="capture__raw">{p.alerts.map((a) => [a.title, a.text].filter(Boolean).join(': ')).join(' / ')}</p>}
                </div>
                <div className="capture__actions">
                  <Button variant="primary" disabled={busy} onClick={() => void review(p)} aria-label={`Review ${purchaseTitle(p)}`}>Review</Button>
                  {phone
                    ? <IconButton label={`Dismiss ${purchaseTitle(p)}`} tip="Dismiss" icon={X} disabled={busy} onClick={() => void dismiss(p)} />
                    : <Button variant="ghost" disabled={busy} onClick={() => void dismiss(p)} aria-label={`Dismiss ${purchaseTitle(p)}`}>Dismiss</Button>}
                </div>
              </li>
            ))}
          </ul>}
      </>}
      {/* Kept mounted (hidden) while deciding about a duplicate, so "Back to details" keeps what was typed. */}
      {current !== null && (step === 'review' || step === 'duplicates') && <div hidden={step !== 'review'}>
        {phone && current.parsed && <div className={batch ? 'capture__summary capture__summary--batch' : 'capture__summary'}>
          {current.parsed.merchant && <>
            <span aria-hidden="true" className={`capture__avatar m-tint--${billTint(current.parsed.merchant)}`}>
              {initialOf(current.parsed.merchant)}
            </span>
            <strong>{current.parsed.merchant}</strong>
          </>}
          <span className="num"><span className="num__code">{current.parsed.currency}</span> {current.parsed.total}</span>
        </div>}
        {batch && !current.parsed && <p className="capture__raw">
          {current.alerts.map((alert) => [alert.title, alert.text].filter(Boolean).join(' · ')).join(' / ')}
        </p>}
        <p className="receipt-scan__note">{batch && `${timeText(current.postedAt)} · `}{phone ? 'From ' : 'From the '}{[...new Set(current.alerts.map((a) => SOURCE_LABEL[a.source]))].join(' and ')} alert.{phone ? '' : ' Check the details before saving.'}</p>
        <ReceiptReviewForm key={purchaseKey(current)} accounts={accounts} categories={categories} reading={purchaseReading(current)} suggestion={suggestion}
          initialAccountId={initialAccountId} busy={busy} onSubmit={(next) => void check(next)} onCancel={() => backToList(null)}
          {...(batch && {
            hasNext: batch.index + 1 < batch.keys.length,
            onLater: () => void advance(purchases, 'Left in the list for later.'),
          })} />
      </div>}
      {step === 'duplicates' && <ReceiptDuplicateChoice matches={matches} accountName={accountName} categories={categories}
        busy={busy} onDecide={(decision) => void decide(decision)} onBack={() => setStep('review')} />}
    </Dialog>
  </div>;
}
