// @vitest-environment jsdom
/** Phone Activity (under 768px): day headings, two-line rows, Select mode on the same rows. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { dayLabel, groupByDay, localIsoDate } from '../../app/transactions/day-groups';
import { addTransfer } from '../../app/transactions/commands';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { ToastProvider } from '../../components/ui';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
// Local noon on Saturday 14 November 2026.
const NOW = new Date(2026, 10, 14, 12, 0, 0);

let store: Store | undefined;
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await store?.close(); });

/** `matches` answers each media query; the phone answers true to all of them. */
async function renderAt(matches: (query: string) => boolean): Promise<ReturnType<typeof userEvent.setup>> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matches(query), addEventListener: () => undefined, removeEventListener: () => undefined }));
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'chk', name: 'Everyday Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'sav', name: 'High-Yield Savings', type: 'savings' }));
  await store.categories.create(createCategory({ id: 'dining', name: 'Dining' }));
  const t = store.transactions;
  await t.create(createTransaction({ id: 'noodle', accountId: 'chk', date: '2026-11-14', amount: usd('-42.50'), kind: 'expense', categoryId: 'dining', status: 'pending', memo: 'Noodle House' }));
  await t.create(createTransaction({ id: 'market', accountId: 'chk', date: '2026-11-13', amount: usd('-86.20'), kind: 'expense', categoryId: 'dining', memo: 'Corner Market' }));
  await t.create(createTransaction({ id: 'book', accountId: 'chk', date: '2026-11-12', amount: usd('-18.90'), kind: 'expense', memo: 'Bookshop' }));
  await addTransfer(store, { fromAccountId: 'chk', toAccountId: 'sav', date: '2026-11-12', amount: usd('500.00'), status: 'cleared', memo: 'Monthly move' });
  await t.create(createTransaction({ id: 'pay', accountId: 'chk', date: '2025-12-31', amount: usd('6000.00'), kind: 'income', categoryId: 'dining', memo: 'Salary' }));
  const boot = store;
  render(
    <StoreProvider boot={() => Promise.resolve(boot)}>
      <MemoryRouter initialEntries={['/transactions']}>
        <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
          <ToastProvider><TransactionsPage options={{ now: () => NOW }} /></ToastProvider>
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByRole('heading', { level: 1 });
  await waitFor(() => expect(screen.queryByText('Loading transactions…')).toBeNull());
  return userEvent.setup();
}

const renderPhone = (): Promise<ReturnType<typeof userEvent.setup>> => renderAt(() => true);

const row = (id: string): HTMLElement => document.querySelector<HTMLElement>(`tr[data-ledger-row="${id}"]`)!;
const detail = (id: string): string => row(id).querySelector('.txn-cell__detail')!.textContent ?? '';

describe('day-groups', () => {
  it('labels Today, Yesterday, then weekday and date, adding the year only when it differs', () => {
    expect(localIsoDate(NOW)).toBe('2026-11-14');
    expect(dayLabel('2026-11-14', '2026-11-14')).toBe('Today');
    expect(dayLabel('2026-11-13', '2026-11-14')).toBe('Yesterday');
    expect(dayLabel('2026-10-31', '2026-11-01')).toBe('Yesterday');
    expect(dayLabel('2026-11-12', '2026-11-14')).toBe('Thursday 12 November');
    expect(dayLabel('2025-12-31', '2026-11-14')).toBe('Wednesday 31 December 2025');
  });

  it('groups only consecutive items with the same date', () => {
    const groups = groupByDay(['2026-11-14', '2026-11-14', '2026-11-13'], (d) => d, '2026-11-14');
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([['Today', 2], ['Yesterday', 1]]);
  });
});

