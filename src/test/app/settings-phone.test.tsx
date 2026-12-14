// @vitest-environment jsdom
// Issue 139: the Settings pages under 768px (fewer words, icon buttons, Info lines, toasts).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { SettingsPage } from '../../app/sections/SettingsPage';
import { DataManagementPanel } from '../../app/settings/DataManagementPanel';
import { AiProvidersPanel } from '../../app/settings/AiProvidersPanel';
import { AppearancePanel } from '../../app/theme/AppearancePanel';
import { ToastProvider } from '../../components/ui';
import { RESTORE_CONFIRMATION_WORD } from '../../app/settings/useDataManagement';
import { createMemoryStore, type Store } from '../../store';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { createAiSettingsStore, type StorageAccess } from '../../ai';
import { Money } from '../../domain/money/money';

let store: Store | undefined;
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear(); sessionStorage.clear();
  if (store !== undefined) { await store.close(); store = undefined; }
});

function mount(path: string): void {
  render(<ToastProvider><StoreProvider boot={() => Promise.resolve(store!)}><MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/settings/:section?" element={<StoreReady loading={<div>loading</div>} failed={(e) => <div>{e.message}</div>}><SettingsPage /></StoreReady>} /></Routes>
  </MemoryRouter></StoreProvider></ToastProvider>);
}
const toastText = (): string => screen.getByTestId('toast-message').textContent ?? '';

describe('Settings on a phone: list and chrome', () => {
  it('cuts the fixed row summaries, keeps live Data status, and backs out with an icon link', async () => {
    store = await createMemoryStore();
    mount('/settings');
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
    expect(within(nav).queryByText('The categories you sort spending into')).toBeNull();
    expect(within(nav).getByRole('link', { name: /^Export or restore data\s*Needs attention:\s*No backup yet/ })).toBeTruthy();
    await userEvent.setup().click(within(nav).getByRole('link', { name: /^Accounts/ }));
    const back = await screen.findByRole('link', { name: 'Back to Settings' });
    expect(back.textContent).toBe('');
  });
});

