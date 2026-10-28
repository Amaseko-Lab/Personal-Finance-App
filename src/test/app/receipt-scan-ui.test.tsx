// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { createAiSettingsStore, type AiSettingsStore, type FetchLike, type StorageAccess } from '../../ai';
import { ReceiptScanPanel, LAST_RECEIPT_ACCOUNT_KEY } from '../../app/transactions/ReceiptScanPanel';
import { createCategory } from '../../domain/categorization/category';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';
import type { ReceiptFile } from '../../receipts';
import { createMemoryStore, type Store } from '../../store';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');
const photo: ReceiptFile = { kind: 'image', mediaType: 'image/jpeg', base64: 'QUJD' };
const pdf: ReceiptFile = { kind: 'pdf', mediaType: 'application/pdf', base64: 'JVBE', fileName: 'r.pdf' };
const visionModel = { id: 'acme/vision', label: 'Acme Vision', readsPdf: false, structuredOutput: true };
const pdfModel = { id: 'acme/docs', label: 'Acme Docs', readsPdf: true, structuredOutput: false };

let store: Store;
let settings: AiSettingsStore;
let reload: ReturnType<typeof vi.fn<() => void>>;

function memoryStorage(): StorageAccess {
  const make = (): Storage => {
    const items = new Map<string, string>();
    return { get length() { return items.size; }, clear: () => items.clear(), getItem: (k) => items.get(k) ?? null, key: (i) => [...items.keys()][i] ?? null, removeItem: (k) => { items.delete(k); }, setItem: (k, v) => { items.set(k, v); } };
  };
  const local = make(); const session = make();
  return { local: () => local, session: () => session };
}

function openRouterReply(content: string): { fetch: FetchLike; bodies: string[] } {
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
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:receipt'), revokeObjectURL: vi.fn() }));
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'card', name: 'Card', type: 'credit' }));
  await store.accounts.create(createAccount({ id: 'euro', name: 'Euro account', type: 'checking', currency: 'EUR' }));
  await store.categories.create(createCategory({ id: 'groceries', name: 'Groceries' }));
  await store.categorizationRules.create(createCategorizationRule({ id: 'rule-grocer', payeePattern: 'grocer', categoryId: 'groceries', order: 1 }));
  settings = createAiSettingsStore(memoryStorage());
  reload = vi.fn<() => void>();
});
afterEach(async () => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); await store.close(); });

async function mount(file: ReceiptFile = photo, fetch?: FetchLike): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<ReceiptScanPanel store={store} accounts={await store.accounts.list()} categories={await store.categories.list()} reload={reload}
    settingsStore={settings} prepareFile={async () => file} {...(fetch !== undefined ? { readerDeps: { fetch } } : {})} />, { wrapper: MemoryRouter });
  await user.click(screen.getByRole('button', { name: 'Scan receipt' }));
  const dialog = screen.getByRole('dialog', { name: 'Scan a receipt' });
  await user.upload(within(dialog).getByLabelText('Or choose a photo or PDF'), new File(['x'], file.kind === 'pdf' ? 'r.pdf' : 'r.jpg', { type: file.kind === 'pdf' ? 'application/pdf' : 'image/jpeg' }));
  return user;
}

function connectOpenRouter(model = visionModel): void {
  settings.setProvider('openrouter');
  settings.setModel('openrouter', model);
  settings.setKey('openrouter', 'sk-or-test', false);
}

