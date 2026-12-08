/**
 * Settings → Sync between devices.
 *
 * Set-up path: sign in with Google → either start a sync from this device
 * (shows the recovery code once, to be saved) or join the existing one with
 * the code (scan the QR shown on the other device, or type it). After that
 * the panel shows status and the occasional controls: add a device, show the
 * code, conflict copies, replace the code, turn sync off here.
 */

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Eye, EyeOff, RotateCcw, RefreshCw, ScanQrCode } from 'lucide-react';
import { Badge, Button, IconButton, InfoTip, Readout, ReadoutRow, ConfirmDialog, ErrorNote, TextField } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import type { ConflictCopy, SyncEngine, SyncStatus } from '../../sync/engine';
import { EnvelopeError } from '../../sync/envelope';
import { beginGoogleSignIn, usesNativeGoogleAuth } from '../../sync/google-auth';
import { parseRecoveryCode } from '../../sync/recovery-code';
import { useSync } from './SyncProvider';
import { reopenSyncConflictDialog } from './SyncConflictDialog';
import { QrCode } from './QrCode';
import { QrScanner, canScanQr } from './QrScanner';
import { StatusText } from '../settings/StatusText';
import { formatSyncTime, syncStatusText } from './format';
import './SyncPanel.css';

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const GOOGLE_PERMISSIONS_URL = 'https://myaccount.google.com/permissions';

/**
 * What signing out or turning off sync does at Google. The web build only forgets
 * the sign-in on this device (revoking it would need another network host, so the
 * owner chose not to; see docs/archive/audits/SECURITY_SWEEP_2026-10-14.md, S-04). The Android app
 * also asks Google to revoke, so the wording differs.
 */
function GoogleAccessNote(): ReactElement {
  const permissions = (
    <a href={GOOGLE_PERMISSIONS_URL} target="_blank" rel="noreferrer noopener">
      your Google Account permissions
    </a>
  );
  return usesNativeGoogleAuth() ? (
    <>Sign out and Turn off sync also ask Google to remove Meridian’s access to your Drive. If that does not work you will be told, and you can remove it in {permissions}.</>
  ) : (
    <>
      Sign out and Turn off sync only sign out on this device. Meridian stays on the list of apps with access to your
      Google Account until you remove it in {permissions}. The access it was given runs out by itself within about an hour.
    </>
  );
}

export function SyncPanel(): ReactElement {
  const { configured, engine, status, signInError, clearSignInError } = useSync();
  // A just-created code stays on screen until the person confirms saving it.
  const [newCode, setNewCode] = useState<string | null>(null);
  const phone = useIsPhone();

  let body: ReactElement;
  if (!configured) {
    body = <p>{phone ? 'Sync isn’t available in this build.' : 'Sync with Google Drive is not set up for this copy of Meridian (it needs a Google client ID when it is built).'}</p>;
  } else if (engine === null || status === null) {
    body = <p aria-busy="true">Loading sync settings…</p>;
  } else if (newCode !== null) {
    body = <NewRecoveryCode code={newCode} onDone={() => setNewCode(null)} />;
  } else if (status.phase === 'off') {
    body = (
      <>
        {phone ? (
          <div className="meridian-with-info">
            <p>Syncs through your Google Drive. Encrypted on this device first.</p>
            <InfoTip label="sync">
              Your data is encrypted on this device before it is uploaded, so Google cannot read it. Meridian only sees its own hidden app folder in your Drive.
            </InfoTip>
          </div>
        ) : (
          <p>
            Keep this device and your other devices in step through your Google Drive. Your data is encrypted on this
            device before it is uploaded, so Google cannot read it. Meridian only sees its own hidden app folder in your Drive.
          </p>
        )}
        <Button variant="primary" onClick={() => beginGoogleSignIn({ returnTo: '/settings/sync', chooseAccount: true })}>
          Sign in with Google
        </Button>
      </>
    );
  } else if (status.phase === 'setup' || (!engine.isSetUp && status.phase === 'waiting')) {
    body = <>
      {!phone && status.phase === 'waiting' && <p role="status">{statusLine(status)}</p>}
      <SetUp engine={engine} status={status} onCreated={setNewCode} />
    </>;
  } else {
    body = <SetUpView engine={engine} status={status} onNewCode={setNewCode} />;
  }

  return (
    <section className="settings-section m-card" aria-labelledby="sync-title">
      <h2 id="sync-title">Sync between devices</h2>
      {status !== null && <SyncStatusRow status={status} />}
      {signInError !== null && (
        <div className="sync-row">
          <ErrorNote title="Google sign-in did not finish" detail={signInError} />
          <Button size="sm" onClick={clearSignInError}>
            Dismiss
          </Button>
        </div>
      )}
      {body}
    </section>
  );
}

