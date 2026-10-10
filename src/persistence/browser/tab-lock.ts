import { DatabaseInUseError, StorageUnavailableError } from '../errors';

/**
 * One tab at a time (design critique 2026-09-30, P1).
 *
 * The OPFS database has exactly one writer: `opfs-sahpool` holds an exclusive
 * synchronous access handle on every file of its pool. A second tab used to
 * find that out by failing inside SQLite-WASM — and when the pool fails to
 * install, SQLite-WASM tries to delete the pool directory, which is only
 * refused because the first tab still holds the files.
 *
 * So a tab never touches OPFS unless it holds this origin-wide Web Lock, kept
 * for the whole life of its open database:
 *
 *  - {@link acquireDatabaseTabLock} takes the lock if it is free, or refuses
 *    with {@link DatabaseInUseError} (`elsewhere`) without opening anything.
 *  - With `takeover`, it queues for the lock first and only then posts a
 *    `release-request` on a BroadcastChannel, then waits up to `timeoutMs`
 *    (`no-response` when the lock does not come).
 *  - The holder listens from before it has the lock, so no request is lost. It
 *    hears a request through `onReleaseRequested`, but acts only if another tab
 *    is still waiting for the lock (`navigator.locks.query()`): a request from a
 *    tab that already timed out is ignored. It closes its Store (in-flight
 *    transactions finish first; nothing new is admitted) and only then calls
 *    `release()`. The waiting tab is granted the lock after that, so two tabs
 *    never hold the database at once.
 *
 * Every browser with OPFS sync access handles also has Web Locks. Without them
 * the tab is refused with `StorageUnavailableError`: nothing would order two
 * tabs, and the app never shares the database or falls back to non-durable
 * storage.
 */
/** The lock (and channel) name for one database file. */
export function databaseLockName(name: string): string {
  return `meridian-db:${name}`;
}

/** How long a takeover waits for the other tab before giving up. */
export const TAKEOVER_TIMEOUT_MS = 10_000;

const RELEASE_REQUEST = 'release-request';

export interface DatabaseTabLock {
  /**
   * Run `listener` when another tab asks for the database. A request that
   * arrived before a listener was registered is delivered on registration.
   */
  onReleaseRequested(listener: () => void): void;
  /**
   * Give the lock up. Call only once the database is closed. Idempotent;
   * resolves once the lock is free for another tab.
   */
  release(): Promise<void>;
}

export interface AcquireDatabaseTabLockOptions {
  /** Ask the tab holding the database to let go, then wait for it. */
  readonly takeover?: boolean;
  /** How long a takeover waits (default {@link TAKEOVER_TIMEOUT_MS}). */
  readonly timeoutMs?: number;
}

/** The narrow BroadcastChannel surface used here (injectable for tests). */
export interface TabChannel {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}

/** Browser primitives, injectable for tests. */
export interface TabLockEnvironment {
  readonly locks: LockManager | undefined;
  readonly openChannel: (name: string) => TabChannel | null;
}

function browserEnvironment(): TabLockEnvironment {
  return {
    locks: globalThis.navigator?.locks,
    openChannel: (name) => (typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null),
  };
}

/**
 * Hold `lockName` until the returned release function is called; that
 * function resolves once the lock manager has let the lock go. Resolves to
 * `null` when the lock is not granted: busy with `ifAvailable`, or not granted
 * before `signal` aborts.
 */
function holdLock(
  locks: LockManager,
  lockName: string,
  options: { readonly ifAvailable: true } | { readonly signal: AbortSignal },
): Promise<(() => Promise<void>) | null> {
  return new Promise((resolve, reject) => {
    let letGo!: () => void;
    const held = new Promise<void>((done) => {
      letGo = done;
    });
    const settled = locks.request(lockName, options, (lock) => {
      if (lock === null) {
        resolve(null);
        return undefined;
      }
      resolve(() => {
        letGo();
        return settled.then(() => undefined);
      });
      return held;
    });
    settled.catch((err: unknown) => {
      if (err instanceof Error && err.name === 'AbortError') resolve(null);
      else reject(err);
    });
  });
}

/**
 * Take the database lock for this tab, or refuse with
 * {@link DatabaseInUseError}. See the module comment for the protocol.
 */
export async function acquireDatabaseTabLock(
  name: string,
  options: AcquireDatabaseTabLockOptions = {},
  env: TabLockEnvironment = browserEnvironment(),
): Promise<DatabaseTabLock> {
  const lockName = databaseLockName(name);
  const takeover = options.takeover === true;
  const locks = env.locks;
  if (locks === undefined) {
    // Never share the database on trust: without Web Locks nothing orders two tabs.
    throw new StorageUnavailableError(
      'This browser has no Web Locks, so Meridian cannot be sure the database is open in only one tab.',
    );
  }

  // One channel, opened before the lock is awaited: it carries this tab's own
  // takeover request and hears other tabs' requests from the first moment, so
  // none is lost while this tab is still waiting for the lock. (A channel never
  // hears its own messages.)
  const channel = env.openChannel(lockName);
  let holding = false;
  let listener: (() => void) | null = null;
  /** A request was heard and not yet delivered (or heard before the lock was ours). */
  let requested = false;
  let delivered = false;
  let released: Promise<void> | null = null;

  /** Is another tab really waiting for this lock right now? */
  const someoneIsWaiting = async (): Promise<boolean> => {
    try {
      const snapshot = await locks.query();
      return snapshot.pending?.some((entry) => entry.name === lockName) === true;
    } catch {
      return false; // cannot tell: keep the database rather than hand it over
    }
  };
  /**
   * Hand over only for a request that is still outstanding. A requester gives
   * up after its timeout and leaves no queued claim; its old message must not
   * make this tab close the database for nobody.
   */
  const deliver = async (): Promise<void> => {
    if (!holding || delivered || released !== null || listener === null) return;
    if (!(await someoneIsWaiting())) {
      requested = false;
      return;
    }
    if (delivered || released !== null || listener === null) return;
    delivered = true;
    requested = false;
    listener();
  };
  if (channel !== null) {
    channel.onmessage = (event: MessageEvent) => {
      if ((event.data as { type?: unknown } | null)?.type !== RELEASE_REQUEST) return;
      requested = true;
      void deliver();
    };
  }

  let releaseLock: (() => Promise<void>) | null;
  try {
    if (!takeover) {
      releaseLock = await holdLock(locks, lockName, { ifAvailable: true });
      if (releaseLock === null) throw new DatabaseInUseError('elsewhere');
    } else {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? TAKEOVER_TIMEOUT_MS);
      try {
        // Queue for the lock first, then ask: the holder finds this request
        // pending when it checks, so it never hands over to a tab not waiting.
        const pending = holdLock(locks, lockName, { signal: abort.signal });
        channel?.postMessage({ type: RELEASE_REQUEST });
        releaseLock = await pending;
      } finally {
        clearTimeout(timer);
      }
      if (releaseLock === null) throw new DatabaseInUseError('no-response');
    }
  } catch (err) {
    channel?.close();
    throw err;
  }
  const letGo = releaseLock;
  holding = true;

  return {
    onReleaseRequested(next) {
      listener = next;
      if (requested) void deliver();
    },
    release() {
      if (released === null) {
        listener = null;
        channel?.close();
        released = letGo();
      }
      return released;
    },
  };
}