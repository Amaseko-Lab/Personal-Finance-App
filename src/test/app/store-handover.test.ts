// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootStore, onStoreHandedOver, resetStoreBootForTests } from '../../app/store/boot';
import { createMemoryStore, isDatabaseInUseError, type BrowserStoreOptions, type Store } from '../../store';

/**
 * The app side of the tab takeover (design critique 2026-09-30, P1): when
 * another tab asks for the database, this tab first tells the UI (so nothing
 * keeps using the Store), then closes the Store, which releases the database.
 * A later `bootStore({ takeover: true })` asks for it back.
 */

const openBrowserStore = vi.hoisted(() => vi.fn());
vi.mock('../../store/factory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../store/factory')>()),
  createBrowserStore: openBrowserStore,
}));

afterEach(() => {
  resetStoreBootForTests();
  openBrowserStore.mockReset();
});

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function optionsOfCall(n: number): BrowserStoreOptions {
  return openBrowserStore.mock.calls[n]![1] as BrowserStoreOptions;
}

describe('bootStore hand-over', () => {
  it('tells listeners first, then closes the Store; a takeover boot opens it again', async () => {
    const events: string[] = [];
    const first = await createMemoryStore();
    const close = first.close.bind(first);
    first.close = async () => {
      events.push('closed');
      await close();
    };
    openBrowserStore.mockResolvedValueOnce(first);
    expect(await bootStore()).toBe(first);
    expect(optionsOfCall(0).takeover).toBe(false);

    let handedOver: Error | null = null;
    onStoreHandedOver((error) => {
      handedOver = error;
      events.push('told the UI');
    });

    optionsOfCall(0).onReleaseRequested!();
    await flush();
    expect(isDatabaseInUseError(handedOver)).toBe(true);
    expect((handedOver as unknown as { reason: string }).reason).toBe('handed-over');
    expect(events).toEqual(['told the UI', 'closed']);
    await expect(first.accounts.list()).rejects.toThrow(/closed/);

    // A second request for a Store this tab already gave up does nothing.
    optionsOfCall(0).onReleaseRequested!();
    await flush();
    expect(events).toEqual(['told the UI', 'closed']);

    const second = await createMemoryStore();
    openBrowserStore.mockResolvedValueOnce(second);
    expect(await bootStore({ takeover: true })).toBe(second);
    expect(optionsOfCall(1).takeover).toBe(true);
    await second.close();
  });

  it('a boot that is handed over before it finishes rejects instead of returning a closing Store', async () => {
    const store = await createMemoryStore();
    openBrowserStore.mockImplementationOnce(async (_name: string, options: BrowserStoreOptions) => {
      // A request was already waiting when the lock was granted.
      options.onReleaseRequested!();
      return store;
    });
    const error = await bootStore().then(() => null, (e: unknown) => e);
    expect(isDatabaseInUseError(error)).toBe(true);
    await flush();
    await expect(store.accounts.list()).rejects.toThrow(/closed/);
  });

  it('a refused boot is not cached: the next attempt tries again', async () => {
    const { DatabaseInUseError } = await import('../../store');
    openBrowserStore.mockRejectedValueOnce(new DatabaseInUseError('elsewhere'));
    const error = await bootStore().then(() => null, (e: unknown) => e);
    expect(isDatabaseInUseError(error)).toBe(true);

    const store: Store = await createMemoryStore();
    openBrowserStore.mockResolvedValueOnce(store);
    expect(await bootStore({ takeover: true })).toBe(store);
    await store.close();
  });
});
