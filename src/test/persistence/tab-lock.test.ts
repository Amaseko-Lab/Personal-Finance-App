import { describe, expect, it } from 'vitest';
import {
  acquireDatabaseTabLock,
  databaseLockName,
  type TabChannel,
  type TabLockEnvironment,
} from '../../persistence/browser/tab-lock';
import { DATABASE_IN_USE_CODE, DatabaseOpenError, isDatabaseInUseError } from '../../persistence/errors';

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
    expect(asked).toBe(1);
    await (await takeover).release();
  });

  it('without Web Locks, grants the lock and still asks other tabs on takeover', async () => {
    const hub = new ChannelHub();
    const name = uniqueName();
    const noLocks: TabLockEnvironment = { locks: undefined, openChannel: hub.openChannel };
    const holder = await acquireDatabaseTabLock(name, {}, noLocks);
    let asked = false;
    holder.onReleaseRequested(() => {
      asked = true;
    });
    const taker = await acquireDatabaseTabLock(name, { takeover: true }, noLocks);
    await tick();
    expect(asked).toBe(true);
    holder.release();
    await taker.release();
  });
});
