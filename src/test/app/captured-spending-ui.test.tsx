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

/** A row of chips on the review (Category, Paid from, Type, Status), as on the board. */
const chips = (label: string): HTMLElement => screen.getByRole('radiogroup', { name: label });
/** The chip picked in a row, or null. */
const picked = (label: string): string | null => within(chips(label)).queryByRole('radio', { checked: true })?.textContent ?? null;
/** Where Meridian's pick in a row came from, shown beside its heading. */
const source = (label: string): string => screen.getByRole('heading', { name: label }).nextElementSibling!.textContent!;
const field = (label: string): HTMLInputElement => screen.getByLabelText(label) as HTMLInputElement;
async function pick(user: ReturnType<typeof userEvent.setup>, row: string, name: string): Promise<void> {
  await user.click(within(chips(row)).getByRole('radio', { name: new RegExp(`^${name}`) }));
}
async function pickAccount(user: ReturnType<typeof userEvent.setup>, name: string): Promise<void> {
  await pick(user, screen.queryByRole('radiogroup', { name: 'Paid into' }) !== null ? 'Paid into' : 'Paid from', name);
}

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
    await screen.findByRole('heading', { name: /^To confirm\s*1 of 2$/ });
    return { queue, user };
  }

  it('checks one purchase at a time, starts fresh for the next and leaves the rest and incoming alerts queued', async () => {
    const { queue, user } = await startBatch();
    queue.alerts.push({ ...walletAlert, id: 'new', postedAt: at(20, 5) });
    expect(await store.transactions.list()).toHaveLength(0);
    expect(screen.getByText('Check 1 thing below')).toBeDefined();
    await pickAccount(user, 'DBS Visa');
    expect(screen.getByText('All filled in')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByRole('heading', { name: /^To confirm\s*2 of 2$/ });
    expect(field('Amount in SGD').value).toBe('4.20');
    expect(picked('Category')).toBeNull();
    expect(source('Category')).toBe('Pick one');
    expect(field('Merchant').value).toBe('Coffee shop');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(queue.alerts.map((a) => a.id)).toEqual(['older', 'new']);
    expect((await store.transactions.list()).map((t) => t.amount.minorUnits)).toEqual([-957n]);
  });

  it('flags a possible duplicate in place and keeps the next alert queued when the run closes', async () => {
    const { queue, user } = await startBatch();
    await store.transactions.create(createTransaction({
      id: 'existing', accountId: 'visa', date: '2026-10-11', amount: Money.fromDecimalString('-9.57', 'SGD'), kind: 'expense',
    }));
    await pickAccount(user, 'DBS Visa');
    expect(await screen.findByText('Already recorded?')).toBeDefined();
    expect(screen.getByText(/DBS Visa already has SGD 9.57 on Sun, 11 Oct 2026/)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Add as new' })).toBeDefined();
    expect(queue.alerts).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Skip it, it is already recorded' }));
    await screen.findByRole('heading', { name: /^To confirm\s*2 of 2$/ });
    expect(screen.getByText('Not added: this purchase was already recorded.')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(queue.alerts.map((a) => a.id)).toEqual(['older']);
    expect(await store.transactions.list()).toHaveLength(1);
  });

  it('shows what was done after the last purchase of a run', async () => {
    const { user } = await startBatch();
    await pickAccount(user, 'DBS Visa');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByRole('heading', { name: /^To confirm\s*2 of 2$/ });
    await user.click(screen.getByRole('button', { name: 'Not a purchase, dismiss' }));
    expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
    const done = screen.getByRole('list', { name: 'What happened' });
    expect(within(done).getByText('Saved 9.57 SGD at NTUC FAIRPRICE on 2026-10-11.')).toBeDefined();
    expect(within(done).getByText('Dismissed. Nothing was added.')).toBeDefined();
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
    expect(field('Amount in SGD').value).toBe('9.57');
    expect(field('Date, Sun, 11 Oct 2026').value).toBe('2026-10-11');
    expect(picked('Category')).toBe('Groceries');
    expect(source('Category')).toBe('Your rule: payee contains "ntuc"');
    expect(picked('Paid from')).toBeNull();
    expect(source('Paid from')).toBe('Not in the alert, pick one');
    expect(screen.getByRole('button', { name: 'Add the account to confirm' })).toHaveProperty('disabled', true);
    await pickAccount(user, 'DBS Visa');
    expect((screen.getByRole('checkbox', { name: 'Use DBS Visa for card ending 1702 from now on' }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('Saved 9.57 SGD at NTUC FAIRPRICE on 2026-10-11.')).toBeDefined();
    const [saved] = await store.transactions.list();
    expect(saved).toMatchObject({ accountId: 'visa', date: '2026-10-11', kind: 'expense', categoryId: 'groceries', status: 'cleared' });
    expect(saved!.amount.minorUnits).toBe(-957n);
    expect(JSON.parse(localStorage.getItem(CARD_ACCOUNTS_KEY)!)).toEqual({ '1702': 'visa' });
    expect(reload).toHaveBeenCalled();
    // The alerts leave the queue once the next step starts, so the save can still be undone until then.
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(queue.alerts).toEqual([]);
  });

  it('undo takes the saved purchase back out and opens it again', async () => {
    const queue = fakeQueue([dbsAlert]);
    const user = await mount(queue);
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    await pickAccount(user, 'DBS Visa');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText('Saved 9.57 SGD at NTUC FAIRPRICE on 2026-10-11.');
    expect(screen.queryByRole('list', { name: 'Captured purchases' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Undone. Nothing was changed.')).toBeDefined();
    expect(field('Merchant').value).toBe('NTUC FAIRPRICE');
    expect(await store.transactions.list()).toEqual([]);
    expect(queue.alerts).toHaveLength(1);
  });

  it('pre-selects the account last used for that card', async () => {
    localStorage.setItem(CARD_ACCOUNTS_KEY, JSON.stringify({ '1702': 'visa' }));
    const user = await mount(fakeQueue([dbsAlert]));
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    expect(picked('Paid from')).toBe('DBS Visa');
    expect(source('Paid from')).toBe('Usual for card ending 1702');
    expect(screen.getByText('All filled in')).toBeDefined();
    expect(screen.queryByRole('checkbox', { name: /for card ending 1702/ })).toBeNull();
  });

  it('can learn a category rule for the merchant', async () => {
    await store.categories.create(createCategory({ id: 'dining', name: 'Dining' }));
    const user = userEvent.setup();
    render(<CapturedSpendingPanel store={store} accounts={await store.accounts.list()} categories={await store.categories.list()} reload={reload} queue={fakeQueue([dbsAlert])} />);
    await user.click(await screen.findByRole('button', { name: /^Captured spending/ }));
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    await pickAccount(user, 'DBS Visa');
    await pick(user, 'Category', 'Dining');
    expect(picked('Category')).toBe('Dining');
    expect(source('Category')).toBe('Changed by you');
    const learn = screen.getByRole('checkbox', { name: 'Always use Dining for NTUC FAIRPRICE' }) as HTMLInputElement;
    expect(learn.checked).toBe(false);
    await user.click(learn);
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText(/^Saved 9.57 SGD/);
    const rules = await store.categorizationRules.list();
    const added = rules.find((r) => r.id !== 'rule-ntuc')!;
    expect(added).toMatchObject({ payeePattern: 'ntuc fairprice', categoryId: 'dining', enabled: true });
    expect(added.order).toBeLessThan(1);
    expect((await store.transactions.list())[0]!.categoryId).toBe('dining');
  });

  it('fills in a DBS PayNow alert and remembers its bank account', async () => {
    const text = 'Fr DBS: Successful PayNow: S$12.30 from A/C ending 0001 to TEST PAYEE (MOBILE ending 0002), 11 Oct 17:24 SGT. If unauthorised, call DBS hotline.';
    const paynow: CapturedAlert = { ...dbsAlert, id: 'p1', title: '', text, postedAt: at(17, 24) };
    const user = await mount(fakeQueue([paynow, { ...paynow, id: 'p2', postedAt: at(18, 30) }]));
    await user.click((await screen.findAllByRole('button', { name: 'Review SGD 12.30 to TEST PAYEE' }))[0]!);
    expect(screen.queryByText('Couldn’t read this alert')).toBeNull();
    expect(field('Merchant').value).toBe('TEST PAYEE');
    expect(field('Amount in SGD').value).toBe('12.30');
    expect(picked('Type')).toBe('Money out');
    await pickAccount(user, 'Savings');
    await pick(user, 'Category', 'Groceries');
    expect((screen.getByRole('checkbox', { name: 'Use Savings for A/C ending 0001 from now on' }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await user.click(await screen.findByRole('button', { name: 'Review SGD 12.30 to TEST PAYEE' }));
    expect(picked('Paid from')).toBe('Savings');
    expect(source('Paid from')).toBe('Usual for A/C ending 0001');
    expect((await store.transactions.list())[0]).toMatchObject({ accountId: 'savings', kind: 'expense', memo: 'TEST PAYEE' });
  });

  it('opens a DBS money received alert as money in', async () => {
    const text = "You received SGD 12.30 from TEST SENDER to your A/C ending 0001 on 11 Oct 16:57 SGT. Didn't expect this?";
    const user = await mount(fakeQueue([{ ...dbsAlert, id: 'r1', title: '', text, postedAt: at(16, 57) }]));
    await user.click(await screen.findByRole('button', { name: 'Review SGD 12.30 from TEST SENDER' }));
    expect(picked('Type')).toBe('Money in');
    expect(source('Type')).toBe('The DBS alert is money in');
    expect(field('From').value).toBe('TEST SENDER');
    await pickAccount(user, 'Savings');
    await pick(user, 'Category', 'Groceries');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(async () => expect((await store.transactions.list())[0]).toMatchObject({ kind: 'income', accountId: 'savings' }));
    expect((await store.transactions.list())[0]!.amount.minorUnits).toBe(1230n);
  });

  it('fills in a MariBank card authorisation as pending, from the only MariBank account', async () => {
    await store.accounts.create(createAccount({ id: 'mari', name: 'MariBank Savings', type: 'checking', currency: 'SGD' }));
    const mari: CapturedAlert = { id: 'm1', source: 'mari', packageName: 'sg.com.maribankmobile.digitalbank', title: 'Authorise Your Transaction',
      text: "You're making a transaction of SGD 81.00 on your card ending 7079. Tap to authorise your transaction.", postedAt: at(9, 17) };
    const user = await mount(fakeQueue([mari]));
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    expect(field('Amount in SGD').value).toBe('81.00');
    expect(picked('Paid from')).toBe('MariBank Savings');
    expect(source('Paid from')).toBe('Best guess: your only MariBank account. Check it.');
    expect(picked('Status')).toBe('Pending');
    expect(source('Status')).toMatch(/^MariBank asked you to approve this/);
    expect(field('Merchant').value).toBe('');
    expect(screen.getByText('Fill in 2 things')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Fill in 2 things to confirm' })).toHaveProperty('disabled', true);
    await user.type(field('Merchant'), 'Cold Storage');
    await pick(user, 'Category', 'Groceries');
    expect(screen.getByText('Check 1 thing below')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Saved 81.00 SGD at Cold Storage on 2026-10-11 as pending.')).toBeDefined();
    const [saved] = await store.transactions.list();
    expect(saved).toMatchObject({ accountId: 'mari', status: 'pending', memo: 'Cold Storage', categoryId: 'groceries' });
    expect(JSON.parse(localStorage.getItem(CARD_ACCOUNTS_KEY)!)).toEqual({ '7079': 'mari' });
  });

  it('saves an alert for money someone sent as money in, with a note', async () => {
    const received: CapturedAlert = { id: 'r1', source: 'mari', packageName: 'sg.com.maribankmobile.digitalbank', title: 'Incoming transfer',
      text: 'S$45.00 is now in your account.', postedAt: at(12, 5) };
    const user = await mount(fakeQueue([received]));
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    // Board 3b: nothing could be read, so the alert's own words show above the purchase.
    const unread = screen.getByRole('alert');
    expect(within(unread).getByText('Couldn’t read this alert')).toBeDefined();
    expect(within(unread).getByText(/S\$45\.00 is now in your account\./)).toBeDefined();
    expect(picked('Type')).toBe('Money out');
    expect(source('Type')).toBe('Not in the alert. Pick Money in for money someone sent you.');
    await pick(user, 'Type', 'Money in');
    expect(source('Type')).toBe('Changed by you');
    await user.type(field('From'), 'Sam');
    await user.type(field('Amount in SGD'), '45');
    expect(screen.queryByRole('alert')).toBeNull();
    await pickAccount(user, 'Savings');
    await pick(user, 'Category', 'Groceries');
    await user.type(field('Note'), 'Dinner split');
    expect(screen.getByRole('button', { name: 'Not money in, dismiss' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Saved 45.00 SGD from Sam on 2026-10-11.')).toBeDefined();
    const [saved] = await store.transactions.list();
    expect(saved).toMatchObject({ accountId: 'savings', kind: 'income', memo: 'Sam', status: 'cleared', categoryId: 'groceries' });
    expect(saved!.amount.minorUnits).toBe(4500n);
    expect(await store.transactionAttachments.get(saved!.id)).toMatchObject({ note: 'Dinner split' });
  });

  it('a payment alert is money out, and a note is optional', async () => {
    const user = await mount(fakeQueue([dbsAlert]));
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    expect(picked('Type')).toBe('Money out');
    expect(source('Type')).toBe('The DBS alert is a payment');
    expect(screen.queryByRole('alert')).toBeNull();
    await pickAccount(user, 'DBS Visa');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText('Saved 9.57 SGD at NTUC FAIRPRICE on 2026-10-11.');
    const [saved] = await store.transactions.list();
    expect(await store.transactionAttachments.get(saved!.id)).toBeUndefined();
  });

  it('an alert that could not be read asks for everything, shows what it said, and can go in the bin', async () => {
    const queue = fakeQueue([{ ...dbsAlert, id: 'u1', text: 'A new purchase of USD 31.25 was made at a merchant we do not recognise.' }]);
    const user = await mount(queue);
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    const unread = screen.getByRole('alert');
    expect(within(unread).getByText('Couldn’t read this alert')).toBeDefined();
    expect(within(unread).getByText(/DBS digibank\s+A new purchase of USD 31\.25/)).toBeDefined();
    expect(screen.getByText('Fill in 4 things')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Fill in 4 things to confirm' })).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: 'What the alert said' }));
    expect(screen.getByText('DBS alert · 6:25 PM')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Not a purchase, dismiss' }));
    expect(await screen.findByText('Dismissed. Nothing was added.')).toBeDefined();
    expect(await store.transactions.list()).toEqual([]);
  });

  it('adds a new category from the chip row and picks it', async () => {
    const user = await mount(fakeQueue([dbsAlert]));
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    await user.click(screen.getByRole('button', { name: 'New category' }));
    await user.type(screen.getByLabelText('New category name'), 'groceries');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('You already have a category called Groceries.')).toBeDefined();
    await user.clear(screen.getByLabelText('New category name'));
    await user.type(screen.getByLabelText('New category name'), 'Pets');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(async () => expect((await store.categories.list()).map((c) => c.name)).toContain('Pets'));
    expect(screen.queryByLabelText('New category name')).toBeNull();
    expect(source('Category')).toBe('Changed by you');
  });

  it('dismissing removes the alert without touching the ledger', async () => {
    const queue = fakeQueue([dbsAlert]);
    const user = await mount(queue);
    await user.click(screen.getByRole('button', { name: /^Dismiss/ }));
    expect(await screen.findByText('Dismissed. Nothing was added.')).toBeDefined();
    expect(await store.transactions.list()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(queue.alerts).toEqual([]);
  });

  it('a purchase already in the ledger can be skipped and the alert cleared', async () => {
    await store.transactions.create(createTransaction({ id: 'existing', accountId: 'visa', date: '2026-10-11', amount: Money.fromDecimalString('-9.57', 'SGD'), kind: 'expense' }));
    const queue = fakeQueue([dbsAlert]);
    const user = await mount(queue);
    await user.click(screen.getByRole('button', { name: /^Review/ }));
    await pickAccount(user, 'DBS Visa');
    await user.click(await screen.findByRole('button', { name: 'Skip it, it is already recorded' }));
    expect(await screen.findByText('Not added: this purchase was already recorded.')).toBeDefined();
    expect(await store.transactions.list()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Close' }));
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