function SyncStatusRow({ status }: { readonly status: SyncStatus }): ReactElement {
  const phone = useIsPhone();
  const { text, attention } = syncStatusText(status, new Date(), true);
  const row = (
    <ReadoutRow minWidth="16rem">
      <Readout label="Sync status" testId="sync-status-row" value={<StatusText text={text} attention={attention} />} />
    </ReadoutRow>
  );
  // On a phone this is the one status line, so it is the live region.
  return phone ? <div role="status">{row}</div> : row;
}

function NewRecoveryCode({ code, onDone }: { readonly code: string; readonly onDone: () => void }): ReactElement {
  const phone = useIsPhone();
  return (
    <div className="sync-code-reveal" role="group" aria-label="Your recovery code">
      <p>
        <strong>Sync is on.</strong>{' '}
        {phone
          ? 'Save this recovery code — you need it to add a device or get your data back. Meridian can’t recover it.'
          : 'Save this recovery code somewhere safe — a password manager or a printed copy. You need it to add another device, and to get your data back if you lose all your devices. Meridian cannot recover it for you.'}
      </p>
      <p className="sync-code">{code}</p>
      <Button variant="primary" onClick={onDone}>
        I’ve saved my recovery code
      </Button>
    </div>
  );
}

function SetUp({ engine, status, onCreated }: { readonly engine: SyncEngine; readonly status: SyncStatus; readonly onCreated: (code: string) => void }): ReactElement {
  const [cloud, setCloud] = useState<'checking' | 'none' | 'exists'>('checking');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const phone = useIsPhone();

  const check = useCallback(() => {
    setError(null);
    setCloud('checking');
    engine.hasCloudVault().then(
      (exists) => setCloud(exists ? 'exists' : 'none'),
      (err: unknown) => setError(message(err)),
    );
  }, [engine]);
  useEffect(check, [check]);

  const start = (): void => {
    setBusy(true);
    setError(null);
    engine.createVault().then(
      (code) => {
        setBusy(false);
        onCreated(code);
      },
      (err: unknown) => {
        setBusy(false);
        setError(message(err));
      },
    );
  };

  return (
    <>
      <p>Signed in to Google{status.googleEmail !== null ? ` as ${status.googleEmail}` : ''}.</p>
      {error !== null && (
        <div className="sync-row">
          <ErrorNote title="Could not check your Google Drive" detail={error} />
          <Button size="sm" onClick={check}>
            Try again
          </Button>
        </div>
      )}
      {cloud === 'checking' && error === null && <p aria-busy="true">Checking your Google Drive…</p>}
      {cloud === 'none' && (
        <>
          <p>{phone ? 'No synced device found.' : 'No other device syncs with this Google account yet. Start syncing with the data on this device.'}</p>
          <Button variant="primary" aria-disabled={busy || undefined} onClick={() => !busy && start()}>
            {busy ? 'Starting…' : phone ? 'Start syncing' : 'Start syncing from this device'}
          </Button>
        </>
      )}
      {cloud === 'exists' && <JoinForm engine={engine} intro="Your data is already syncing from another device. Enter its recovery code to join." />}
      <p>
        <Button size="sm" variant="ghost" onClick={() => void engine.signOut()}>
          {phone ? 'Switch account' : 'Use a different Google account'}
        </Button>
      </p>
    </>
  );
}

function JoinForm({ engine, intro }: { readonly engine: SyncEngine; readonly intro: string }): ReactElement {
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phone = useIsPhone();

  const join = useCallback(
    (text: string) => {
      setBusy(true);
      setError(null);
      void (async () => {
        try {
          await engine.joinVault(await parseRecoveryCode(text));
        } catch (err) {
          setError(err instanceof EnvelopeError && err.code === 'wrong-key' ? 'That recovery code is for a different sync.' : message(err));
        } finally {
          setBusy(false);
        }
      })();
    },
    [engine],
  );
  const onScanned = useCallback(
    (text: string) => {
      setScanning(false);
      setCode(text);
      join(text);
    },
    [join],
  );

  return (
    <div className="sync-join">
      <p>{intro}</p>
      <p className="settings-help">
        {phone
          ? 'This device’s data is replaced; a copy is kept.'
          : 'On a device that already syncs, open Settings → Sync and choose “Add another device” to show the code. Any data on this device is replaced by the synced data; a copy of it is kept under conflict copies.'}
      </p>
      {scanning ? (
        <QrScanner onCode={onScanned} onClose={() => setScanning(false)} />
      ) : (
        <div className="settings-form">
          <TextField
            label="Recovery code"
            value={code}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => setCode(e.target.value)}
            {...(error !== null ? { validation: 'invalid' as const, error } : {})}
          />
          <Button variant="primary" aria-disabled={busy || undefined} onClick={() => !busy && join(code)}>
            {busy ? 'Joining…' : 'Join sync'}
          </Button>
          {canScanQr() && (phone
            ? <IconButton icon={ScanQrCode} label="Scan QR code" variant="secondary" onClick={() => setScanning(true)} />
            : <Button onClick={() => setScanning(true)}>Scan QR code</Button>)}
        </div>
      )}
    </div>
  );
}