describe('phone Activity', () => {
  it('is titled Activity and groups rows under h2 day headings in order', async () => {
    await renderPhone();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Activity');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Today', 'Yesterday', 'Thursday 12 November', 'Wednesday 31 December 2025']);
    const body = (label: string): HTMLElement => screen.getByRole('heading', { level: 2, name: label }).closest('tbody')!;
    expect([...body('Today').querySelectorAll('tr[data-ledger-row]')].map((r) => (r as HTMLElement).dataset.ledgerRow)).toEqual(['noodle']);
    expect([...body('Thursday 12 November').querySelectorAll('tr[data-ledger-row]')]).toHaveLength(3);
    // Heading rows are not ledger rows, so shortcuts and focus code skip them.
    expect(document.querySelectorAll('tr.txn-day[data-ledger-row]')).toHaveLength(0);
    expect(document.querySelectorAll('tr[data-ledger-row]')).toHaveLength(6);
  });

  it('shows a categorized row on two lines: payee, a Pending badge and amount, then dot and "Category · Account"', async () => {
    await renderPhone();
    const r = row('noodle');
    expect(within(r).getByRole('button', { name: 'Edit Noodle House' }).textContent).toBe('Noodle House');
    expect(r.querySelector('.txn-cell--amount')!.textContent).toBe('−$42.50');
    expect(detail('noodle')).toBe('Dining · Everyday Checking');
    expect(r.querySelector('.txn-cell__detail .txn-dot')).not.toBeNull();
    // The board shows Pending as an amber badge beside the payee, said once.
    expect(r.querySelector('.txn-badge--pending')!.textContent).toBe('Pending');
    expect(r.textContent!.match(/Pending/g)).toHaveLength(1);
    // The initial tile takes one of the board's tints.
    expect(r.querySelector('.txn-avatar')!.className).toMatch(/m-tint--(indigo|green|amber|rose|teal|violet)/);
    // Category, Account and Date are not separate cells on a phone: each fact is said once.
    for (const c of ['.txn-cell--category', '.txn-cell--account', '.txn-cell--date']) expect(r.querySelector(c)).toBeNull();
    expect(detail('market')).toBe('Dining · Everyday Checking');
  });

  it('shows both transfer legs as "From → To" with "Transfer · this account" and a muted signed amount', async () => {
    await renderPhone();
    const legs = [...document.querySelectorAll<HTMLElement>('tr[data-ledger-row]')].filter((r) => r.textContent!.includes('Transfer ·'));
    expect(legs).toHaveLength(2);
    const out = legs.find((r) => r.textContent!.includes('−$'))!;
    const incoming = legs.find((r) => r.textContent!.includes('+$'))!;
    for (const leg of legs) {
      // The route reads in the direction the money moved on both legs; the name stays the memo.
      expect(within(leg).getByRole('button', { name: 'Edit Monthly move' }).textContent).toBe('Everyday Checking → High-Yield Savings');
    }
    expect(out.querySelector('.txn-cell__detail')!.textContent).toBe('Transfer · Everyday Checking');
    expect(incoming.querySelector('.txn-cell__detail')!.textContent).toBe('Transfer · High-Yield Savings');
    expect((out.querySelector('.txn-cell--amount [style]') as HTMLElement).style.color).toBe('var(--c-text-muted)');
  });

  it('flags a row with no category as "Needs a category" in attention colour', async () => {
    await renderPhone();
    expect(detail('book')).toBe('Needs a category · Everyday Checking');
    expect(row('book').querySelector('.txn-cell__detail .txn-needs')!.textContent).toBe('Needs a category');
    expect((row('book').querySelector('.txn-cell__detail .txn-dot') as HTMLElement).style.backgroundColor).toBe('var(--c-attention)');
  });

  it('keeps the select checkbox named with payee, date and amount, and toggles rows in Select mode', async () => {
    const user = await renderPhone();
    await user.click(screen.getByRole('button', { name: 'Select' }));
    const box = within(row('noodle')).getByRole('checkbox', { name: 'Select Noodle House, Nov 14, 2026, −$42.50' });
    await user.click(box);
    expect(row('noodle').className).toContain('txn-row--selected');
    expect(screen.getByRole('region', { name: 'Bulk actions' }).querySelector('p')!.textContent).toBe('1 selected');
    await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
    expect(document.querySelectorAll('tr.txn-row--selected')).toHaveLength(6);
  });
});

describe('tablet ledger (768 to 1023px)', () => {
  const tablet = (query: string): boolean => query === '(max-width: 1023px)';

  it('keeps the dated table but moves category and account under the payee, each fact once', async () => {
    await renderAt(tablet);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Transactions');
    expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers).toContain('Date');
    expect(headers).not.toContain('Category');
    expect(headers).not.toContain('Account');
    expect(headers).not.toContain('Type');
    expect(detail('market')).toBe('Dining · Everyday Checking');
    expect(detail('book')).toBe('Needs a category · Everyday Checking');
    // Pending sits after the payee here, not again in the detail line.
    expect(detail('noodle')).toBe('Dining · Everyday Checking');
    expect(within(row('noodle')).getAllByText('Pending')).toHaveLength(1);
    // A transfer keeps its memo as the payee, with the route beside it.
    expect(within(row('market')).queryByText(/→/)).toBeNull();
    const legs = [...document.querySelectorAll<HTMLElement>('tr[data-ledger-row]')].filter((r) => r.textContent?.includes('Monthly move'));
    expect(legs).toHaveLength(2);
    for (const leg of legs) expect(leg.querySelector('.txn-cell__route')?.textContent).toBe('Everyday Checking → High-Yield Savings');
  });
});

