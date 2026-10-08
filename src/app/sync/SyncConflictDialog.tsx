/**
 * The one question sync ever asks: both devices changed data before syncing,
 * so which copy should both devices keep? The other copy is saved as a
 * conflict copy (Settings → Sync), so neither choice deletes anything.
 *
 * "Decide later" closes the dialog; sync stays paused and the shell banner
 * keeps offering the choice.
 */

import { useEffect, useId, useState, type ReactElement } from 'react';
import { Button, Dialog } from '../../components/ui';
import type { SyncConflict, SyncCounts, SyncEngine } from '../../sync/engine';
import { formatSyncTime } from './format';

/** Lets the shell banner reopen a dialog that was put off. */
const reopenListeners = new Set<() => void>();
export function reopenSyncConflictDialog(): void {
  for (const listener of reopenListeners) listener();
}

function describe(counts: SyncCounts): string {
  const accounts = `${counts.accounts} account${counts.accounts === 1 ? '' : 's'}`;
  const transactions = `${counts.transactions} transaction${counts.transactions === 1 ? '' : 's'}`;
  return `${accounts}, ${transactions}`;
}

export function SyncConflictDialog({ engine, conflict }: { readonly engine: SyncEngine; readonly conflict: SyncConflict }): ReactElement {
  const titleId = useId();
  const bodyId = useId();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const reopen = (): void => setOpen(true);
    reopenListeners.add(reopen);
    return () => {
      reopenListeners.delete(reopen);
    };
  }, []);

  const choose = (keep: 'this-device' | 'other-device'): void => {
    if (busy) return;
    setBusy(true);
    setError(null);
    engine.resolveConflict(keep).then(
      () => setBusy(false),
      (err: unknown) => {
        setBusy(false);
        setError(err instanceof Error ? err.message : String(err));
      },
    );
  };

  return (
    <Dialog open={open} role="alertdialog" labelledBy={titleId} describedBy={bodyId} onDismiss={() => setOpen(false)} dismissible={!busy}>
      <h2 id={titleId} className="meridian-dialog__title">
        {conflict.kind === 'older-cloud' ? 'The synced copy is older than this device’s' : 'Both devices changed your data'}
      </h2>
      <div id={bodyId} className="meridian-dialog__body">
        <p>
          {conflict.kind === 'raced'
            ? 'Another device saved changes at the same moment as this one.'
            : conflict.kind === 'older-cloud'
              ? 'The copy in Google Drive is older than data this device already synced — it may have been restored or replaced outside Meridian.'
              : 'This device and another device both made changes before they could sync.'}{' '}
          Choose which copy to keep on all devices. The other copy is saved in Settings → Sync, so nothing is deleted.
        </p>
        <ul>
          <li>This device: {describe(conflict.thisCounts)}</li>
          <li>
            {conflict.kind === 'older-cloud' ? 'Google Drive copy' : 'Other device'}: {describe(conflict.otherCounts)} (saved {formatSyncTime(conflict.otherSavedAt)})
          </li>
        </ul>
      </div>
      {error !== null && (
        <p className="meridian-dialog__error" role="alert">
          {error}
        </p>
      )}
      <div className="meridian-dialog__actions">
        <Button aria-disabled={busy || undefined} onClick={() => !busy && setOpen(false)}>
          Decide later
        </Button>
        <Button aria-disabled={busy || undefined} onClick={() => choose('other-device')}>
          Keep other device’s data
        </Button>
        <Button variant="primary" aria-disabled={busy || undefined} onClick={() => choose('this-device')}>
          Keep this device’s data
        </Button>
      </div>
    </Dialog>
  );
}