function statusLine(status: SyncStatus): string {
  const last = status.lastSyncedAt !== null ? ` Last synced ${formatSyncTime(status.lastSyncedAt)}.` : '';
  switch (status.phase) {
    case 'synced':
      return `Up to date.${last}`;
    case 'syncing':
      return 'Syncing…';
    case 'waiting':
      return 'Another device is replacing the recovery code. Sync will continue when it finishes.';
    case 'offline':
      return `Offline — changes will sync when you are back online.${last}`;
    case 'needs-sign-in':
      return `Paused — sign in to Google again.${last}`;
    case 'conflict':
      return 'Paused — choose which copy of your data to keep.';
    case 'key-changed':
      return 'Paused — the recovery code was changed on another device.';
    case 'error':
      return `Problem: ${status.message ?? 'unknown'}${last}`;
    default:
      return '';
  }
}

function SetUpView({ engine, status, onNewCode }: { readonly engine: SyncEngine; readonly status: SyncStatus; readonly onNewCode: (code: string) => void }): ReactElement {
  const [show, setShow] = useState<'none' | 'add-device' | 'code'>('none');
  const [code, setCode] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'replace' | 'off' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phone = useIsPhone();

  useEffect(() => {
    if (show === 'none') return;
    void engine.recoveryCode().then(setCode);
    void engine.recoveryQr().then(setQr);
  }, [engine, show]);

  const confirmAction = (): void => {
    setBusy(true);
    setError(null);
    const action = confirm === 'replace' ? engine.replaceKey().then(onNewCode) : engine.turnOff();
    action.then(
      () => {
        setBusy(false);
        setConfirm(null);
        setShow('none');
      },
      (err: unknown) => {
        setBusy(false);
        setError(message(err));
      },
    );
  };

  return (
    <>
      {/* A phone has one status line: the Readout above, which already carries the email. */}
      {!phone && <>
        <p role="status" data-testid="sync-status-line">
          <Badge tone={status.phase === 'synced' ? 'positive' : status.phase === 'syncing' ? 'neutral' : 'attention'}>
            {status.phase === 'synced' ? 'Synced' : status.phase === 'syncing' ? 'Syncing' : 'Paused'}
          </Badge>{' '}
          {statusLine(status)}
        </p>
        {status.googleEmail !== null && <p className="settings-help">Google account: {status.googleEmail}</p>}
      </>}
      {status.oldCopiesPending && (
        <p className="settings-help" data-testid="sync-old-copies-note">
          Some old copies are still being removed from Google Drive; this finishes on the next sync.
        </p>
      )}

      {status.phase === 'key-changed' ? (
        <JoinForm engine={engine} intro="Enter the new recovery code from the device where it was changed." />
      ) : (
        <div className="settings-form">
          {status.phase === 'needs-sign-in' && (
            <Button variant="primary" onClick={() => beginGoogleSignIn({ returnTo: '/settings/sync', loginHint: status.googleEmail })}>
              Sign in again
            </Button>
          )}
          {status.phase === 'conflict' && (
            <Button variant="primary" onClick={reopenSyncConflictDialog}>
              Choose which copy to keep
            </Button>
          )}
          {phone
            ? <IconButton icon={RefreshCw} label="Sync now" variant="secondary" onClick={() => void engine.sync()} />
            : <Button onClick={() => void engine.sync()}>Sync now</Button>}
          <Button aria-expanded={show === 'add-device'} onClick={() => setShow(show === 'add-device' ? 'none' : 'add-device')}>
            {phone ? 'Add device' : 'Add another device'}
          </Button>
          {phone
            ? <IconButton icon={show === 'code' ? EyeOff : Eye} label={show === 'code' ? 'Hide recovery code' : 'Show recovery code'} variant="secondary"
              aria-expanded={show === 'code'} onClick={() => setShow(show === 'code' ? 'none' : 'code')} />
            : <Button aria-expanded={show === 'code'} onClick={() => setShow(show === 'code' ? 'none' : 'code')}>
              {show === 'code' ? 'Hide recovery code' : 'Show recovery code'}
            </Button>}
        </div>
      )}

      {show === 'add-device' && (
        <div className="sync-add-device">
          <p>
            {phone
              ? 'On the other device: Settings → Sync, sign in with this Google account, then scan or type this code.'
              : 'On the other device, install or open Meridian, go to Settings → Sync, sign in with the same Google account, then scan this code (or type the recovery code below it).'}
          </p>
          {qr !== null && <QrCode text={qr} label="QR code containing your sync recovery code" />}
          {code !== null && <p className="sync-code">{code}</p>}
          <p className="settings-help">
            {phone
              ? 'Anyone with this code and your Google account can read your data.'
              : 'Anyone with this code and access to your Google account can read your data. Close this when you are done.'}
          </p>
        </div>
      )}
      {show === 'code' && code !== null && <p className="sync-code">{code}</p>}

      <ConflictCopies engine={engine} refresh={`${status.phase}|${status.lastSyncedAt ?? ''}`} />

      <details className="sync-more">
        <summary>More sync options</summary>
        <div className="settings-form">
          <Button onClick={() => setConfirm('replace')}>Replace recovery code…</Button>
          <Button onClick={() => void engine.signOut()}>Sign out of Google</Button>
          <Button variant="destructive" onClick={() => setConfirm('off')}>
            Turn off sync on this device…
          </Button>
        </div>
        {phone ? (
          <div className="meridian-with-info">
            <p className="settings-help">{usesNativeGoogleAuth() ? 'Sign out also asks Google to remove access.' : 'Sign out only signs out on this device.'}</p>
            <InfoTip label="Google access">
              <span data-testid="sync-google-access-note"><GoogleAccessNote /></span>
            </InfoTip>
          </div>
        ) : (
          <p className="settings-help" data-testid="sync-google-access-note">
            <GoogleAccessNote />
          </p>
        )}
      </details>

      <ConfirmDialog
        open={confirm === 'replace'}
        title="Replace the recovery code?"
        confirmLabel="Replace recovery code"
        busy={busy}
        error={error}
        onConfirm={confirmAction}
        onCancel={() => setConfirm(null)}
      >
        <p>
          {phone
            ? 'This re-encrypts your synced data with a new recovery code; your other devices stop syncing until you enter it on them. If a conflict is waiting or another device has newer changes, sort that out and sync first.'
            : 'Use this if a device was lost or the code may have been seen. The synced data is re-encrypted from this device’s data with a new code, and saved conflict copies are kept under the new code. If a conflict is waiting, choose which copy to keep first; if another device has newer changes, sync first. Your other devices stop syncing until you enter the new code on them.'}
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'off'}
        title="Turn off sync on this device?"
        confirmLabel="Turn off sync"
        busy={busy}
        error={error}
        onConfirm={confirmAction}
        onCancel={() => setConfirm(null)}
      >
        <p>
          This device stops syncing and forgets its recovery code and Google sign-in. Your data stays on this device, and
          the synced copy stays in Google Drive for your other devices.
        </p>
        <p data-testid="sync-off-google-access-note">
          <GoogleAccessNote />
        </p>
      </ConfirmDialog>
    </>
  );
}

