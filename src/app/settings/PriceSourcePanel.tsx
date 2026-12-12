/**
 * Settings → Price source: a Twelve Data key for automatic daily closing
 * prices of holdings that have a symbol (shown under AI providers).
 *
 * The key lives in browser storage only (see `src/market/price-settings.ts`);
 * nothing here is written to the database, backups or sync. The key field sits
 * in a real form with a hidden username so a browser password manager can
 * offer to save it; the hidden field is out of the tab order and hidden from
 * assistive technology.
 *
 * On a phone the privacy text is one short line with an Info button holding
 * the full text; nothing is dropped.
 */

import { useState, type ReactElement } from 'react';
import { Button, InfoTip, TextField } from '../../components/ui';
import { priceSettingsStore, usePriceSettings, type PriceSettingsStore } from '../../market/price-settings';
import { useIsPhone } from '../shell/useIsPhone';

const KEY_URL = 'https://twelvedata.com';

const PRIVACY = 'The key and the symbols of your holdings (for example ANT) are sent to Twelve Data to look up prices. Amounts, quantities and account names are never sent. Without "Remember", the key is forgotten when you close the browser. Remembered keys are stored unencrypted in this browser on this device. Keys never go into your data, backups or sync.';

export function PriceSourcePanel({ settingsStore }: { readonly settingsStore?: PriceSettingsStore }): ReactElement {
  const store = settingsStore ?? priceSettingsStore();
  const settings = usePriceSettings(store);
  const phone = useIsPhone();
  const [draft, setDraft] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <section className="settings-section m-card" aria-labelledby="price-source-title">
      <h2 id="price-source-title">Price source</h2>
      <p>Optional. Fetches the daily closing price of each holding that has a symbol, once a day when you open Investments. Prices you enter yourself are never replaced.</p>
      {settings.key !== undefined ? (
        <div className="settings-form">
          <p role="status">{settings.remembered ? 'Twelve Data key remembered on this device.' : 'Twelve Data key saved for this browser session.'}</p>
          <Button onClick={() => store.forgetKey()}>Forget Twelve Data key</Button>
        </div>
      ) : (
        <form
          className="settings-form"
          aria-label="Twelve Data key"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim() === '') return;
            if (store.setKey(draft, remember)) {
              setDraft('');
              setError(null);
            } else {
              setError('That does not look like a Twelve Data key. Copy it again from twelvedata.com; it has no spaces or special characters.');
            }
          }}
        >
          <input className="meridian-visually-hidden" type="text" name="username" autoComplete="username" value="twelvedata-api-key" readOnly tabIndex={-1} aria-hidden="true" />
          <TextField
            label="Twelve Data API key"
            type="password"
            name="password"
            autoComplete="current-password"
            spellCheck={false}
            value={draft}
            onChange={(e) => { setDraft(e.target.value); setError(null); }}
            {...(error !== null ? { error, validation: 'invalid' as const } : {})}
            helper={<>Get a free key at <a href={KEY_URL} target="_blank" rel="noreferrer noopener">twelvedata.com</a>.</>}
          />
          <label className="settings-theme__option"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember on this device</label>
          <Button type="submit" variant="primary" disabled={draft.trim() === ''}>Save Twelve Data key</Button>
        </form>
      )}
      {phone
        ? <div className="meridian-with-info">
          <p className="settings-help">Symbols and the key go to Twelve Data. Never amounts.</p>
          <InfoTip label="what gets sent">{PRIVACY}</InfoTip>
        </div>
        : <p className="settings-help">{PRIVACY}</p>}
    </section>
  );
}
