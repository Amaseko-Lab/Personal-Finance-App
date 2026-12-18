/**
 * Money owed: who owes the person, and whom they owe, each with an optional
 * reminder that the Android app posts as a notification at the chosen time.
 *
 * A hero with what is still owed each way, Open and Settled as two pills, and
 * each row opening to "Mark settled" (with the transactions that look like the
 * money moving, to link one) and "Edit". Settling can be undone from the toast.
 * An item is a note: it never changes a balance.
 */

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Check, Pencil, Plus, RotateCcw } from 'lucide-react';
import { ErrorNote, IconButton, MoneyText, useToast, formatMoney } from '../../components/ui';
import { localDate } from '../../capture/alerts';
import { isNativeApp } from '../../capture/native';
import type { OwedItem } from '../../domain/owed';
import type { Transaction } from '../../domain/ledger/transaction';
import { PageHeader } from '../shell/AppShell';
import { useStore } from '../store/StoreProvider';
import { useDataRevision } from '../store/data-revision';
import { dayMonth } from '../recurring/BillsPage';
import { billTint } from '../recurring/UpcomingBills';
import { reopenOwedItem, settleOwedItem } from './commands';
import { loadOwed, type OwedModel } from './owed-query';
import { localReminderMs } from './reminders';
import { newOwedSeed, OwedItemDialog, seedFromOwedItem, type OwedSeed } from './OwedItemDialog';
import '../recurring/BillsPage.css';
import './OwedPage.css';

/** "21 Dec, 9:00 am": a reminder's day and time, as the phone will show it. */
export function reminderLabel(remindAt: string): string {
  const at = new Date(localReminderMs(remindAt));
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(at);
  const time = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(at);
  return `${day}, ${time}`;
}

/** The row's second line: when the reminder is (or that it passed), else the note. */
export function owedLine(item: OwedItem, nowMs: number): { text: string; passed: boolean } {
  if (item.settledOn !== undefined) return { text: `Settled ${dayMonth(item.settledOn)}`, passed: false };
  if (item.remindAt !== undefined) {
    const passed = localReminderMs(item.remindAt) <= nowMs;
    return { text: `${passed ? 'Reminded' : 'Reminder'} ${reminderLabel(item.remindAt)}`, passed };
  }
  return { text: item.note ?? 'No reminder', passed: false };
}

/** "18 Dec · PayNow from Sam": a transaction as one short line. */
function transactionLine(t: Transaction): string {
  return [dayMonth(t.date), t.memo ?? ''].filter((part) => part !== '').join(' · ');
}

function useOwed(): { model: OwedModel | null; error: Error | null; reload: () => void } {
  const store = useStore();
  const revision = useDataRevision();
  const [model, setModel] = useState<OwedModel | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let active = true;
    loadOwed(store)
      .then((next) => { if (active) { setModel(next); setError(null); } })
      .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught : new Error(String(caught))); });
    return () => { active = false; };
  }, [store, revision, tick]);
  return { model, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}

function OwedRow({ item, model, open, busy, onToggle, onSettle, onReopen, onEdit }: {
  item: OwedItem; model: OwedModel; open: boolean; busy: boolean; onToggle: () => void;
  onSettle: (transactionId?: string) => void; onReopen: () => void; onEdit: () => void;
}): ReactElement {
  const line = owedLine(item, Date.now());
  const panel = `owed-${item.id}`;
  const matches = model.matches.get(item.id) ?? [];
  const linked = item.settledTransactionId !== undefined ? model.linked.get(item.settledTransactionId) : undefined;
  const who = item.direction === 'owed_to_me' ? `${item.person} owes you` : `You owe ${item.person}`;
  return <li className="bills__item" data-testid="owed-row">
    <button type="button" className="bills__row" aria-expanded={open} aria-controls={panel} onClick={onToggle}>
      <span className={`bills__avatar m-tint--${billTint(item.person)}`} aria-hidden="true">{item.person.trim().charAt(0).toUpperCase() || '?'}</span>
      <span className="bills__text">
        <span className="bills__name">{item.person}</span>
        <span className={line.passed ? 'bills__sub bills__sub--soon' : 'bills__sub'}>{line.text}</span>
      </span>
      <MoneyText value={item.amount} quietCode={true} />
    </button>
    {open && <div className="bills__more" id={panel}>
      <p className="bills__history">{who} {formatMoney(item.amount)}.{item.note !== undefined && item.remindAt !== undefined ? ` ${item.note}` : ''}</p>
      {item.settledOn === undefined && matches.length > 0 && <div className="owed__matches">
        <p className="bills__note">{item.direction === 'owed_to_me' ? 'Money in that could be this:' : 'Payments that could be this:'}</p>
        <ul className="owed__match-list">
          {matches.map((t) => <li key={t.id}>
            <button type="button" className="owed__match m-press" disabled={busy} onClick={() => onSettle(t.id)}
              aria-label={`Settle with ${transactionLine(t)}, ${formatMoney(t.amount.abs())}`}>
              <span className="owed__match-text">{transactionLine(t)}</span>
              <MoneyText value={t.amount.abs()} quietCode={true} />
            </button>
          </li>)}
        </ul>
      </div>}
      {linked !== undefined && <p className="bills__note">Paid with {transactionLine(linked)}.</p>}
      <div className="bills__actions">
        {item.settledOn === undefined
          ? <button type="button" className="bills__action bills__action--primary m-press" disabled={busy} onClick={() => onSettle()}
            aria-label={`Mark ${item.person}, ${formatMoney(item.amount)}, as settled`}><Check size={16} aria-hidden={true} />Mark settled</button>
          : <button type="button" className="bills__action m-press" disabled={busy} onClick={onReopen}><RotateCcw size={16} aria-hidden={true} />Not settled yet</button>}
        <button type="button" className="bills__action m-press" aria-haspopup="dialog" onClick={onEdit}><Pencil size={16} aria-hidden={true} />Edit</button>
      </div>
    </div>}
  </li>;
}