describe('phone Activity initial tiles', () => {
  it('takes the first letter or digit, upper-cased, and falls back to a dot', async () => {
    const { initialOf } = await import('../../app/transactions/TransactionsPage');
    expect(initialOf('whole foods')).toBe('W');
    expect(initialOf('  7-Eleven')).toBe('7');
    expect(initialOf('Élan café')).toBe('É');
    expect(initialOf('→ —')).toBe('·');
  });
});

describe('phone Activity month pill and Show chips', () => {
  const chip = (name: RegExp): HTMLElement => within(screen.getByRole('group', { name: 'Quick sort and show' })).getByRole('button', { name });

  it('shows the sort chip, then All, Money in, Money out, and Pending and Needs review with counts, and filters the rows', async () => {
    const user = await renderPhone();
    const group = screen.getByRole('group', { name: 'Quick sort and show' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['Newest', 'All', 'Money in', 'Money out', 'Pending1', 'Needs review1', '']);
    expect(chip(/^All/).getAttribute('aria-pressed')).toBe('true');
    await user.click(chip(/^Money in/));
    await waitFor(() => expect(document.querySelectorAll('tr[data-ledger-row]')).toHaveLength(2));
    expect(chip(/^Money in/).getAttribute('aria-pressed')).toBe('true');
    await user.click(chip(/^All/));
    await waitFor(() => expect(document.querySelectorAll('tr[data-ledger-row]')).toHaveLength(6));
    expect(chip(/^Pending/).textContent).toBe('Pending1');
    // Transfer legs never take a category, so only the Bookshop row needs review.
    expect(chip(/^Needs review/).textContent).toBe('Needs review1');
    await user.click(chip(/^Pending/));
    await waitFor(() => expect(document.querySelectorAll('tr[data-ledger-row]')).toHaveLength(1));
    expect(row('noodle')).not.toBeNull();
    expect(chip(/^Pending/).getAttribute('aria-pressed')).toBe('true');
    // The Show chips say it, so the filters row adds no second "Pending" chip.
    expect(screen.queryByRole('button', { name: /Remove.*Pending/i })).toBeNull();
    await user.click(chip(/^Needs review/));
    await waitFor(() => expect(row('book')).not.toBeNull());
    expect(document.querySelector('tr[data-ledger-row="noodle"]')).toBeNull();
    await user.click(chip(/^All/));
    await waitFor(() => expect(document.querySelectorAll('tr[data-ledger-row]')).toHaveLength(6));
  });

  it('reads All months until a tap picks this month, then steps by month', async () => {
    const user = await renderPhone();
    await user.click(screen.getByRole('button', { name: 'All months' }));
    await screen.findByText('November 2026');
    await waitFor(() => expect(document.querySelectorAll('tr[data-ledger-row]')).toHaveLength(5));
    expect(document.querySelector('tr[data-ledger-row="pay"]')).toBeNull();
    // One "Month" chip stands for the From and To dates.
    expect(screen.getByText('Month: November 2026')).not.toBeNull();
    expect(screen.queryByText(/^From:/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /previous month/i }));
    await screen.findByText('October 2026');
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    await screen.findByText('November 2026');
    // The board stops at the newest month.
    expect((screen.getByRole('button', { name: 'Next month' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('steps the quick sort through Newest, Largest and Smallest', async () => {
    const user = await renderPhone();
    const ids = (): string[] => [...document.querySelectorAll<HTMLElement>('tr[data-ledger-row]')].map((r) => r.dataset.ledgerRow!);
    await user.click(screen.getByRole('button', { name: 'Sort: Newest. Tap to change' }));
    await waitFor(() => expect(ids()[0]).toBe('pay'));
    expect(screen.getByRole('heading', { level: 2, name: 'Largest first' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Sort: Largest. Tap to change' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Sort: Largest. Tap to change' }));
    await waitFor(() => expect(ids()[0]).toBe('book'));
    await user.click(screen.getByRole('button', { name: 'Sort: Smallest. Tap to change' }));
    await waitFor(() => expect(ids()[0]).toBe('noodle'));
  });
});
