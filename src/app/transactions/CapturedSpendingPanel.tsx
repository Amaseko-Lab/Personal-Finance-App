/**
 * Captured spending (Android app only): bank alerts the phone's notification
 * listener queued, turned into purchases to confirm.
 *
 * Each purchase opens the board's "To confirm" review (CapturedReview), filled
 * in from the alert, with the same duplicate check as a scanned receipt.
 * Nothing reaches the ledger until the person confirms. Confirming, skipping
 * or "Not a purchase" takes the alerts off the phone's queue once the next
 * step starts (or the panel closes, or the app goes to the background), so
 * the last one can be undone. Unconfirmed alerts stay on the phone: they are
 * not in the ledger, backups or sync.
 */

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { alertAccountName, filterQueuedAlerts, groupAlerts, type CapturedPurchase, type ParsedAlert } from '../../capture/alerts';
import { nativeCaptureQueue, type CaptureQueue, type CaptureStatus } from '../../capture/native';
import { createCategory, type Category } from '../../domain/categorization/category';
import type { Account } from '../../domain/ledger/account';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { Money } from '../../domain/money/money';
import type { Store } from '../../store';
import { initialOf } from '../format/initial';
import { billTint } from '../recurring/UpcomingBills';
import { ChevronRight, X } from 'lucide-react';
import { Button, Callout, Checkbox, Dialog, IconButton, InfoTip } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import type { ReceiptReviewValues } from './ReceiptReviewForm';
import { CapturedReview, type AccountGuess, type ReviewLearn } from './CapturedReview';
import { removeTransaction } from './commands';
import {
  findReceiptDuplicatesInStore,
  saveReceiptTransaction,
  suggestReceiptCategory,
  type CategorySuggestion,
} from './receipt-commands';
import './ReceiptScan.css';
import './CapturedSpending.css';
import './CapturedReview.css';

/** Which account each card (by last four digits) was last confirmed into. */
export const CARD_ACCOUNTS_KEY = 'meridian.capture.cardAccounts.v1';

type Step = 'list' | 'review' | 'done';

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
/** What a remembered account is filed under: a card's last four digits, or `ac:` and a bank account's. */
function cardKey(parsed: ParsedAlert | undefined): string | undefined {
  return parsed?.cardLast4 ?? (parsed?.accountLast4 !== undefined ? `ac:${parsed.accountLast4}` : undefined);
}
function rememberCardAccount(key: string | undefined, accountId: string): void {
  if (key === undefined) return;
  try { localStorage.setItem(CARD_ACCOUNTS_KEY, JSON.stringify({ ...readCardAccounts(), [key]: accountId })); } catch { /* remembered for this page only */ }
}
function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

/** The account to fill in: the one this card went to before, else MariBank's only account, else the only account. */
function guessAccount(purchase: CapturedPurchase, accounts: readonly Account[]): AccountGuess {
  const active = accounts.filter((a) => !a.archived);
  const key = cardKey(purchase.parsed);
  const remembered = key !== undefined ? readCardAccounts()[key] : undefined;
  if (remembered !== undefined && active.some((a) => a.id === remembered)) return { kind: 'card', accountId: remembered };
  if (purchase.alerts.some((a) => a.source === 'mari')) {
    const mari = active.filter((a) => /mari/i.test(a.name));
    if (mari.length === 1) return { kind: 'guess', accountId: mari[0]!.id, reason: 'your only MariBank account' };
  }
  if (active.length === 1) return { kind: 'guess', accountId: active[0]!.id, reason: 'your only account' };
  return { kind: 'none' };
}

/** A purchase whose alerts leave the queue once the next step starts, so it can be undone until then. */
interface Pending { readonly purchase: CapturedPurchase; readonly savedId: string | null; readonly text: string }
interface Result { readonly key: string; readonly text: string }

const REMINDERS_HINT = "Meridian shows one notification on this phone while a captured purchase is waiting. Turning this off does not stop capture: purchases still appear here. Android's own notification permission for Meridian still applies, so no reminder appears if Android has notifications blocked.";

const SOURCE_LABEL = { dbs: 'DBS app', mari: 'MariBank', wallet: 'Google Wallet' } as const;