export function OwedPage(): ReactElement {
  const store = useStore();
  const toast = useToast();
  const { model, error, reload } = useOwed();
  const [tab, setTab] = useState<'open' | 'settled'>('open');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ seed: OwedSeed; existing?: OwedItem | undefined } | null>(null);
  const fail = (caught: unknown): void => setFailure(caught instanceof Error ? caught.message : String(caught));

  async function settleItem(item: OwedItem, transactionId?: string): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      await settleOwedItem(store, item.id, localDate(Date.now()), transactionId);
      setOpen(null);
      reload();
      toast.show({ message: `${item.person} marked as settled`, action: { label: 'Undo', onAction: () => {
        void reopenOwedItem(store, item.id).then(reload, fail);
      } } });
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  }

  async function reopenItem(item: OwedItem): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      await reopenOwedItem(store, item.id);
      setOpen(null);
      reload();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  }

  const add = (): void => setEditing({ seed: newOwedSeed(localDate(Date.now())) });

  const rows = (items: readonly OwedItem[]): ReactElement => <ul className="m-card bills__list">
    {items.map((item) => <OwedRow key={item.id} item={item} model={model!} open={open === item.id} busy={busy}
      onToggle={() => setOpen(open === item.id ? null : item.id)} onSettle={(id) => void settleItem(item, id)}
      onReopen={() => void reopenItem(item)} onEdit={() => setEditing({ seed: seedFromOwedItem(item), existing: item })} />)}
  </ul>;

  let body: ReactElement;
  if (error !== null) body = <ErrorNote title="We couldn't load money owed" detail={`${error.message} Reload to try again.`} />;
  else if (model === null) body = <div className="m-skeleton bills__skeleton" aria-busy="true"><span className="meridian-visually-hidden">Loading money owed…</span></div>;
  else {
    const toMe = model.open.filter((i) => i.direction === 'owed_to_me');
    const iOwe = model.open.filter((i) => i.direction === 'i_owe');
    body = <>
      <section className="m-card m-card--hero owed__hero" aria-label="Still owed">
        <div className="owed__figure">
          <h2 className="bills__hero-label">Owed to you</h2>
          <MoneyText value={model.owedToMe} quietCode={true} testId="owed-to-me" />
          <p className="bills__hero-sub">{toMe.length} {toMe.length === 1 ? 'person' : 'people'}</p>
        </div>
        <div className="owed__figure">
          <h2 className="bills__hero-label">You owe</h2>
          <MoneyText value={model.iOwe} quietCode={true} testId="i-owe" />
          <p className="bills__hero-sub">{iOwe.length} {iOwe.length === 1 ? 'person' : 'people'}</p>
        </div>
      </section>
      <div className="bills__tabs" role="group" aria-label="Show">
        {(['open', 'settled'] as const).map((name) => <button key={name} type="button" className="bills__tab" aria-pressed={tab === name} onClick={() => setTab(name)}>
          {name === 'open' ? 'Open' : 'Settled'}</button>)}
      </div>
      {tab === 'open' && (model.open.length === 0
        ? <p className="bills__empty">Nothing owed right now. Tap + to note money someone owes you, or money you owe.</p>
        : <>
          {toMe.length > 0 && <section className="bills__group" aria-labelledby="owed-to-me-title">
            <h2 id="owed-to-me-title" className="bills__group-title">Owed to you</h2>
            {rows(toMe)}
          </section>}
          {iOwe.length > 0 && <section className="bills__group" aria-labelledby="owed-i-owe-title">
            <h2 id="owed-i-owe-title" className="bills__group-title">You owe</h2>
            {rows(iOwe)}
          </section>}
        </>)}
      {tab === 'settled' && (model.settled.length === 0
        ? <p className="bills__empty">Nothing settled yet. Tap an item, then Mark settled.</p>
        : <section className="bills__group" aria-labelledby="owed-settled-title">
          <h2 id="owed-settled-title" className="bills__group-title">Settled</h2>
          {rows(model.settled)}
        </section>)}
      {failure !== null && <ErrorNote title="That didn't change" detail={failure} />}
      <p className="bills__foot">{isNativeApp()
        ? 'Reminders show as a notification on this phone at the time you choose.'
        : 'Reminders show as a notification in the Meridian Android app.'} Money owed never changes your balances.</p>
      {editing !== null && <OwedItemDialog seed={editing.seed} currency={model.currency} existing={editing.existing}
        onClose={() => { setEditing(null); reload(); }} />}
    </>;
  }
  return <div className="bills-page owed-page m-app">
    <PageHeader title="Money owed" back="more" actions={
      <IconButton icon={Plus} label="Add money owed" variant="ghost" className="owed__add" onClick={add} disabled={model === null} />
    } />
    {body}
  </div>;
}