describe('Settings on a phone: the board layout', () => {
  it('shows the board rows with live summaries, then Sync, Categories and Rules', async () => {
    store = await createMemoryStore();
    mount('/settings');
    expect(await screen.findByRole('region', { name: 'This phone' })).toBeTruthy();
    expect(screen.getByText('Data kept on this phone')).toBeTruthy();
    const main = screen.getByRole('list', { name: 'Main settings' });
    expect(within(main).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/settings/appearance', '/settings/accounts', '/settings/ai-providers', '/settings/security', '/settings/data']);
    expect(within(main).getByRole('link', { name: /^Appearance\s*Accent colour: Indigo/ })).toBeTruthy();
    expect(within(main).getByRole('link', { name: /^AI provider\s*Used by Ask and receipt reading/ })).toBeTruthy();
    const more = screen.getByRole('list', { name: 'More settings' });
    expect(within(more).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/settings/sync', '/settings/categories', '/settings/rules']);
  });

  it('Security hides balances on Home through the same setting as the eye', async () => {
    store = await createMemoryStore();
    mount('/settings/security');
    const toggle = await screen.findByRole('switch', { name: 'Hide balances when opening' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await userEvent.setup().click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(localStorage.getItem('meridian.home.hide-balances.v1')).toBe('1');
    expect(screen.getByTestId('security-preview').textContent).toBe('••••••');
  });
});

describe('Settings on a phone: Accounts', () => {
  it('opens the form from Add account, shows Add/Save and a Cancel icon, and confirms with a toast', async () => {
    store = await createMemoryStore();
    mount('/settings/accounts');
    const user = userEvent.setup();
    expect(screen.queryByLabelText('Account name')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Add account' }));
    const field = screen.getByLabelText('Account name');
    expect(document.activeElement).toBe(field);
    await user.type(field, 'Daily');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(toastText()).toBe('Account created.'));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByLabelText('Account name')).toBeNull();
    expect(await screen.findByText('Daily')).toBeTruthy();
    // Type sits under the name; actions are icon buttons that keep their names.
    expect(screen.queryByRole('columnheader', { name: 'Type' })).toBeNull();
    expect((await screen.findByRole('button', { name: 'Edit Daily' })).textContent).toBe('');
    await user.click(screen.getByRole('button', { name: 'Edit Daily' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Account name')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Archive Daily' }));
    await waitFor(() => expect(toastText()).toBe('Account archived.'));
    expect(screen.getByRole('button', { name: 'Restore Daily' })).toBeTruthy();
  });
});

describe('Settings on a phone: Rules', () => {
  async function seed(): Promise<Store> {
    store = await createMemoryStore();
    await store.accounts.create({ id: 'a', name: 'Checking', type: 'checking', currency: 'USD' });
    await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
    await store.transactions.create(createTransaction({ id: 't', accountId: 'a', date: '2026-01-01', amount: Money.fromDecimalString('-1.00', 'USD'), kind: 'expense', memo: 'Cafe' }));
    await store.categorizationRules.create(createCategorizationRule({ id: 'r1', payeePattern: 'Cafe', categoryId: 'food', enabled: true, order: 0 }));
    await store.categorizationRules.create(createCategorizationRule({ id: 'r2', payeePattern: 'Lunch', categoryId: 'food', enabled: true, order: 1 }));
    return store;
  }

  it('shows one line per rule, a menu for enable and order, and review changes behind a tap', async () => {
    const s = await seed();
    mount('/settings/rules');
    const user = userEvent.setup();
    expect(await screen.findByText('Cafe → Food')).toBeTruthy();
    expect(screen.queryByText(/Priority/)).toBeNull();
    expect(screen.queryByText('Enabled')).toBeNull();
    expect(screen.queryByLabelText('Payee pattern')).toBeNull();
    // The count line is gone; the button carries the count.
    expect(screen.getByRole('button', { name: 'Apply 1 change' })).toBeTruthy();
    await user.click(screen.getByText('Review changes'));
    expect(screen.getByText('Cafe: Uncategorized → Food')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'More for rule Cafe' }));
    expect(screen.queryByRole('menuitem', { name: 'Move up' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(toastText()).toBe('Rule order saved.'));
    expect((await s.categorizationRules.get('r1'))!.order).toBe(1);

    await user.click(screen.getByRole('button', { name: 'More for rule Lunch' }));
    await user.click(screen.getByRole('menuitem', { name: 'Disable' }));
    await waitFor(() => expect(toastText()).toBe('Rule disabled.'));
    expect(await screen.findByText('Disabled')).toBeTruthy();
  });

  it('adds a rule from the Plus button', async () => {
    const s = await seed();
    mount('/settings/rules');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add rule' }));
    await user.type(screen.getByLabelText('Payee pattern'), 'Shop');
    await user.selectOptions(screen.getByLabelText('Category'), 'food');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(async () => expect((await s.categorizationRules.list()).length).toBe(3));
    expect(toastText()).toBe('Rule created.');
  });
});

describe('Settings on a phone: Data', () => {
  function renderPanel(s: Store, download = vi.fn()): void {
    render(<ToastProvider><DataManagementPanel store={s} options={{ download, now: () => new Date() }} /></ToastProvider>);
  }

  it('leads with Backup, keeps the note behind Info, and reports a download as a toast', async () => {
    store = await createMemoryStore();
    const download = vi.fn();
    renderPanel(store, download);
    const user = userEvent.setup();
    expect(screen.getByTestId('backup-status').textContent).toBe('!Needs attention: No backup yet');
    expect(screen.queryByText(/Download a complete copy/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'About backup status' }));
    expect(screen.getByRole('note').textContent).toMatch(/cannot tell whether the file was kept/);
    await user.click(screen.getByRole('button', { name: 'Download backup' }));
    await waitFor(() => expect(toastText()).toBe('Backup downloaded.'));
    expect(screen.getByTestId('backup-status').textContent).toMatch(/^Last backup: /);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('keeps the typed REPLACE gate, with a short warning and the rest of the counts behind Details', async () => {
    store = await createMemoryStore();
    const origin = await createMemoryStore();
    await origin.accounts.create({ id: 'new', name: 'Fresh', type: 'checking', currency: 'USD' });
    const json = await origin.backup.exportJSON({ created: '2026-09-20T05:34:03Z' });
    await origin.close();
    renderPanel(store);
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('Choose a backup file'), new File([json], 'b.json', { type: 'application/json' }));
    await screen.findByText('Replaces everything you have now with this backup.');
    expect(screen.queryByText(/Before you continue/)).toBeNull();
    expect(screen.queryByText(/exactly, then choose/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Export current data first' })).toBeTruthy();
    const summary = screen.getByText('Accounts').closest('dl')!;
    expect(within(summary).getByText('Created')).toBeTruthy();
    expect(within(summary).queryByText('Categories')).toBeNull();
    expect(within(summary.parentElement!).getByText('Details')).toBeTruthy();
    const replace = screen.getByRole('button', { name: 'Replace my data' }) as HTMLButtonElement;
    expect(replace.disabled).toBe(true);
    await user.type(screen.getByLabelText('Type REPLACE to confirm'), RESTORE_CONFIRMATION_WORD);
    await user.click(replace);
    await waitFor(() => expect(toastText()).toBe('Backup restored.'));
    expect((await store.accounts.list()).map((a) => a.id)).toEqual(['new']);
  });

  it('folds Storage and Integrity into one collapsed group', async () => {
    store = await createMemoryStore();
    renderPanel(store);
    const group = screen.getByText('Storage and checks').closest('details')!;
    expect(group.open).toBe(false);
    expect(group.querySelector('h3')).not.toBeNull();
    expect(screen.queryByText(/Check your stored data for problems/)).toBeNull();
  });
});

describe('Settings on a phone: AI providers and Appearance', () => {
  const storage: StorageAccess = { local: () => localStorage, session: () => sessionStorage };

  it('keeps the privacy text behind Info buttons and shortens the key entry', async () => {
    const user = userEvent.setup();
    render(<AiProvidersPanel settingsStore={createAiSettingsStore(storage)} />);
    expect(screen.getByText('Optional. Reads receipts and powers the Assistant if you choose it.')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('AI provider'), 'openrouter');
    expect(screen.getByText('Receipts and Assistant summaries go to OpenRouter only after you agree.')).toBeTruthy();
    expect(screen.getByText('Remembered keys are stored unencrypted on this device.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Get a key' }).getAttribute('href')).toBe('https://openrouter.ai/settings/keys');
    await user.click(screen.getByRole('button', { name: 'About what gets sent' }));
    expect(screen.getByRole('note').textContent).toMatch(/OpenRouter, which passes it on/);
    expect(screen.queryByText('No model chosen yet.')).toBeNull();
    await user.type(screen.getByLabelText('OpenRouter API key'), 'sk-or-x');
    await user.click(screen.getByRole('button', { name: 'Save key' }));
    expect(screen.getByText('Key saved for this session')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Forget key' })).toBeTruthy();
  });

  it('drops the accent explanation, the sample row and the saved note, but keeps the text-size preview', () => {
    render(<AppearancePanel />);
    expect(screen.queryByText(/Money colours stay the same/)).toBeNull();
    expect(screen.queryByTestId('accent-preview')).toBeNull();
    expect(screen.queryByText('Saved on this device.')).toBeNull();
    expect(screen.getByTestId('text-size-preview')).toBeTruthy();
  });
});

describe('Settings child header grid on a phone', () => {
  it('uses one Back, title, action-slot structure on every child page; Add fills the slot and hides while a form is open', async () => {
    store = await createMemoryStore();
    for (const section of ['accounts', 'categories', 'rules', 'data', 'appearance']) {
      mount(`/settings/${section}`);
      const head = await screen.findByTestId('settings-head');
      expect(head.children).toHaveLength(3);
      const [back, title, action] = Array.from(head.children) as [HTMLElement, HTMLElement, HTMLElement];
      expect(back.getAttribute('aria-label')).toBe('Back to Settings');
      expect(title.querySelector('h1')).not.toBeNull();
      expect(action.className).toContain('settings-head__action');
      const hasAdd = ['accounts', 'categories', 'rules'].includes(section);
      const add = within(action).queryByRole('button', { name: /^Add (account|category|rule)$/ });
      expect(add !== null).toBe(hasAdd);
      if (add !== null) {
        await userEvent.setup().click(add);
        // The slot stays; only the button goes while the form is open.
        expect(screen.getByTestId('settings-head').children).toHaveLength(3);
        expect(within(screen.getByTestId('settings-head')).queryByRole('button', { name: /^Add / })).toBeNull();
      }
      cleanup();
    }
  });
});
