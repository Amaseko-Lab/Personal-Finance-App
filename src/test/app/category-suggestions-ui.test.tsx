// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { createAiSettingsStore, type AiSettingsStore, type FetchLike, type StorageAccess } from '../../ai';
import { CategorySuggestions } from '../../app/transactions/CategorySuggestions';
import { createCategory } from '../../domain/categorization/category';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';
import { createMemoryStore, type Store } from '../../store';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');
const model = { id: 'acme/text', label: 'Acme Text', readsPdf: false, structuredOutput: true };

let store: Store;
let settings: AiSettingsStore;

function memoryStorage(): StorageAccess {
  const make = (): Storage => {
    const items = new Map<string, string>();
    return { get length() { return items.size; }, clear: () => items.clear(), getItem: (k) => items.get(k) ?? null, key: (i) => [...items.keys()][i] ?? null, removeItem: (k) => { items.delete(k); }, setItem: (k, v) => { items.set(k, v); } };
  };
  const local = make(); const session = make();
  return { local: () => local, session: () => session };
}

function reply(content: string): { fetch: FetchLike; bodies: string[] } {
  const bodies: string[] = [];
  return {
    bodies,
    fetch: async (_url, init) => {
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }), { status: 200 });
    },
  };
}

beforeEach(async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'card', name: 'Card', type: 'credit' }));
  await store.categories.create(createCategory({ id: 'groceries', name: 'Groceries' }));
  await store.categories.create(createCategory({ id: 'transport', name: 'Transport' }));
  await store.transactions.create(createTransaction({ id: 't1', accountId: 'card', date: '2026-11-01', amount: usd('-42.10'), kind: 'expense', memo: 'FAIRPRICE' }));
  await store.transactions.create(createTransaction({ id: 't2', accountId: 'card', date: '2026-11-02', amount: usd('-3.20'), kind: 'expense', memo: 'BUS MRT' }));
  await store.transactions.create(createTransaction({ id: 't3', accountId: 'card', date: '2026-11-03', amount: usd('-9.00'), kind: 'expense', memo: 'MYSTERY' }));
  settings = createAiSettingsStore(memoryStorage());
});
afterEach(async () => { cleanup(); await store.close(); });

function connect(): void {
  settings.setProvider('openrouter');
  settings.setModel('openrouter', model);
  settings.setKey('openrouter', 'sk-or-test', false);
}

async function mount(fetch?: FetchLike, onSaved = vi.fn()): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<CategorySuggestions open rows={await store.transactions.list()} categories={await store.categories.list()} store={store}
    onClose={vi.fn()} onSaved={onSaved} settingsStore={settings} {...(fetch !== undefined ? { chatDeps: { fetch } } : {})} />, { wrapper: MemoryRouter });
  return user;
}

describe('category suggestions', () => {
  it('points to Settings when no provider is set up, and sends nothing', async () => {
    await mount();
    const dialog = screen.getByRole('dialog', { name: 'Suggest categories' });
    expect(within(dialog).getByRole('link', { name: /Set one up in Settings/ }).getAttribute('href')).toBe('/settings/ai-providers');
    expect(within(dialog).queryByRole('button', { name: 'Get suggestions' })).toBeNull();
  });

  it('needs consent, previews what is sent, and saves only the rows the person accepts', async () => {
    connect();
    const { fetch, bodies } = reply('{"suggestions":[{"n":1,"category":"Groceries"},{"n":2,"category":"Transport"},{"n":3,"category":"Made up"}]}');
    const onSaved = vi.fn();
    const user = await mount(fetch, onSaved);
    const dialog = screen.getByRole('dialog', { name: 'Suggest categories' });
    expect(within(dialog).getByText(/OpenRouter → Acme Text/)).toBeTruthy();
    expect(within(dialog).getByTestId('cat-suggest-preview').textContent).toContain('"text": "FAIRPRICE"');
    expect(within(dialog).getByTestId('cat-suggest-preview').textContent).not.toContain('42.10');

    const ask = within(dialog).getByRole('button', { name: 'Get suggestions' }) as HTMLButtonElement;
    expect(ask.disabled).toBe(true);
    await user.click(within(dialog).getByRole('checkbox', { name: /Send these to OpenRouter/ }));
    expect(settings.getSnapshot().consents).toEqual([]);
    await user.click(ask);
    expect(settings.getSnapshot().consents).toEqual(['categories:openrouter:acme/text']);
    expect(bodies).toHaveLength(1);

    await screen.findByText(/2 of 3 got a suggestion/);
    // Suggestions are only proposals: nothing is saved yet.
    expect((await store.transactions.get('t1'))?.categoryId).toBeUndefined();
    expect((screen.getByLabelText('Category for FAIRPRICE, Nov 1, 2026') as HTMLSelectElement).value).toBe('groceries');
    expect((screen.getByLabelText('Category for MYSTERY, Nov 3, 2026') as HTMLSelectElement).value).toBe('');

    await user.click(screen.getByRole('button', { name: 'Accept for FAIRPRICE, Nov 1, 2026' }));
    expect(await screen.findByText('Saved as Groceries.')).toBeTruthy();
    expect((await store.transactions.get('t1'))?.categoryId).toBe('groceries');
    expect(await store.categorizationProvenance.get('t1')).toMatchObject({ categoryId: 'groceries' });
    expect(onSaved).toHaveBeenCalledWith('t1');
    // Focus moves on to the next undecided row, not lost with the removed button.
    expect(document.activeElement).toBe(screen.getByLabelText('Category for BUS MRT, Nov 2, 2026'));

    // Changed before accepting: the person's choice is saved.
    await user.selectOptions(screen.getByLabelText('Category for BUS MRT, Nov 2, 2026'), 'groceries');
    await user.click(screen.getByRole('button', { name: 'Accept for BUS MRT, Nov 2, 2026' }));
    await screen.findAllByText('Saved as Groceries.');
    expect((await store.transactions.get('t2'))?.categoryId).toBe('groceries');
    expect(document.activeElement).toBe(screen.getByLabelText('Category for MYSTERY, Nov 3, 2026'));

    // No suggestion and no choice: Accept does nothing. Skip leaves it as it was.
    await user.click(screen.getByRole('button', { name: 'Accept for MYSTERY, Nov 3, 2026' }));
    await user.click(screen.getByRole('button', { name: 'Skip MYSTERY, Nov 3, 2026' }));
    expect(screen.getByText('Skipped.')).toBeTruthy();
    // Every row decided: focus goes to Done.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Done' }));
    expect((await store.transactions.get('t3'))?.categoryId).toBeUndefined();
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  it('shows an error for an unreadable reply and saves nothing', async () => {
    connect();
    settings.grantConsent('openrouter', model.id, 'categories');
    const user = await mount(reply('I think the first one is groceries.').fetch);
    await user.click(screen.getByRole('button', { name: 'Get suggestions' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be read/);
    expect(screen.getByRole('button', { name: 'Get suggestions' })).toBeTruthy();
    for (const t of await store.transactions.list()) expect(t.categoryId).toBeUndefined();
  });
});