function timeText(epochMs: number): string {
  return new Date(epochMs).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function purchaseTitle(p: CapturedPurchase): string {
  if (p.parsed === undefined) return 'Alert not recognised';
  // Money from or to a bank account names a person as often as a shop, so "at" fits card payments only.
  const link = p.parsed.direction === 'in' ? 'from' : p.parsed.accountLast4 !== undefined ? 'to' : 'at';
  return `${p.parsed.currency ?? ''} ${p.parsed.total}${p.parsed.merchant !== undefined ? ` ${link} ${p.parsed.merchant}` : ''}`.trim();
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

  const pendingRef = useRef<Pending | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [results, setResults] = useState<readonly Result[]>([]);
  const [account, setAccount] = useState<AccountGuess>({ kind: 'none' });

  /** Take the last handled purchase's alerts off the queue; it can no longer be undone. */
  const commit = useCallback(async (): Promise<void> => {
    const held = pendingRef.current;
    if (held === null) return;
    pendingRef.current = null;
    setPending(null);
    await queue.remove(held.purchase.alerts.map((a) => a.id));
  }, [queue]);

  // Leaving the app, or this page, settles the last purchase.
  useEffect(() => {
    const onHide = (): void => { if (document.visibilityState === 'hidden') void commit(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { document.removeEventListener('visibilitychange', onHide); void commit(); };
  }, [commit]);

  const shown = (list: readonly CapturedPurchase[]): CapturedPurchase[] => {
    const held = pendingRef.current;
    return held === null ? [...list] : list.filter((p) => purchaseKey(p) !== purchaseKey(held.purchase));
  };

  function backToList(message: string | null): void {
    setBatch(null);
    setStep('list'); setCurrent(null); setSuggestion(undefined); setOutcome(message);
  }
  function close(): void {
    void commit();
    setOpen(false); backToList(null); setError(null); setResults([]);
  }

  /** Hold this purchase for Undo and move on to the next one. */
  async function handled(purchase: CapturedPurchase, savedId: string | null, text: string): Promise<void> {
    await commit();
    const held: Pending = { purchase, savedId, text };
    pendingRef.current = held;
    setPending(held);
    const nextResults = [...results.filter((r) => r.key !== purchaseKey(purchase)), { key: purchaseKey(purchase), text }];
    setResults(nextResults);
    const remaining = shown((await refresh()) ?? []);
    await advance(remaining, text);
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
      setBatch(null); setCurrent(null); setOutcome(null); setStep('done');
      return;
    }
    backToList(message);
  }

  async function review(purchase: CapturedPurchase, sequence: Batch | null = null, message: string | null = null): Promise<void> {
    setBusy(true); setError(null);
    try {
      const nextSuggestion = await suggestReceiptCategory(store, purchase.parsed?.merchant);
      setSuggestion(nextSuggestion);
      setAccount(guessAccount(purchase, accounts));
      setBatch(sequence);
      setOutcome(message);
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
    try { await handled(purchase, null, 'Dismissed. Nothing was added.'); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  async function learnRule(merchant: string, categoryId: string): Promise<void> {
    const rules = await store.categorizationRules.list();
    // First in the order, so it wins over an older rule that also matches.
    const order = rules.length === 0 ? 1 : Math.min(...rules.map((r) => r.order)) - 1;
    await store.categorizationRules.create(createCategorizationRule({
      id: `rule-${crypto.randomUUID()}`, payeePattern: merchant.toLowerCase(), categoryId, order,
    }));
  }

  async function confirm(purchase: CapturedPurchase, next: ReceiptReviewValues, learn: ReviewLearn): Promise<void> {
    setBusy(true); setError(null);
    try {
      const saved = await saveReceiptTransaction(store, {
        accountId: next.accountId, date: next.date, amount: next.amount, kind: next.kind, status: next.status,
        ...(next.categoryId !== '' ? { categoryId: next.categoryId } : {}),
        ...(next.memo !== '' ? { memo: next.memo } : {}),
      }, suggestion, next.note);
      if (learn.card) rememberCardAccount(cardKey(purchase.parsed), next.accountId);
      if (learn.rule && next.memo !== '' && next.categoryId !== '') await learnRule(next.memo, next.categoryId);
      await reload();
      await handled(purchase, saved.id, `Saved ${saved.amount.abs().toDecimalString()} ${saved.amount.currency}${saved.memo !== undefined ? `${saved.amount.isNegative() ? ' at' : ' from'} ${saved.memo}` : ''} on ${saved.date}${saved.status === 'pending' ? ' as pending' : ''}.`);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function skip(purchase: CapturedPurchase): Promise<void> {
    setBusy(true); setError(null);
    try { await handled(purchase, null, 'Not added: this purchase was already recorded.'); } catch (caught) { setError(errorText(caught)); } finally { setBusy(false); }
  }

  /** Put the last purchase back: remove what it added and open it again. */
  async function undo(): Promise<void> {
    const held = pendingRef.current;
    if (held === null) return;
    setBusy(true); setError(null);
    try {
      if (held.savedId !== null) { await removeTransaction(store, held.savedId); await reload(); }
      pendingRef.current = null;
      setPending(null);
      setResults((now) => now.filter((r) => r.key !== purchaseKey(held.purchase)));
      await refresh();
      const back = batch !== null ? batch.keys.indexOf(purchaseKey(held.purchase)) : -1;
      await review(held.purchase, batch !== null && back >= 0 ? { keys: batch.keys, index: back } : null, 'Undone. Nothing was changed.');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  const findDuplicates = useCallback(async (accountId: string, date: string, amount: Money) =>
    findReceiptDuplicatesInStore(store, { accountId, date: calendarDate(date), amount }), [store]);

  const visible = pending === null ? purchases : purchases.filter((p) => purchaseKey(p) !== purchaseKey(pending.purchase));
  const count = visible.length;
  useEffect(() => { onCountChange?.(count); }, [count, onCountChange]);

  const notice = <p role="status" className="capture-review__notice">
    <span>{pending?.text ?? outcome}</span>
    {pending !== null && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void undo()}>Undo</Button>}
  </p>;

  async function createCategoryNamed(name: string): Promise<string> {
    const id = `category-${crypto.randomUUID()}`;
    await store.categories.create(createCategory({ id, name }));
    await reload();
    return id;
  }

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
        {visible.slice(0, 5).map((purchase) => {
          const merchant = purchase.parsed?.merchant ?? 'Purchase details to check';
          return <button key={purchase.alerts[0]!.id} type="button" className="capture-preview__row m-press"
            disabled={busy} aria-haspopup="dialog" onClick={(event) => {
              previewTrigger.current = event.currentTarget;
              setOpen(true);
              void review(purchase);
            }}>
            <span aria-hidden="true" className={`capture__avatar m-tint--${billTint(merchant)}`}>{initialOf(merchant)}</span>
            <span className="capture-preview__name">{merchant}<small>{timeText(purchase.postedAt)}</small></span>
            {purchase.parsed && <span className="num"><span className="num__code">{purchase.parsed.currency}</span> {purchase.parsed.direction === 'in' ? '+' : ''}{purchase.parsed.total}</span>}
            <ChevronRight size={16} aria-hidden="true" />
          </button>;
        })}
      </section>
    )}
    <Dialog open={open} label="Captured spending" onDismiss={close} dismissible={!busy} className="receipt-scan__panel capture-panel"
      {...(hideTrigger && returnFocus !== undefined ? { finalFocus: () => previewTrigger.current?.isConnected ? previewTrigger.current : returnFocus() } : {})}>
      {step !== 'review' && <div className="receipt-scan__head">
        <h2>{phone ? 'To confirm' : 'Captured spending'}</h2>
        {phone
          ? <IconButton label="Close" icon={X} disabled={busy} onClick={close} />
          : <Button variant="ghost" disabled={busy} onClick={close}>Close</Button>}
      </div>}
      {step === 'list' && <h3 ref={headingRef} tabIndex={-1} className={phone ? 'meridian-visually-hidden' : undefined}>Purchases to confirm</h3>}
      {error !== null && <p role="alert" className="receipt-scan__error">{error}</p>}
      {step !== 'review' && (outcome !== null || pending !== null) && notice}
      {step === 'list' && <>
        {phone && count > 1 && <Button variant="primary" fullWidth disabled={busy || !accounts.some((a) => !a.archived)}
          onClick={() => void review(visible[0]!, { keys: visible.map(purchaseKey), index: 0 })}>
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
            {visible.map((p) => (
              <li key={p.alerts[0]!.id} className="capture__item">
                <div>
                  {phone && p.parsed?.merchant && <span aria-hidden="true" className={`capture__avatar m-tint--${billTint(p.parsed.merchant)}`}>
                    {initialOf(p.parsed.merchant)}
                  </span>}
                  <strong>{purchaseTitle(p)}</strong>
                  <div className="capture__meta">
                    {timeText(p.postedAt)}
                    {alertAccountName(p.parsed) !== undefined && ` · ${alertAccountName(p.parsed)}`}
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
      {step === 'review' && current !== null && <CapturedReview key={purchaseKey(current)} purchase={current} accounts={accounts} categories={categories}
        suggestion={suggestion} account={account} busy={busy} findDuplicates={findDuplicates}
        counter={batch !== null ? { index: batch.index, total: batch.keys.length } : null}
        onConfirm={(next, learn) => void confirm(current, next, learn)}
        onSkipDuplicate={() => void skip(current)}
        onNotPurchase={() => void dismiss(current)}
        onClose={close}
        onCreateCategory={createCategoryNamed}
        notice={outcome !== null || pending !== null ? notice : undefined} />}
      {step === 'done' && <div className="capture-review__done">
        <h3 ref={headingRef} tabIndex={-1} className="capture-review__done-title">{count === 0 ? 'All caught up' : 'Done for now'}</h3>
        <p className="receipt-scan__hint">{count === 0 ? 'Nothing left to confirm.' : `${count} ${count === 1 ? 'purchase is' : 'purchases are'} still waiting in the list.`}</p>
        {results.length > 0 && <ul className="capture-review__done-list" aria-label="What happened">
          {results.map((r) => <li key={r.key}>{r.text}</li>)}
        </ul>}
        <Button variant="primary" fullWidth={true} disabled={busy} onClick={close}>Done</Button>
        {count > 0 && <Button variant="secondary" fullWidth={true} disabled={busy} onClick={() => backToList(null)}>See what's left</Button>}
      </div>}
    </Dialog>
  </div>;
}
