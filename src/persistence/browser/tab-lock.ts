import { DatabaseInUseError } from '../errors';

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
 *  - With `takeover`, it first asks the holder to let go (a `release-request`
 *    on a BroadcastChannel), then waits up to `timeoutMs` for the lock
 *    (`no-response` when it does not come).
 *  - The holder hears the request through `onReleaseRequested`, closes its
 *    Store (in-flight transactions finish first; nothing new is admitted) and
 *    only then calls `release()`. The waiting tab is granted the lock after
 *    that, so two tabs never hold the database at once.
 *
 * Every browser with OPFS sync access handles also has Web Locks. Without them
 * the lock is granted unconditionally and the worker's own access-handle probe
 * (`db.worker.js`) is the only guard; it still refuses rather than share.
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

  let releaseLock: (() => Promise<void>) | null;
  if (env.locks === undefined) {
    // No Web Locks: ask anyway, and let the worker's access-handle probe refuse.
    if (takeover) {
      const request = env.openChannel(lockName);
      request?.postMessage({ type: RELEASE_REQUEST });
      request?.close();
    }
    releaseLock = () => Promise.resolve();
  } else if (!takeover) {
    releaseLock = await holdLock(env.locks, lockName, { ifAvailable: true });
    if (releaseLock === null) throw new DatabaseInUseError('elsewhere');
  } else {
    const request = env.openChannel(lockName);
    request?.postMessage({ type: RELEASE_REQUEST });
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? TAKEOVER_TIMEOUT_MS);
    try {
      releaseLock = await holdLock(env.locks, lockName, { signal: abort.signal });
    } finally {
      clearTimeout(timer);
      request?.close();
    }
    if (releaseLock === null) throw new DatabaseInUseError('no-response');
  }
  const letGo = releaseLock;

  // Listen for other tabs asking for the database while this tab holds it.
  const channel = env.openChannel(lockName);
  let listener: (() => void) | null = null;
  let requested = false;
  let released: Promise<void> | null = null;
  if (channel !== null) {
    channel.onmessage = (event: MessageEvent) => {
      if ((event.data as { type?: unknown } | null)?.type !== RELEASE_REQUEST) return;
      if (listener !== null) listener();
      else requested = true;
    };
  }

  return {
    onReleaseRequested(next) {
      listener = next;
      if (requested && released === null) {
        requested = false;
        next();
      }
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
