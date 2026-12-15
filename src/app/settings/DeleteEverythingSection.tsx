/**
 * Delete everything, as on the approved board (SettingsData.dc.html): a red-bordered card under the
 * backup, one button, and a confirmation that names what goes and leads with "Keep my data". After
 * it finishes, a status card says Meridian is empty, with a way back to Home.
 */
import { Check, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';
import { ConfirmDialog } from '../../components/ui';
import type { Store } from '../../store';
import { useDataInvalidation, useDataRevision } from '../store/data-revision';
import { useSync } from '../sync/SyncProvider';
import { deleteEverything } from './delete-everything';
import { errorText } from './data-commands';
import './DeleteEverythingSection.css';

/** "12 transactions, 2 goals and 3 holdings": what the confirmation says will go. */
export function describeWhatGoes(counts: { transactions: number; goals: number; holdings: number; accounts: number }): string {
  const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
  const parts = [
    plural(counts.transactions, 'transaction', 'transactions'),
    plural(counts.accounts, 'account', 'accounts'),
    plural(counts.goals, 'goal', 'goals'),
    plural(counts.holdings, 'holding', 'holdings'),
  ];
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]!}`;
}

export function DeleteEverythingSection({ store }: { readonly store: Store }): ReactElement {
  const invalidate = useDataInvalidation();
  const revision = useDataRevision();
  const { engine, status } = useSync();
  const [counts, setCounts] = useState<{ transactions: number; goals: number; holdings: number; accounts: number } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    void store.backup.export().then((backup) => {
      if (live) setCounts({
        transactions: backup.transactions.length,
        accounts: backup.accounts.length,
        goals: backup.goals?.length ?? 0,
        holdings: backup.holdings?.length ?? 0,
      });
    }).catch(() => { if (live) setCounts(null); });
    return () => { live = false; };
  }, [store, revision]);

  const syncOn = engine !== null && status !== null && status.phase !== 'off';

  const confirm = (): void => {
    setBusy(true);
    setError(null);
    void deleteEverything(store, syncOn ? { turnOffSync: () => engine.turnOff() } : {})
      .then(() => {
        setConfirming(false);
        setDone(true);
        invalidate();
      })
      .catch((cause: unknown) => setError(errorText(cause)))
      .finally(() => setBusy(false));
  };

  if (done) {
    return (
      <section className="delete-all delete-all--done m-card" role="status" aria-labelledby="delete-all-done">
        <span className="delete-all__done-icon" aria-hidden={true}><Check size={22} /></span>
        <h2 id="delete-all-done" className="delete-all__title">All data deleted</h2>
        <p className="delete-all__text">Meridian is empty, as if you just installed it.</p>
        <a className="delete-all__home m-press" href="/">Go to Home</a>
      </section>
    );
  }

  return (
    <section className="delete-all" aria-labelledby="delete-all-heading">
      <h2 id="delete-all-heading" className="delete-all__heading">Delete everything</h2>
      <div className="delete-all__card">
        <p className="delete-all__text">Removes all your data from this phone. This cannot be undone, so download a copy first.</p>
        <button type="button" className="delete-all__button m-press" onClick={() => { setError(null); setConfirming(true); }}>
          <Trash2 size={18} aria-hidden={true} />
          Delete all data
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        title="Delete all data?"
        confirmLabel="Delete all data"
        cancelLabel="Keep my data"
        busy={busy}
        error={error}
        onConfirm={confirm}
        onCancel={() => { if (!busy) setConfirming(false); }}
      >
        <p>
          {counts === null ? 'Your transactions, accounts, goals, budget and holdings' : `${describeWhatGoes(counts)}, your budget and settings`}
          {' '}will be gone from this phone for good.
        </p>
        {syncOn && <p>Sync will be turned off first, so your Google Drive copy is kept.</p>}
      </ConfirmDialog>
    </section>
  );
}
