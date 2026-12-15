/**
 * Settings on a phone in the approved board's look (meridian-ds/board/Settings and SettingsSecurity):
 * a card that says the data stays on this phone, the board's five rows with tinted icons, a second
 * card for the sections the board leaves out (Sync, Categories, Rules), and the Security page.
 */
import { ChevronRight, Database, Eye, Lock, Palette, RefreshCw, ShieldCheck, Smartphone, Sparkles, Tags, Wallet, Wand2 } from 'lucide-react';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { LucideIcon } from 'lucide-react';
import { ACCENT_OPTIONS, readAccentPreference } from '../theme/accent';
import { HIDDEN_AMOUNT } from '../overview/HomeParts';
import {
  appLockAvailable, createLockCredential, LOCK_AFTER_CHOICES, onAndroidApp, readAppLock, verifyOwner, writeAppLock, type AppLockSettings,
} from '../security/app-lock';
import './SettingsPhone.css';

/** The same key Home's eye uses, so the choice is one setting in two places. */
export const HIDE_BALANCES_KEY = 'meridian.home.hide-balances.v1';

export function readHideBalances(): boolean {
  try { return window.localStorage.getItem(HIDE_BALANCES_KEY) === '1'; } catch { return false; }
}

type Tint = 'indigo' | 'green' | 'violet' | 'amber' | 'teal' | 'grey' | 'rose';

interface Row { readonly to: string; readonly label: string; readonly summary: ReactNode; readonly icon: LucideIcon; readonly tint: Tint }

