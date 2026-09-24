import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeSeedKind, seedStoreIfRequested } from '../../app/store/state-reporter';
import { seedAllowedOn } from '../../app/store/seed-hosts';
import { createMemoryStore } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

/**
 * Every `?seed=` corpus (and the persistence harness's `?seed=1`) starts by
 * replacing the whole database. On a real deployment such a link must be
 * inert, or one click erases a person's local financial data.
 */

const openBrowserStore = vi.hoisted(() => vi.fn());
vi.mock('../../store/factory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/factory')>()),
  createBrowserStore: openBrowserStore,
}));

function visit(url: string): void {
  vi.stubGlobal('window', { location: new URL(url) });
}

afterEach(() => {
  vi.unstubAllGlobals();
  openBrowserStore.mockReset();
});

describe('seed gate', () => {
  it('allows seeding only on loopback hosts', () => {
    expect(seedAllowedOn('localhost')).toBe(true);
    expect(seedAllowedOn('127.0.0.1')).toBe(true);
    expect(seedAllowedOn('[::1]')).toBe(true);
    expect(seedAllowedOn('meridian.vercel.app')).toBe(false);
    expect(seedAllowedOn('localhost.example.com')).toBe(false);
    expect(seedAllowedOn('')).toBe(false);
  });

  it('honours a known seed on the local test server', () => {
    visit('http://localhost:4173/budget?seed=1');
    expect(activeSeedKind()).toBe('1');
    visit('http://127.0.0.1:4173/?seed=portfolio');
    expect(activeSeedKind()).toBe('portfolio');
  });

  it('ignores every seed on a deployed host and leaves the database untouched', async () => {
    const store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'acc-real', name: 'Real checking', type: 'checking' }));
    await store.transactions.create(
      createTransaction({
        id: 'txn-real',
        accountId: 'acc-real',
        date: '2026-08-01',
        amount: Money.fromDecimalString('-12.34'),
        kind: 'expense',
        memo: 'Real purchase',
      }),
    );

    for (const kind of ['1', 'history', 'large', 'reports', 'portfolio']) {
      visit(`https://meridian.example.com/?seed=${kind}`);
      expect(activeSeedKind()).toBeNull();
      expect(await seedStoreIfRequested(store)).toBeNull();
    }

    expect((await store.accounts.list()).map((account) => account.id)).toEqual(['acc-real']);
    expect((await store.transactions.list()).map((txn) => txn.memo)).toEqual(['Real purchase']);
    await store.close();
  });

  it('the persistence harness never opens the database on a deployed host', async () => {
    visit('https://meridian.example.com/src/spike/harness.html?seed=1');
    vi.stubGlobal('document', { getElementById: () => null });
    const { wireHarness } = await import('../../spike/harness-main');

    const states: { ok: boolean; error?: string }[] = [];
    wireHarness((state) => states.push(state));
    await vi.waitFor(() => expect(states).toHaveLength(1));

    // Neither the module's own auto-run nor this call opened a database.
    expect(openBrowserStore).not.toHaveBeenCalled();
    expect(states[0]?.ok).toBe(false);
    expect(states[0]?.error).toBe('The persistence harness runs only on a local development host.');
  });
});
