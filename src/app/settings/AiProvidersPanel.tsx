/**
 * Settings → AI providers: connect Anthropic or OpenRouter with your own key
 * and choose the model used to read scanned receipts and, if the person
 * chooses it on the Assistant page, to answer their questions.
 *
 * Keys and choices live in browser storage only (see `src/ai/settings.ts`);
 * nothing here is written to the database, backups or sync. Loading
 * OpenRouter's model list fetches its public list and sends no key.
 *
 * On a phone (issue 139) the privacy text is one short line with an Info
 * button holding the full text; nothing is dropped.
 */

import { useState, type ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import {
  AI_PROVIDERS,
  ANTHROPIC_MODELS,
  aiSettingsStore,
  isAiProviderId,
  listOpenRouterVisionModels,
  useAiSettings,
  type AiModel,
  type AiProviderId,
  type AiSettingsStore,
} from '../../ai';
import { Button, InfoTip, SelectField, TextField } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';

export interface AiProvidersPanelProps {
  readonly settingsStore?: AiSettingsStore;
  /** Test seam for OpenRouter's model list. */
  readonly loadOpenRouterModels?: () => Promise<AiModel[]>;
}

function modelLabel(model: AiModel): string {
  return model.readsPdf ? `${model.label} · reads PDFs` : model.label;
}

function KeyEntry({ provider, store }: { readonly provider: AiProviderId; readonly store: AiSettingsStore }): ReactElement {
  const settings = useAiSettings(store);
  const phone = useIsPhone();
  const [draft, setDraft] = useState('');
  const [remember, setRemember] = useState(false);
  const info = AI_PROVIDERS[provider];
  if (settings.keys[provider] !== undefined) {
    return <div className="settings-form">
      <p role="status">{phone
        ? (settings.remembered[provider] ? 'Key remembered on this device' : 'Key saved for this session')
        : `${info.label} key ${settings.remembered[provider] ? 'remembered on this device' : 'saved for this browser session'}.`}</p>
      <Button onClick={() => store.forgetKey(provider)}>{phone ? 'Forget key' : `Forget ${info.label} key`}</Button>
    </div>;
  }
  const keyHelper = phone
    ? <>Sent only to {info.label}. <a className="settings-icon-link" href={info.keyUrl} target="_blank" rel="noreferrer noopener" aria-label="Get a key"><ExternalLink size={18} aria-hidden={true} /></a></>
    : <>Create one at <a href={info.keyUrl} target="_blank" rel="noreferrer noopener">{info.keyUrl.replace(/^https:\/\//, '')}</a>. It is sent only to {info.label}.</>;
  return <form className="settings-form" onSubmit={(e) => { e.preventDefault(); if (draft.trim() !== '') { store.setKey(provider, draft, remember); setDraft(''); } }}>
    <TextField label={`${info.label} API key`} type="password" autoComplete="off" spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} helper={keyHelper} />
    <label className="settings-theme__option"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember on this device</label>
    <Button type="submit" variant="primary" disabled={draft.trim() === ''}>Save key</Button>
    {phone
      ? <div className="meridian-with-info">
        <p className="settings-help">Remembered keys are stored unencrypted on this device.</p>
        <InfoTip label="remembered keys">
          Without "Remember", the key is forgotten when you close the browser. Remembered keys are stored unencrypted in this browser on this device. Keys never go into your data, backups or sync.
        </InfoTip>
      </div>
      : <p className="settings-help">Without "Remember", the key is forgotten when you close the browser. Remembered keys are stored unencrypted in this browser on this device. Keys never go into your data, backups or sync.</p>}
  </form>;
}

function OpenRouterModelPicker({ store, load }: { readonly store: AiSettingsStore; readonly load: () => Promise<AiModel[]> }): ReactElement {
  const settings = useAiSettings(store);
  const phone = useIsPhone();
  const [models, setModels] = useState<AiModel[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = settings.models.openrouter;

  async function fetchModels(): Promise<void> {
    setBusy(true); setError(null);
    try { setModels(await load()); }
    catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
    finally { setBusy(false); }
  }

  return <div className="settings-form">
    {models === null
      ? <>
        {(!phone || chosen !== null) && <p>{chosen === null ? 'No model chosen yet.' : <>Model: {modelLabel(chosen)}</>}</p>}
        <Button disabled={busy} onClick={() => void fetchModels()}>{busy ? 'Loading models…' : chosen === null ? 'Choose a model' : 'Change model'}</Button>
        <p className="settings-help">{phone ? 'Your key is not sent.' : "Loads OpenRouter's public list of models that read images. Your key is not sent."}</p>
      </>
      : <SelectField label="OpenRouter model" value={chosen?.id ?? ''}
        onChange={(e) => { const next = models.find((m) => m.id === e.target.value); if (next !== undefined) store.setModel('openrouter', next); }}
        options={[...(chosen === null ? [{ value: '', label: 'Choose a model' }] : []), ...(chosen !== null && !models.some((m) => m.id === chosen.id) ? [{ value: chosen.id, label: modelLabel(chosen) }] : []), ...models.map((m) => ({ value: m.id, label: modelLabel(m) }))]}
        helper={phone ? 'Only “reads PDFs” models take PDF receipts.' : 'For PDF receipts choose a model marked "reads PDFs"; other models can read photos only.'} />}
    {error !== null && <p role="alert">{error}</p>}
  </div>;
}

export function AiProvidersPanel({ settingsStore, loadOpenRouterModels = () => listOpenRouterVisionModels() }: AiProvidersPanelProps): ReactElement {
  const store = settingsStore ?? aiSettingsStore();
  const settings = useAiSettings(store);
  const phone = useIsPhone();
  const provider = settings.provider;
  const sent = provider === null ? null : (
    <>Before a receipt is sent, the scan screen names where it goes and asks you to agree, once per session. The Assistant asks separately before it sends a summary of your figures, including your category, goal and plan names and the month's top shops and biggest spends. Anything sent to {AI_PROVIDERS[provider].label} is seen by {AI_PROVIDERS[provider].recipients}</>
  );
  return (
    <section className="settings-section m-card" aria-labelledby="ai-providers-title">
      <h2 id="ai-providers-title">AI providers</h2>
      {phone
        ? <div className="meridian-with-info">
          <p>Optional. Reads receipts and powers the Assistant if you choose it.</p>
          <InfoTip label="AI providers">
            Without a provider you can still scan a receipt and type its details in yourself, and the Assistant answers on this device.
          </InfoTip>
        </div>
        : <p>Used to read scanned receipts, and by the Assistant if you choose it there. Optional: without a provider you can still scan a receipt and type its details in yourself, and the Assistant answers on this device.</p>}
      <div className="settings-form">
        <SelectField label="AI provider" value={provider ?? ''}
          onChange={(e) => store.setProvider(isAiProviderId(e.target.value) ? e.target.value : null)}
          options={[{ value: '', label: 'None' }, { value: 'anthropic', label: 'Anthropic' }, { value: 'openrouter', label: 'OpenRouter' }]} />
      </div>
      {provider !== null && <>
        <KeyEntry key={provider} provider={provider} store={store} />
        {provider === 'anthropic'
          ? <div className="settings-form"><SelectField label="Anthropic model" value={settings.models.anthropic.id}
            onChange={(e) => { const next = ANTHROPIC_MODELS.find((m) => m.id === e.target.value); if (next !== undefined) store.setModel('anthropic', next); }}
            options={ANTHROPIC_MODELS.map((m) => ({ value: m.id, label: m.label }))} {...(phone ? {} : { helper: 'All of these read photos and PDFs.' })} /></div>
          : <OpenRouterModelPicker store={store} load={loadOpenRouterModels} />}
        {phone
          ? <div className="meridian-with-info">
            <p className="settings-help">Receipts and Assistant summaries go to {AI_PROVIDERS[provider].label} only after you agree.</p>
            <InfoTip label="what gets sent">{sent}</InfoTip>
          </div>
          : <p className="settings-help">{sent}</p>}
      </>}
    </section>
  );
}