describe('scanning a receipt', () => {
  it('resets for a new open request, and disables Type while preparing a file', async () => {
    const user = userEvent.setup();
    let finish!: (file: ReceiptFile) => void;
    const onType = vi.fn();
    const props = { store, accounts: await store.accounts.list(), categories: await store.categories.list(), reload,
      settingsStore: settings, onType, prepareFile: () => new Promise<ReceiptFile>((resolve) => { finish = resolve; }) };
    const view = render(<ReceiptScanPanel {...props} openRequest={1} />, { wrapper: MemoryRouter });
    const dialog = await screen.findByRole('dialog', { name: 'Scan a receipt' });
    await user.upload(within(dialog).getByLabelText('Or choose a photo or PDF'), new File(['x'], 'r.jpg', { type: 'image/jpeg' }));
    const type = within(dialog).getByRole('button', { name: 'Type' }) as HTMLButtonElement;
    expect(type.disabled).toBe(true);
    await user.click(type);
    expect(onType).not.toHaveBeenCalled();
    finish(photo);
    await screen.findByRole('heading', { name: 'Read the receipt' });
    view.rerender(<ReceiptScanPanel {...props} openRequest={2} />);
    expect(await screen.findByRole('heading', { name: 'Choose a receipt' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Type' }));
    expect(onType).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull();
    view.rerender(<ReceiptScanPanel {...props} openRequest={2} />);
    expect(screen.queryByRole('dialog', { name: 'Scan a receipt' })).toBeNull();
  });

  it('says on the first screen that an AI provider is needed, only when none is set up', async () => {
    const props = { store, accounts: await store.accounts.list(), categories: await store.categories.list(), reload, settingsStore: settings };
    const first = render(<ReceiptScanPanel {...props} openRequest={1} />, { wrapper: MemoryRouter });
    const dialog = await screen.findByRole('dialog', { name: 'Scan a receipt' });
    expect(within(dialog).getByText(/An AI provider is needed/)).toBeDefined();
    expect(within(dialog).getByRole('link', { name: /AI providers/ }).getAttribute('href')).toBe('/settings/ai-providers');
    first.unmount();
    connectOpenRouter();
    render(<ReceiptScanPanel {...props} openRequest={1} />, { wrapper: MemoryRouter });
    await screen.findByRole('dialog', { name: 'Scan a receipt' });
    expect(screen.queryByText(/An AI provider is needed/)).toBeNull();
  });

  it('shows the name of the chosen file', async () => {
    await mount();
    expect(screen.getByText('Chosen: r.jpg')).toBeDefined();
  });

  it('draws both pickers as buttons around the real inputs, keeping the camera capture', async () => {
    render(<ReceiptScanPanel store={store} accounts={[]} categories={[]} reload={reload} settingsStore={settings} openRequest={1} />, { wrapper: MemoryRouter });
    const camera = await screen.findByLabelText('Take a photo');
    expect(camera.getAttribute('capture')).toBe('environment');
    expect(camera.closest('label')?.className).toContain('meridian-btn');
    expect(screen.getByLabelText('Or choose a photo or PDF').closest('label')?.className).toContain('meridian-btn');
  });

  it('without a provider, the details are typed in by hand and saved', async () => {
    const user = await mount();
    expect(screen.getByText(/No AI provider is set up/)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Enter details myself' }));
    await user.selectOptions(screen.getByLabelText('Account'), 'card');
    await user.type(screen.getByLabelText('Date'), '2026-05-01');
    await user.type(screen.getByLabelText('Amount'), '12.50');
    await user.type(screen.getByLabelText('Memo'), 'Hardware');
    await user.click(screen.getByRole('button', { name: 'Check and save' }));
    expect(await screen.findByText('Saved 12.50 USD at Hardware on 2026-05-01.')).toBeDefined();
    const [saved] = await store.transactions.list();
    expect(saved).toMatchObject({ accountId: 'card', date: '2026-05-01', kind: 'expense', status: 'cleared', memo: 'Hardware' });
    expect(saved!.amount.minorUnits).toBe(-1250n);
    expect(localStorage.getItem(LAST_RECEIPT_ACCOUNT_KEY)).toBe('card');
    expect(reload).toHaveBeenCalled();
  });

  it('names where the photo goes, waits for consent, then pre-fills the form from the reading', async () => {
    connectOpenRouter();
    const server = openRouterReply('{"merchant":"Corner Grocer","date":"2026-05-01","total":"62.10","currency":"USD"}');
    const user = await mount(photo, server.fetch);
    expect(screen.getByText(/OpenRouter → Acme Vision/)).toBeDefined();
    expect(screen.getByText(/Two companies see it/)).toBeDefined();
    const read = screen.getByRole('button', { name: 'Read receipt' }) as HTMLButtonElement;
    expect(read.disabled).toBe(true);
    await user.click(screen.getByLabelText(/I agree to send receipts to OpenRouter/));
    await user.click(read);
    expect(await screen.findByRole('heading', { name: 'Check the details' })).toBeDefined();
    expect(server.bodies[0]).toContain('data:image/jpeg;base64,QUJD');
    expect(settings.getSnapshot().consents).toEqual(['openrouter:acme/vision']);
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-05-01');
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('62.10');
    expect((screen.getByLabelText('Memo') as HTMLTextAreaElement).value).toBe('Corner Grocer');
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('groceries');
    expect(screen.getByText('Suggested by your rule "grocer".')).toBeDefined();
    // Nothing is saved before the person submits the reviewed form.
    expect(await store.transactions.list()).toHaveLength(0);
    await user.selectOptions(screen.getByLabelText('Account'), 'card');
    await user.click(screen.getByRole('button', { name: 'Check and save' }));
    await screen.findByText(/^Saved 62.10 USD/);
    const [saved] = await store.transactions.list();
    expect(await store.categorizationProvenance.get(saved!.id)).toMatchObject({ origin: 'rule', ruleId: 'rule-grocer' });
  });

  it('does not ask again in the same session', async () => {
    connectOpenRouter();
    settings.grantConsent('openrouter', 'acme/vision');
    await mount(photo, openRouterReply('{}').fetch);
    expect(screen.queryByLabelText(/I agree to send/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Read receipt' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('leaves a foreign-currency amount for the person to enter', async () => {
    connectOpenRouter();
    settings.grantConsent('openrouter', 'acme/vision');
    const user = await mount(photo, openRouterReply('{"merchant":"Bistro","date":"2026-05-01","total":"30.00","currency":"EUR"}').fetch);
    await user.click(screen.getByRole('button', { name: 'Read receipt' }));
    await screen.findByRole('heading', { name: 'Check the details' });
    await user.selectOptions(screen.getByLabelText('Account'), 'card');
    expect(screen.getByText(/This receipt is in EUR, but Card is in USD/)).toBeDefined();
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('');
    await user.selectOptions(screen.getByLabelText('Account'), 'euro');
    expect(screen.queryByText(/This receipt is in EUR/)).toBeNull();
  });

  it('falls back to the empty form when reading fails', async () => {
    connectOpenRouter();
    settings.grantConsent('openrouter', 'acme/vision');
    const failing: FetchLike = async () => new Response('{}', { status: 401 });
    const user = await mount(photo, failing);
    await user.click(screen.getByRole('button', { name: 'Read receipt' }));
    expect(await screen.findByText(/could not be read: OpenRouter rejected the API key/)).toBeDefined();
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('');
  });

  it('tells the person a PDF is sent as chosen, and a photo is cleaned first', async () => {
    connectOpenRouter(pdfModel);
    await mount(pdf, openRouterReply('{}').fetch);
    expect(screen.getByText(/A PDF is sent exactly as you chose it/)).toBeDefined();
    expect(screen.getByText(/author and any embedded images/)).toBeDefined();
    cleanup();
    await mount(photo, openRouterReply('{}').fetch);
    expect(screen.getByText(/re-saved on this device first/)).toBeDefined();
    expect(screen.queryByText(/A PDF is sent exactly/)).toBeNull();
  });

  it('does not send a PDF to a model that cannot read one', async () => {
    connectOpenRouter();
    const server = openRouterReply('{}');
    await mount(pdf, server.fetch);
    expect(screen.getByText(/Acme Vision cannot read PDFs itself/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Read receipt' })).toBeNull();
    expect(server.bodies).toHaveLength(0);
  });
});

describe('a receipt that is already in the ledger', () => {
  async function reachDuplicate(): Promise<ReturnType<typeof userEvent.setup>> {
    await store.transactions.create(createTransaction({ id: 'bank', accountId: 'card', date: '2026-05-03', amount: usd('-62.10'), kind: 'expense', memo: 'CARD 1234' }));
    const user = await mount();
    await user.click(screen.getByRole('button', { name: 'Enter details myself' }));
    await user.selectOptions(screen.getByLabelText('Account'), 'card');
    await user.type(screen.getByLabelText('Date'), '2026-05-01');
    await user.type(screen.getByLabelText('Amount'), '62.10');
    await user.type(screen.getByLabelText('Memo'), 'Corner Grocer');
    await user.selectOptions(screen.getByLabelText('Category'), 'groceries');
    await user.click(screen.getByRole('button', { name: 'Check and save' }));
    expect(await screen.findByRole('heading', { name: 'Possible duplicate' })).toBeDefined();
    expect(within(screen.getByRole('list', { name: 'Possible duplicates' })).getByText('CARD 1234')).toBeDefined();
    return user;
  }

  it('is not added by default', async () => {
    const user = await reachDuplicate();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Not added: this purchase was already recorded.')).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(1);
  });

  it('can fill in only the empty details of the existing transaction', async () => {
    const user = await reachDuplicate();
    await user.click(screen.getByLabelText(/Fill in missing details/));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/Filled in the empty details of the transaction dated 2026-05-03/)).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(1);
    expect(await store.transactions.get('bank')).toMatchObject({ memo: 'CARD 1234', categoryId: 'groceries' });
  });

  it('can be added anyway, and going back keeps what was typed', async () => {
    const user = await reachDuplicate();
    await user.click(screen.getByRole('button', { name: 'Back to details' }));
    expect((screen.getByLabelText('Memo') as HTMLTextAreaElement).value).toBe('Corner Grocer');
    await user.click(screen.getByRole('button', { name: 'Check and save' }));
    await screen.findByRole('heading', { name: 'Possible duplicate' });
    await user.click(screen.getByLabelText(/Add anyway/));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText(/^Saved 62.10 USD at Corner Grocer/);
    await waitFor(async () => expect(await store.transactions.list()).toHaveLength(2));
  });
});
