// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AssistantPage } from '../../app/assistant/AssistantPage';
import { useAssistant } from '../../app/assistant/useAssistant';
import { createAiSettingsStore } from '../../ai';
import { createMemoryStore, type Store } from '../../store';

// jsdom has no pointer capture; vaul calls these on press.
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});

let store: Store;
let settings: ReturnType<typeof createAiSettingsStore>;
beforeEach(async () => {
  sessionStorage.clear(); localStorage.clear();
  store = await createMemoryStore();
  settings = createAiSettingsStore({ local: () => localStorage, session: () => sessionStorage });
});
afterEach(async () => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); await store.close(); });

function mount(phone = true): ReturnType<typeof render> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  function Harness(): React.ReactElement {
    return <AssistantPage data={useAssistant(store, undefined, { aiStore: settings })} />;
  }
  return render(<MemoryRouter><Harness /></MemoryRouter>);
}

it.each([
  ['no-provider', 'No AI provider yet.'],
  ['no-key', 'Add your OpenRouter API key.'],
  ['no-model', 'Choose an OpenRouter model.'],
] as const)('shows phone setup for %s', async (state, step) => {
  if (state !== 'no-provider') settings.setProvider('openrouter');
  if (state === 'no-model') settings.setKey('openrouter', 'test-key', false);
  mount();
  const link = await screen.findByRole('link', { name: 'Set up an AI provider' });
  expect(link.getAttribute('href')).toBe('/settings/ai-providers');
  expect(screen.getByRole('heading', { level: 1, name: 'Ask about your money' })).toBeDefined();
  expect(screen.getByText('Nothing is sent until you set one up.')).toBeDefined();
  expect(screen.queryByText(/Answers can come from an AI provider/)).toBeNull();
  expect(screen.getByText(step)).toBeDefined();
  expect(screen.queryByLabelText('Your question')).toBeNull();
  // Meridian redesign: each way to get answers sits on its own card.
  const provider = screen.getByRole('region', { name: 'Your AI provider' });
  const builtIn = screen.getByRole('region', { name: 'Built-in assistant' });
  expect(provider.classList.contains('m-card')).toBe(true);
  expect(builtIn.classList.contains('m-card')).toBe(true);
  expect(provider.contains(link)).toBe(true);
  expect(builtIn.contains(screen.getByRole('button', { name: 'Use the built-in assistant' }))).toBe(true);
});

it('keeps the normal page on the web', async () => {
  mount(false);
  expect(await screen.findByLabelText('Your question')).toBeDefined();
  expect(screen.queryByRole('link', { name: 'Set up an AI provider' })).toBeNull();
});

it.each([false, true])('keeps chat when a provider is configured (consent %s)', async (consented) => {
  settings.setProvider('anthropic');
  settings.setKey('anthropic', 'test-key', false);
  const ready = settings.getSnapshot();
  if (consented) settings.grantConsent('anthropic', ready.models.anthropic.id, 'assistant');
  mount();
  expect(await screen.findByLabelText('Your question')).toBeDefined();
  expect(screen.queryByRole('link', { name: 'Set up an AI provider' })).toBeNull();
});

it('opens the built-in chat and remembers the choice across mounts for this session', async () => {
  const user = userEvent.setup();
  const view = mount();
  await user.click(await screen.findByRole('button', { name: 'Use the built-in assistant' }));
  expect(await screen.findByLabelText('Your question')).toBeDefined();
  expect(document.activeElement).toBe(screen.getByLabelText('Your question'));
  // "Who answers" is a sheet opened from a header icon; it still says nothing leaves the device.
  expect(screen.queryByRole('radio')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Who answers' }));
  expect((screen.getByRole('radio', { name: /Built-in/ }) as HTMLInputElement).checked).toBe(true);
  expect(screen.getByText('Nothing leaves this device.')).toBeDefined();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('radio')).toBeNull());
  await user.click(screen.getByRole('button', { name: 'How am I doing this month?' }));
  expect(await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' })).toBeDefined();
  view.unmount();
  const revisited = mount();
  expect(await screen.findByLabelText('Your question')).toBeDefined();
  revisited.unmount();
  sessionStorage.clear();
  mount();
  expect(await screen.findByRole('button', { name: 'Use the built-in assistant' })).toBeDefined();
});

it('still reaches chat when session storage is unavailable', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage blocked'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Storage blocked'); });
  mount();
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Use the built-in assistant' }));
  await waitFor(() => expect(screen.getByLabelText('Your question')).toBeDefined());
});
