/**
 * The lock screen in front of the whole app when App lock is on (see app-lock.ts). Meridian opens
 * locked, and locks again when it has been out of sight for the chosen time. While locked, the app
 * underneath stays mounted (so a half-filled form isn't lost) but is hidden, inert and covered.
 *
 * The lock screen is a native modal `<dialog>`, like the shared Dialog, so it sits in the browser's
 * top layer: a dialog that was already open (Transaction details, say) cannot stay above it, and
 * everything else is blocked while it is up. If any other dialog opens while locked, the lock
 * screen is raised above it again, and Escape or Back cannot close it.
 */
import { Fingerprint } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { APP_LOCK_CHANGED, readAppLock, verifyOwner, type AppLockSettings } from './app-lock';
import './AppLockGate.css';

function raise(dialog: HTMLDialogElement): void {
  if (typeof dialog.showModal === 'function') {
    // Closing and showing again puts it last in the top layer, above any other open dialog.
    if (dialog.open) dialog.close();
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

function lower(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

export function AppLockGate({ children }: { readonly children: ReactNode }): ReactElement {
  const lockRef = useRef<HTMLDialogElement>(null);
  const [settings, setSettings] = useState<AppLockSettings | null>(() => readAppLock());
  const [locked, setLocked] = useState(() => readAppLock() !== null);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);
  const hiddenAt = useRef<number | null>(null);
  const autoTried = useRef(false);
  // The phone's own fingerprint or PIN prompt can hide the page for a moment; that must not re-lock.
  const promptOpenUntil = useRef(0);

  // Turning the lock on in Settings doesn't lock the open app; turning it off unlocks it.
  useEffect(() => {
    const changed = (): void => {
      const next = readAppLock();
      setSettings(next);
      if (next === null) setLocked(false);
    };
    window.addEventListener(APP_LOCK_CHANGED, changed);
    window.addEventListener('storage', changed);
    return () => {
      window.removeEventListener(APP_LOCK_CHANGED, changed);
      window.removeEventListener('storage', changed);
    };
  }, []);

  useEffect(() => {
    if (settings === null) return;
    const onVisibility = (): void => {
      if (Date.now() < promptOpenUntil.current) return;
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now();
        // "Right away" covers the app before the phone takes its app-switcher picture.
        if (settings.afterMs === 0) setLocked(true);
        return;
      }
      const since = hiddenAt.current;
      hiddenAt.current = null;
      if (since !== null && Date.now() - since >= settings.afterMs) {
        autoTried.current = false;
        setFailed(false);
        setLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [settings]);

  const unlock = useCallback((): void => {
    if (settings === null || checking) return;
    setChecking(true);
    setFailed(false);
    promptOpenUntil.current = Number.POSITIVE_INFINITY;
    void verifyOwner(settings.credentialId).then((ok) => {
      promptOpenUntil.current = Date.now() + 1500;
      hiddenAt.current = null;
      setChecking(false);
      if (ok) setLocked(false);
      else setFailed(true);
    });
  }, [settings, checking]);

  // Ask once by itself when the lock screen shows; some browsers need a tap, so the button stays.
  useEffect(() => {
    if (!locked || settings === null || autoTried.current || document.visibilityState !== 'visible') return;
    autoTried.current = true;
    unlock();
  }, [locked, settings, unlock]);

  const showLock = locked && settings !== null;
  const showLockRef = useRef(showLock);
  showLockRef.current = showLock;

  // Show the lock screen as a top-layer modal, and keep it on top while it is up.
  useLayoutEffect(() => {
    const dialog = lockRef.current;
    if (!showLock || dialog === null) return;
    raise(dialog);
    const observer = new MutationObserver((records) => {
      const otherOpened = records.some((record) => record.target !== dialog
        && record.target instanceof HTMLDialogElement && record.target.hasAttribute('open'));
      if (otherOpened) raise(dialog);
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => {
      observer.disconnect();
      if (dialog.hasAttribute('open')) lower(dialog);
    };
  }, [showLock]);

  const refuseClose = (event: SyntheticEvent): void => { event.preventDefault(); };

  return (
    <>
      <div className="app-lock__app" {...(showLock ? { inert: true, 'aria-hidden': true } : {})}>{children}</div>
      {showLock && (
        <dialog ref={lockRef} className="app-lock" aria-labelledby="app-lock-title"
          onCancel={refuseClose}
          onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); } }}
          onClose={() => { const dialog = lockRef.current; if (dialog !== null && showLockRef.current && !dialog.open) raise(dialog); }}>
          <div className="app-lock__body">
            <span className="app-lock__icon" aria-hidden={true}><Fingerprint size={36} /></span>
            <h1 id="app-lock-title" className="app-lock__title">Meridian is locked</h1>
            <p className="app-lock__text">Use your fingerprint, face or phone PIN to open it.</p>
            {failed && <p className="app-lock__error" role="alert">That didn&rsquo;t unlock Meridian. Try again.</p>}
          </div>
          <button type="button" className="app-lock__button m-press" onClick={unlock} aria-busy={checking}>
            <Fingerprint size={20} aria-hidden={true} />
            {checking ? 'Waiting for your phone…' : 'Unlock'}
          </button>
        </dialog>
      )}
    </>
  );
}
