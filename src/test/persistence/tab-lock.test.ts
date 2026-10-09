import { describe, expect, it } from 'vitest';
import {
  acquireDatabaseTabLock,
  databaseLockName,
  type TabChannel,
  type TabLockEnvironment,
} from '../../persistence/browser/tab-lock';
import {
  DATABASE_IN_USE_CODE,
  DatabaseOpenError,
  isDatabaseInUseError,
  isStorageUnavailableError,
} from '../../persistence/errors';

/**
 * One tab at a time (design critique 2026-09-30, P1): a second tab is refused
 * with a typed `DatabaseInUseError` before it touches OPFS, and a takeover
 * waits until the holder has closed its database and released the lock.
 *
 * The lock is Node's real Web Locks implementation (`navigator.locks`, the
 * same API as the browser); BroadcastChannel is a small in-memory hub so
 * every test can see exactly which tabs heard which message.
 */

/** Same-name channels deliver to each other (never to themselves), asynchronously. */
class ChannelHub {
  private readonly open = new Set<{ name: string; channel: TabChannel }>();
  readonly posted: unknown[] = [];

  openChannel = (name: string): TabChannel => {
    const entry = { name, channel: null as unknown as TabChannel };
    const channel: TabChannel = {
      onmessage: null,
      postMessage: (message) => {
        this.posted.push(message);
        for (const other of this.open) {
          if (other.name !== name || other.channel === channel) continue;
          const target = other.channel;
          queueMicrotask(() => target.onmessage?.({ data: message } as MessageEvent));
        }
      },
      close: () => {
        this.open.delete(entry);
      },
    };
    entry.channel = channel;
    this.open.add(entry);
    return channel;
  };

  openCount(): number {
    return this.open.size;
  }
}

let sequence = 0;
/** A fresh database name per test, so no test sees another test's lock. */
function uniqueName(): string {
  sequence += 1;
  return `tab-lock-test-${process.pid}-${sequence}.db`;
}

function env(hub: ChannelHub): TabLockEnvironment {
  return { locks: navigator.locks, openChannel: hub.openChannel };
}

