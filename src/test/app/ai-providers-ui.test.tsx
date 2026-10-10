// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createAiSettingsStore, type AiModel, type StorageAccess } from '../../ai';
import { AiProvidersPanel } from '../../app/settings/AiProvidersPanel';

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); });

const storage: StorageAccess = { local: () => localStorage, session: () => sessionStorage };
const models: AiModel[] = [
  { id: 'acme/docs', label: 'Acme Docs', readsPdf: true, structuredOutput: true },
  { id: 'acme/vision', label: 'Acme Vision', readsPdf: false, structuredOutput: true },
];

describe('Settings: AI providers', () => {
  it('connects OpenRouter with a remembered key and a chosen model, then forgets the key', async () => {
    const user = userEvent.setup();
    const store = createAiSettingsStore(storage);
    render(<AiProvidersPanel settingsStore={store} loadOpenRouterModels={async () => models} />);
    await user.selectOptions(screen.getByLabelText('Provider for receipt scanning'), 'openrouter');
    expect(screen.getByText(/OpenRouter, which passes it on/)).toBeDefined();
    await user.type(screen.getByLabelText('OpenRouter API key'), 'sk-or-secret');
    await user.click(screen.getByLabelText('Remember on this device'));
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    expect(screen.getByText('OpenRouter key remembered on this device.')).toBeDefined();
    expect(screen.queryByDisplayValue('sk-or-secret')).toBeNull();
    expect(localStorage.getItem('meridian.ai.keys.v1')).toContain('sk-or-secret');

    await user.click(screen.getByRole('button', { name: 'Choose a model' }));
    const picker = await screen.findByLabelText('OpenRouter model');
    expect(screen.getByRole('option', { name: 'Acme Docs · reads PDFs' })).toBeDefined();
    await user.selectOptions(picker, 'acme/vision');
    expect(store.getSnapshot().models.openrouter?.id).toBe('acme/vision');

    await user.click(screen.getByRole('button', { name: 'Forget OpenRouter key' }));
    expect(localStorage.getItem('meridian.ai.keys.v1')).toBeNull();
    expect(screen.getByLabelText('OpenRouter API key')).toBeDefined();
  });

  it('keeps an unremembered key for the session only', async () => {
    const user = userEvent.setup();
    render(<AiProvidersPanel settingsStore={createAiSettingsStore(storage)} loadOpenRouterModels={async () => models} />);
    await user.selectOptions(screen.getByLabelText('Provider for receipt scanning'), 'anthropic');
    await user.type(screen.getByLabelText('Anthropic API key'), 'sk-ant-secret');
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    expect(screen.getByText('Anthropic key saved for this browser session.')).toBeDefined();
    expect(sessionStorage.getItem('meridian.ai.session.v1')).toContain('sk-ant-secret');
    expect(localStorage.getItem('meridian.ai.keys.v1')).toBeNull();
    expect((screen.getByLabelText('Anthropic model') as HTMLSelectElement).value).toBe('claude-opus-5-5');
  });

  it('reports a model list that could not be loaded', async () => {
    const user = userEvent.setup();
    render(<AiProvidersPanel settingsStore={createAiSettingsStore(storage)} loadOpenRouterModels={async () => { throw new Error('Could not reach OpenRouter.'); }} />);
    await user.selectOptions(screen.getByLabelText('Provider for receipt scanning'), 'openrouter');
    await user.click(screen.getByRole('button', { name: 'Choose a model' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not reach OpenRouter.');
  });
});
