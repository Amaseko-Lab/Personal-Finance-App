// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CapturedSpendingPanel, CARD_ACCOUNTS_KEY } from '../../app/transactions/CapturedSpendingPanel';
import type { CapturedAlert } from '../../capture/alerts';
import type { CaptureQueue, CaptureStatus } from '../../capture/native';
import { toCapturedAlerts } from '../../capture/native';
import { createCategory } from '../../domain/categorization/category';
import { createCategorizationRule } from '../../domain/categorization/rule';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';
import { createMemoryStore, type Store } from '../../store';

const DBS_TEXT = 'A card txn of SGD9.57 from DBS/POSB card ending 1702 to NTUC FAIRPRICE on 11 Oct 18:24 (SGT). If unauthorised, call 1800 339 6963.';
const at = (hh: number, mm: number): number => new Date(2026, 9, 11, hh, mm).getTime();

function fakeQueue(initial: CapturedAlert[], status: Partial<CaptureStatus> = {}): CaptureQueue & { alerts: CapturedAlert[]; remindersEnabled: boolean; openAccessSettings: ReturnType<typeof vi.fn>; requestNotifications: ReturnType<typeof vi.fn>; setRemindersEnabled: ReturnType<typeof vi.fn> } {
  const q = {
    alerts: [...initial],
    remindersEnabled: status.remindersEnabled ?? true,
    status: async (): Promise<CaptureStatus> => ({ accessGranted: true, notificationsGranted: true, queued: q.alerts.length, ...status, remindersEnabled: q.remindersEnabled }),
    list: async () => [...q.alerts],
    remove: async (ids: readonly string[]) => { q.alerts = q.alerts.filter((a) => !ids.includes(a.id)); },
    openAccessSettings: vi.fn(async () => {}),
    requestNotifications: vi.fn(async () => {}),
    setRemindersEnabled: vi.fn(async (enabled: boolean) => { q.remindersEnabled = enabled; }),
  };
  return q;
}

const dbsAlert: CapturedAlert = { id: 'd1', source: 'dbs', packageName: 'com.dbs.sg.dbsmbanking', title: 'DBS digibank', text: DBS_TEXT, postedAt: at(18, 25) };
const walletAlert: CapturedAlert = { id: 'w1', source: 'wallet', packageName: 'com.google.android.apps.walletnfcrel', title: 'NTUC FairPrice App Payment', text: 'SGD9.57 with DBS Visa Plat', postedAt: at(18, 24) };

let store: Store;
let reload: ReturnType<typeof vi.fn<() => void>>;

beforeEach(async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'visa', name: 'DBS Visa', type: 'credit', currency: 'SGD' }));
  await store.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'checking', currency: 'SGD' }));
  await store.categories.create(createCategory({ id: 'groceries', name: 'Groceries' }));
  await store.categorizationRules.create(createCategorizationRule({ id: 'rule-ntuc', payeePattern: 'ntuc', categoryId: 'groceries', order: 1 }));
  reload = vi.fn<() => void>();
});
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); await store.close(); });

async function mount(queue: CaptureQueue): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<CapturedSpendingPanel store={store} accounts={await store.accounts.list()} categories={await store.categories.list()} reload={reload} queue={queue} />);
  await user.click(await screen.findByRole('button', { name: /^Captured spending(?: \(\d+\))?$/ }));
  return user;
}