const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('acquireDatabaseTabLock', () => {
  it('grants a free database, and refuses a second tab with a typed in-use error', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const first = await acquireDatabaseTabLock(name, {}, env(hub));

    const refused = await acquireDatabaseTabLock(name, {}, env(hub)).then(() => null, (e: unknown) => e);
    expect(isDatabaseInUseError(refused)).toBe(true);
    expect(refused).toBeInstanceOf(DatabaseOpenError);
    expect((refused as { code: string }).code).toBe(DATABASE_IN_USE_CODE);
    expect((refused as { reason: string }).reason).toBe('elsewhere');
    // Refusing does not ask the holder for anything.
    expect(hub.posted).toEqual([]);

    await first.release();
    const second = await acquireDatabaseTabLock(name, {}, env(hub));
    await second.release();
  });

  it('holds the lock under the per-database name until released (release is idempotent)', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const lock = await acquireDatabaseTabLock(name, {}, env(hub));
    const held = await navigator.locks.query();
    expect(held.held?.some((l) => l.name === databaseLockName(name))).toBe(true);
    await lock.release();
    await lock.release();
    const after = await navigator.locks.query();
    expect(after.held?.some((l) => l.name === databaseLockName(name))).toBe(false);
    expect(hub.openCount()).toBe(0);
  });

  it('takeover: asks the holder, which closes first; the lock passes only after release', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const events: string[] = [];
    const holder = await acquireDatabaseTabLock(name, {}, env(hub));
    holder.onReleaseRequested(() => {
      events.push('holder: asked to release');
      void (async () => {
        await tick(20); // in-flight transactions finishing, then close
        events.push('holder: closed');
        await holder.release();
      })();
    });

    const taker = await acquireDatabaseTabLock(name, { takeover: true, timeoutMs: 2_000 }, env(hub));
    events.push('taker: granted');
    expect(hub.posted).toEqual([{ type: 'release-request' }]);
    expect(events).toEqual(['holder: asked to release', 'holder: closed', 'taker: granted']);

    // The new holder is now the one other tabs must ask.
    const refused = await acquireDatabaseTabLock(name, {}, env(hub)).then(() => null, (e: unknown) => e);
    expect(isDatabaseInUseError(refused)).toBe(true);
    await taker.release();
  });

  it('takeover: reports no-response when the holder does not let go in time', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const holder = await acquireDatabaseTabLock(name, {}, env(hub));
    // No listener: the holder ignores requests (e.g. a frozen or older tab).
    const refused = await acquireDatabaseTabLock(name, { takeover: true, timeoutMs: 50 }, env(hub)).then(
      () => null,
      (e: unknown) => e,
    );
    expect(isDatabaseInUseError(refused)).toBe(true);
    expect((refused as { reason: string }).reason).toBe('no-response');
    // The timed-out request left no queued claim behind: the holder can hand
    // over normally later.
    await holder.release();
    const next = await acquireDatabaseTabLock(name, {}, env(hub));
    await next.release();
  });

  it('delivers a request that arrived before a listener was registered', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const holder = await acquireDatabaseTabLock(name, {}, env(hub));
    const takeover = acquireDatabaseTabLock(name, { takeover: true, timeoutMs: 2_000 }, env(hub));
    await tick();
    let asked = 0;
    holder.onReleaseRequested(() => {
      asked += 1;
      void holder.release();
    });
    await tick(); // the holder confirms the request is still pending first
    expect(asked).toBe(1);
    await (await takeover).release();
  });

  it('without Web Locks, refuses with a storage-unavailable error (never shares the database)', async () => {
    const hub = new ChannelHub();
    const noLocks: TabLockEnvironment = { locks: undefined, openChannel: hub.openChannel };
    for (const takeover of [false, true]) {
      const refused = await acquireDatabaseTabLock(uniqueName(), { takeover }, noLocks).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isStorageUnavailableError(refused)).toBe(true);
    }
    expect(hub.posted).toEqual([]);
    expect(hub.openCount()).toBe(0);
  });

  it('takeover: the request is queued for the lock before release-request is posted', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const holder = await acquireDatabaseTabLock(name, {}, env(hub));
    let pendingWhenPosted: boolean | null = null;
    const watching: TabLockEnvironment = {
      locks: navigator.locks,
      openChannel: (channelName) => {
        const channel = hub.openChannel(channelName);
        const post = channel.postMessage.bind(channel);
        channel.postMessage = (message) => {
          void navigator.locks.query().then((s) => {
            pendingWhenPosted = s.pending?.some((l) => l.name === databaseLockName(name)) === true;
          });
          post(message);
        };
        return channel;
      },
    };
    holder.onReleaseRequested(() => void holder.release());
    const taker = await acquireDatabaseTabLock(name, { takeover: true, timeoutMs: 2_000 }, watching);
    expect(pendingWhenPosted).toBe(true);
    await taker.release();
  });

  it('holder: listens before it has the lock, so an early request is kept for it', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const first = await acquireDatabaseTabLock(name, {}, env(hub));
    first.onReleaseRequested(() => void first.release());
    // The second tab is waiting (takeover); a third tab then asks as well.
    const second = acquireDatabaseTabLock(name, { takeover: true, timeoutMs: 2_000 }, env(hub));
    await tick();
    const third = acquireDatabaseTabLock(name, { takeover: true, timeoutMs: 2_000 }, env(hub));
    const secondLock = await second;
    let asked = 0;
    secondLock.onReleaseRequested(() => {
      asked += 1;
      void secondLock.release();
    });
    // The third request is still queued, so the second tab's handover is real.
    await tick();
    expect(asked).toBe(1);
    await (await third).release();
  });

  it('holder: ignores a request when no tab is waiting any more (stale after timeout)', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    // Node keeps an aborted request in `query().pending`; a browser drops it.
    // Report what a browser reports: the timed-out requester is not waiting.
    let timedOut = false;
    const locks = {
      request: navigator.locks.request.bind(navigator.locks),
      query: async () => {
        const snapshot = await navigator.locks.query();
        return timedOut ? { ...snapshot, pending: [] } : snapshot;
      },
    } as unknown as LockManager;
    const holderEnv: TabLockEnvironment = { locks, openChannel: hub.openChannel };
    const holder = await acquireDatabaseTabLock(name, {}, holderEnv);
    // No listener yet, so the request is kept; the requester then times out.
    const refused = await acquireDatabaseTabLock(name, { takeover: true, timeoutMs: 30 }, env(hub)).then(
      () => null,
      (e: unknown) => e,
    );
    expect((refused as { reason: string }).reason).toBe('no-response');
    timedOut = true;
    let asked = 0;
    holder.onReleaseRequested(() => {
      asked += 1;
    });
    await tick(20);
    expect(asked).toBe(0);
    await holder.release();
  });

  it('holder: a stale request heard before the registered listener is dropped, not delivered', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const holder = await acquireDatabaseTabLock(name, {}, env(hub));
    hub.openChannel(databaseLockName(name)).postMessage({ type: 'release-request' });
    await tick(20);
    console.log(JSON.stringify(await navigator.locks.query()));
    let asked = 0;
    holder.onReleaseRequested(() => {
      asked += 1;
    });
    await tick(20);
    expect(asked).toBe(0);
    await holder.release();
  });
});