function Rows({ label, rows }: { readonly label: string; readonly rows: readonly Row[] }): ReactElement {
  return (
    <ul className="settings-phone__card settings-phone__rows" aria-label={label}>
      {rows.map((row) => {
        const Icon = row.icon;
        return (
          <li key={row.to}>
            <Link className="settings-phone__row m-press" to={row.to}>
              <span className={`settings-phone__icon m-tint--${row.tint}`} aria-hidden={true}><Icon size={20} /></span>
              <span className="settings-phone__text">
                <span className="settings-phone__label">{row.label}</span>
                {row.summary !== null && <span className="settings-phone__summary">{row.summary}</span>}
              </span>
              <ChevronRight size={20} aria-hidden={true} className="settings-phone__chevron" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The phone list. `live` carries the Sync and Data status lines the desktop list shows too. */
export function PhoneSettingsIndex({ live }: { readonly live: { readonly sync?: ReactNode; readonly data?: ReactNode } }): ReactElement {
  const accent = ACCENT_OPTIONS.find((option) => option.value === readAccentPreference())?.label ?? 'Indigo';
  const hidden = readHideBalances();
  return (
    <div className="settings-phone">
      <section className="settings-phone__card settings-phone__who" aria-label="This phone">
        <span className="settings-phone__avatar" aria-hidden={true}><Smartphone size={24} /></span>
        <span className="settings-phone__text">
          <span className="settings-phone__who-title">Meridian</span>
          <span className="settings-phone__who-sub">Data kept on this phone</span>
        </span>
      </section>
      <nav aria-label="Settings sections" className="settings-phone__nav">
        <Rows label="Main settings" rows={[
          { to: '/settings/appearance', label: 'Appearance', summary: `Accent colour: ${accent}`, icon: Palette, tint: 'indigo' },
          { to: '/settings/accounts', label: 'Accounts', summary: 'Add, rename and archive accounts', icon: Wallet, tint: 'green' },
          { to: '/settings/ai-providers', label: 'AI provider', summary: 'Used by Ask and receipt reading', icon: Sparkles, tint: 'violet' },
          { to: '/settings/security', label: 'Security', summary: hidden ? 'Balances hidden when Home opens' : 'Balances shown when Home opens', icon: ShieldCheck, tint: 'amber' },
          { to: '/settings/data', label: 'Export or restore data', summary: live.data ?? 'Backups and restore', icon: Database, tint: 'teal' },
        ]} />
        <Rows label="More settings" rows={[
          { to: '/settings/sync', label: 'Sync', summary: live.sync ?? 'Keep your devices in step', icon: RefreshCw, tint: 'grey' },
          { to: '/settings/categories', label: 'Categories', summary: null, icon: Tags, tint: 'rose' },
          { to: '/settings/rules', label: 'Rules', summary: null, icon: Wand2, tint: 'indigo' },
        ]} />
      </nav>
      <p className="settings-phone__version">Meridian 1.0</p>
    </div>
  );
}

/** Settings > Security (new): hide balances when Home opens, with a preview. */
/** App lock and Hide balances, as on the board's Security page (SettingsSecurity.dc.html). */
export function PhoneSecurity(): ReactElement {
  const [hidden, setHidden] = useState(readHideBalances);
  const toggle = (): void => setHidden((was) => {
    try { window.localStorage.setItem(HIDE_BALANCES_KEY, was ? '0' : '1'); } catch { /* the choice just isn't kept */ }
    return !was;
  });
  const [lock, setLock] = useState<AppLockSettings | null>(() => readAppLock());
  const [available, setAvailable] = useState<boolean | null>(null);
  const [lockBusy, setLockBusy] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void appLockAvailable().then((ok) => { if (live) setAvailable(ok); });
    return () => { live = false; };
  }, []);

  const toggleLock = (): void => {
    if (lockBusy) return;
    setLockBusy(true);
    setLockError(null);
    const turnOn = lock === null;
    const work = turnOn
      ? createLockCredential().then(async (credentialId) => {
        // Check the new passkey opens Meridian before relying on it.
        if (!(await verifyOwner(credentialId))) throw new Error('check');
        const next = { credentialId, afterMs: 0 };
        writeAppLock(next);
        setLock(next);
      })
      : verifyOwner(lock.credentialId).then((ok) => {
        if (!ok) throw new Error('check');
        writeAppLock(null);
        setLock(null);
      });
    void work
      .catch(() => setLockError(turnOn
        ? 'App lock is still off. Your phone didn\u2019t confirm your fingerprint or PIN.'
        : 'App lock is still on. Your phone didn\u2019t confirm your fingerprint or PIN.'))
      .finally(() => setLockBusy(false));
  };
  const pickAfter = (afterMs: number): void => {
    if (lock === null) return;
    const next = { ...lock, afterMs };
    writeAppLock(next);
    setLock(next);
  };
  const lockSummary = available === false && lock === null
    ? (onAndroidApp() ? 'Set a screen lock on this phone first' : 'This browser can\u2019t use your fingerprint or PIN')
    : 'Fingerprint or phone PIN';

  return (
    <div className="settings-phone">
      <div className="settings-phone__card settings-phone__switches">
        <div className="settings-phone__switch-row">
          <span className="settings-phone__icon m-tint--amber" aria-hidden={true}><Lock size={20} /></span>
          <span className="settings-phone__text">
            <span className="settings-phone__label" id="app-lock-label">App lock</span>
            <span className="settings-phone__summary" id="app-lock-summary">{lockSummary}</span>
          </span>
          <button type="button" role="switch" aria-checked={lock !== null} aria-labelledby="app-lock-label" aria-describedby="app-lock-summary"
            aria-busy={lockBusy} aria-disabled={lock === null && available !== true}
            className="settings-phone__switch m-press" onClick={() => { if (lock !== null || available === true) toggleLock(); }}>
            <span className="settings-phone__knob" />
          </button>
        </div>
        {lockError !== null && <p className="settings-phone__error" role="alert">{lockError}</p>}
        {lock !== null && (
          <div className="settings-phone__after">
            <span className="settings-phone__after-label" id="lock-after-label">Lock again after</span>
            <div role="group" aria-labelledby="lock-after-label" className="settings-phone__chips">
              {LOCK_AFTER_CHOICES.map((choice) => (
                <button key={choice.ms} type="button" aria-pressed={lock.afterMs === choice.ms}
                  className="settings-phone__chip m-press" onClick={() => pickAfter(choice.ms)}>{choice.label}</button>
              ))}
            </div>
          </div>
        )}
        <div className="settings-phone__switch-row">
          <span className="settings-phone__icon m-tint--indigo" aria-hidden={true}><Eye size={20} /></span>
          <span className="settings-phone__text">
            <span className="settings-phone__label" id="hide-balances-label">Hide balances when opening</span>
            <span className="settings-phone__summary">Tap the eye on Home to show them</span>
          </span>
          <button type="button" role="switch" aria-checked={hidden} aria-labelledby="hide-balances-label" className="settings-phone__switch m-press" onClick={toggle}>
            <span className="settings-phone__knob" />
          </button>
        </div>
      </div>
      <section className="m-card m-card--hero settings-phone__preview" aria-label="Preview">
        <span className="settings-phone__preview-note">Home will open like this</span>
        <span className="settings-phone__preview-label">Net worth</span>
        <span className="settings-phone__preview-value" data-testid="security-preview">{hidden ? HIDDEN_AMOUNT : 'Shown'}</span>
      </section>
    </div>
  );
}