describe('captured spending', () => {
  async function startBatch() {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const older = { ...walletAlert, id: 'older', title: 'Coffee shop', postedAt: at(10, 15), text: 'SGD4.20 with DBS Visa Plat' };
    const queue = fakeQueue([dbsAlert, walletAlert, older]);
    const user = await mount(queue);
    await user.click(await screen.findByRole('button', { name: 'Review 2 in order' }));
    await screen.findByText('Purchase 1 of 2');
    return { queue, user };
  }

  it('checks one purchase at a time, starts a fresh form and leaves deferred and incoming alerts queued', async () => {
    const { queue, user } = await startBatch();
    queue.alerts.push({ ...walletAlert, id: 'new', postedAt: at(20, 5) });
    expect(await store.transactions.list()).toHaveLength(0);
    await user.selectOptions(screen.getByLabelText('Account'), 'visa');
    await user.click(screen.getByRole('button', { name: 'Save & next' }));
    await screen.findByText('Purchase 2 of 2');
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('4.20');
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('');
    await user.click(screen.getByText('Expense · Cleared · Edit details'));
    expect((screen.getByLabelText('Memo') as HTMLTextAreaElement).value).toBe('Coffee shop');
    await user.click(screen.getByRole('button', { name: 'Later' }));
    await screen.findByRole('list', { name: 'Captured purchases' });
    expect(queue.alerts.map((a) => a.id)).toEqual(['older', 'new']);
    expect((await store.transactions.list()).map((t) => t.amount.minorUnits)).toEqual([-957n]);
  });

  it('pauses on duplicates and keeps the next alert queued when the batch closes', async () => {
    const { queue, user } = await startBatch();
    await store.transactions.create(createTransaction({
      id: 'existing', accountId: 'visa', date: '2026-10-11', amount: Money.fromDecimalString('-9.57', 'SGD'), kind: 'expense',
    }));
    await user.selectOptions(screen.getByLabelText('Account'), 'visa');
    await user.click(screen.getByRole('button', { name: 'Save & next' }));
    await screen.findByRole('list', { name: 'Possible duplicates' });
    expect(queue.alerts).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText('Purchase 2 of 2');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(queue.alerts.map((a) => a.id)).toEqual(['older']);
    expect(await store.transactions.list()).toHaveLength(1);
  });

  it('offers a keyboard-accessible notification permission action alongside access setup', async () => {
    const queue = fakeQueue([dbsAlert], { accessGranted: false, notificationsGranted: false });
    const user = await mount(queue);
    expect(screen.getByRole('button', { name: 'Turn on notification access' })).toBeDefined();
    const button = screen.getByRole('button', { name: 'Turn on notifications' });
    button.focus();
    await user.keyboard('{Enter}');
    expect(queue.requestNotifications).toHaveBeenCalledOnce();
    expect(await screen.findByText('Notifications are off')).toBeDefined();
    expect(queue.alerts).toHaveLength(1);
  });

  it('refreshes permission after a grant and leaves capture available after denial', async () => {
    const status = { notificationsGranted: false };
    const queue = fakeQueue([dbsAlert], status);
    queue.requestNotifications.mockImplementation(async () => { status.notificationsGranted = true; });
    const user = await mount(queue);
    await user.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on notifications' })).toBeNull());
    expect(screen.getByRole('button', { name: /^Review/ })).toBeDefined();
  });

  it('has a labelled purchase reminder switch that is on by default and explains Android permission', async () => {
    const queue = fakeQueue([dbsAlert]);
    await mount(queue);
    const dialog = screen.getByRole('dialog', { name: 'Captured spending' });
    const toggle = within(dialog).getByRole('checkbox', { name: 'Remind me about purchases to confirm' }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(false);
    const hint = document.getElementById(toggle.getAttribute('aria-describedby')!)!;
    expect(hint.textContent).toMatch(/Android's own notification permission for Meridian still applies/);
    expect(hint.textContent).toMatch(/does not stop capture/);
    expect(queue.setRemindersEnabled).not.toHaveBeenCalled();
  });

  it('turns reminders off and on from the keyboard without touching the queue', async () => {
    const queue = fakeQueue([dbsAlert]);
    const user = await mount(queue);
    const toggle = screen.getByRole('checkbox', { name: 'Remind me about purchases to confirm' }) as HTMLInputElement;
    toggle.focus();
    await user.keyboard(' ');
    await waitFor(() => expect(queue.setRemindersEnabled).toHaveBeenLastCalledWith(false));
    await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Remind me about purchases to confirm' }) as HTMLInputElement).checked).toBe(false));
    expect(queue.remindersEnabled).toBe(false);
    // Capture is unchanged: the purchase is still listed and still queued.
    expect(screen.getByRole('button', { name: /^Review/ })).toBeDefined();
    expect(queue.alerts).toHaveLength(1);

    screen.getByRole('checkbox', { name: 'Remind me about purchases to confirm' }).focus();
    await user.keyboard(' ');
    await waitFor(() => expect(queue.setRemindersEnabled).toHaveBeenLastCalledWith(true));
    await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Remind me about purchases to confirm' }) as HTMLInputElement).checked).toBe(true));
    expect(queue.setRemindersEnabled).toHaveBeenCalledTimes(2);
  });

  it('shows the switch off when the device has reminders off, and stops asking for notification permission', async () => {
    const queue = fakeQueue([dbsAlert], { remindersEnabled: false, notificationsGranted: false });
    await mount(queue);
    expect((screen.getByRole('checkbox', { name: 'Remind me about purchases to confirm' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText('Notifications are off')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Review/ })).toBeDefined();
  });

  it('asks for notification permission again once reminders are turned back on', async () => {
    const queue = fakeQueue([dbsAlert], { remindersEnabled: false, notificationsGranted: false });
    const user = await mount(queue);
    await user.click(screen.getByRole('checkbox', { name: 'Remind me about purchases to confirm' }));
    expect(await screen.findByRole('button', { name: 'Turn on notifications' })).toBeDefined();
  });

  it('reports a failed reminder change and keeps the previous state', async () => {
    const queue = fakeQueue([dbsAlert]);
    queue.setRemindersEnabled.mockRejectedValueOnce(new Error('bridge down'));
    const user = await mount(queue);
    await user.click(screen.getByRole('checkbox', { name: 'Remind me about purchases to confirm' }));
    expect(await screen.findByText('Reminders could not be turned off: bridge down')).toBeDefined();
    expect((screen.getByRole('checkbox', { name: 'Remind me about purchases to confirm' }) as HTMLInputElement).checked).toBe(true);
    expect(queue.alerts).toHaveLength(1);
  });

  it('opens and reopens the panel on notification launch requests', async () => {
    const queue = fakeQueue([dbsAlert]);
    const props = { store, accounts: await store.accounts.list(), categories: await store.categories.list(), reload, queue };
    const view = render(<CapturedSpendingPanel {...props} openRequest="cold" />);
    expect(await screen.findByRole('dialog', { name: 'Captured spending' })).toBeDefined();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Captured spending' })).toBeNull();
    view.rerender(<CapturedSpendingPanel {...props} openRequest="warm" />);
    expect(await screen.findByRole('dialog', { name: 'Captured spending' })).toBeDefined();
  });

  it('shows the DBS and Wallet alerts as one purchase and saves it after review', async () => {
    const queue = fakeQueue([walletAlert, dbsAlert]);
    const user = await mount(queue);
    const dialog = screen.getByRole('dialog', { name: 'Captured spending' });
    const list = within(dialog).getByRole('list', { name: 'Captured purchases' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByText('SGD 9.57 at NTUC FAIRPRICE')).toBeDefined();
    expect(within(list).getByText(/card ending 1702 · Google Wallet \+ DBS app/)).toBeDefined();

    await user.click(within(dialog).getByRole('button', { name: 'Review SGD 9.57 at NTUC FAIRPRICE' }));
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('9.57');
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-10-11');
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('groceries');
    await user.selectOptions(screen.getByLabelText('Account'), 'visa');
    await user.click(screen.getByRole('button', { name: 'Check and save' }));

    expect(await screen.findByText('Saved 9.57 SGD at NTUC FAIRPRICE on 2026-10-11.')).toBeDefined();
    const [saved] = await store.transactions.list();
    expect(saved).toMatchObject({ accountId: 'visa', date: '2026-10-11', kind: 'expense', categoryId: 'groceries' });
    expect(saved!.amount.minorUnits).toBe(-957n);
    expect(queue.alerts).toEqual([]);
    expect(JSON.parse(localStorage.getItem(CARD_ACCOUNTS_KEY)!)).toEqual({ '1702': 'visa' });
    expect(reload).toHaveBeenCalled();
  });

  it('pre-selects the account last used for that card', async () => {
    localStorage.setItem(CARD_ACCOUNTS_KEY, JSON.stringify({ '1702': 'visa' }));
    const user = await mount(fakeQueue([dbsAlert]));
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    expect((screen.getByLabelText('Account') as HTMLSelectElement).value).toBe('visa');
  });

  it('dismissing removes the alert without touching the ledger', async () => {
    const queue = fakeQueue([dbsAlert]);
    const user = await mount(queue);
    await user.click(screen.getByRole('button', { name: /^Dismiss/ }));
    expect(await screen.findByText('Dismissed. Nothing was added.')).toBeDefined();
    expect(queue.alerts).toEqual([]);
    expect(await store.transactions.list()).toEqual([]);
  });

  it('a purchase already in the ledger is left out by default and the alert cleared', async () => {
    await store.transactions.create(createTransaction({ id: 'existing', accountId: 'visa', date: '2026-10-11', amount: Money.fromDecimalString('-9.57', 'SGD'), kind: 'expense' }));
    const queue = fakeQueue([dbsAlert]);
    const user = await mount(queue);
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    await user.selectOptions(screen.getByLabelText('Account'), 'visa');
    await user.click(screen.getByRole('button', { name: 'Check and save' }));
    expect(await screen.findByText(/looks like a transaction already in DBS Visa/)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Not added: this purchase was already recorded.')).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(1);
    expect(queue.alerts).toEqual([]);
  });

  it('removes the DBS wealth marketing alert instead of showing it for review', async () => {
    const queue = fakeQueue([{ ...dbsAlert, text: 'Ready to grow your wealth? Hear from CIO ... on 12 Oct, 7pm, as he unveils our Barbell Strategy arriving 14 Oct. Get the insights you need to invest confidently.' }]);
    await mount(queue);
    expect(await screen.findByRole('button', { name: 'Captured spending' })).toBeDefined();
    expect(queue.alerts).toEqual([]);
  });

  it('shows an amount-bearing alert unknown to the parsers as-is', async () => {
    await mount(fakeQueue([{ ...dbsAlert, text: 'A new purchase of USD 31.25 was made at a merchant we do not recognise.' }]));
    expect(screen.getByText('Alert not recognised')).toBeDefined();
    expect(screen.getByText('DBS digibank: A new purchase of USD 31.25 was made at a merchant we do not recognise.')).toBeDefined();
  });

  it('explains how to turn on notification access when it is off', async () => {
    const queue = fakeQueue([dbsAlert], { accessGranted: false });
    const user = await mount(queue);
    expect(screen.getByText('Notification access is off')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Turn on notification access' }));
    expect(queue.openAccessSettings).toHaveBeenCalled();
  });

  it('says which apps it listens to, with a space before the last-alert note', async () => {
    await mount(fakeQueue([], { lastCaptureAt: at(18, 25) }));
    expect(screen.getByText(/^Listening for DBS, MariBank and Google Wallet alerts\. Last alert kept /)).toBeDefined();
  });
});

describe('alerts from the native queue', () => {
  it('drops malformed entries and apps outside the allowlist', () => {
    const alerts = toCapturedAlerts([
      { id: 'ok', packageName: 'com.dbs.sg.dbsmbanking', title: 'DBS', text: 'x', postedAt: 1 },
      { id: 'other', packageName: 'org.telegram.messenger', title: 'Chat', text: 'secret', postedAt: 1 },
      { id: 3, packageName: 'com.dbs.sg.dbsmbanking', postedAt: 1 },
      { id: 'no-time', packageName: 'com.google.android.apps.walletnfcrel' },
    ]);
    expect(alerts.map((a) => a.id)).toEqual(['ok']);
    expect(alerts[0]!.source).toBe('dbs');
  });
});