/** `refresh` changes whenever sync state moves on, so a newly saved copy appears. */
function ConflictCopies({ engine, refresh }: { readonly engine: SyncEngine; readonly refresh: string }): ReactElement | null {
  const [copies, setCopies] = useState<ConflictCopy[] | null>(null);
  const [restoring, setRestoring] = useState<ConflictCopy | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phone = useIsPhone();

  const load = useCallback(() => {
    engine.listConflictCopies().then(setCopies, () => setCopies(null));
  }, [engine]);
  useEffect(load, [load, refresh]);

  if (copies === null || copies.length === 0) return null;

  const restore = (): void => {
    if (restoring === null) return;
    setBusy(true);
    setError(null);
    engine.restoreConflictCopy(restoring.id).then(
      () => {
        setBusy(false);
        setRestoring(null);
        load();
      },
      (err: unknown) => {
        setBusy(false);
        setError(message(err));
      },
    );
  };

  return (
    <div className="sync-copies">
      <h3>Conflict copies</h3>
      {!phone && <p className="settings-help">Data set aside when a sync conflict was resolved. The newest 10 are kept.</p>}
      <ul>
        {copies.map((copy) => (
          <li key={copy.id}>
            {copy.source === 'this-device' ? 'This device’s data' : 'Other device’s data'}, saved {formatSyncTime(copy.savedAt)}{' '}
            {phone
              ? <IconButton icon={RotateCcw} label="Restore…" tip="Restore" onClick={() => setRestoring(copy)} />
              : <Button size="sm" onClick={() => setRestoring(copy)}>Restore…</Button>}{' '}
            <Button size="sm" variant="ghost" onClick={() => void engine.deleteConflictCopy(copy.id).then(load)}>
              Delete
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={restoring !== null}
        title="Restore this conflict copy?"
        confirmLabel="Restore copy"
        busy={busy}
        error={error}
        onConfirm={restore}
        onCancel={() => setRestoring(null)}
      >
        <p>
          All your data on every synced device is replaced by this copy. The data it replaces is saved as another conflict
          copy first.
        </p>
      </ConfirmDialog>
    </div>
  );
}
