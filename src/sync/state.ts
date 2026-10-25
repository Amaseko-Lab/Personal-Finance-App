/**
 * This device's sync settings, kept outside the financial database.
 *
 * They live in their own IndexedDB database rather than in SQLite so that the
 * vault key and Google token never appear in a backup export or in a synced
 * snapshot. Clearing the site's data removes them along with the local ledger.
 *
 * Under the accepted threat model (T1, see docs/security/SYNC_DECISION.md)
 * local storage is trusted: the key is protected from Google and the network,
 * not from someone who can already read this browser profile.
 */

export interface SyncToken {
  readonly accessToken: string;
  /** Epoch milliseconds. */
  readonly expiresAt: number;
}

export interface SyncState {
  readonly stateVersion: 1;
  /** The 32-byte vault key; absent until this device has created or joined a sync. */
  readonly vaultKey?: Uint8Array;
  readonly vaultFileId?: string;
  /** Drive head revision this device last uploaded or applied. */
  readonly lastRevisionId?: string;
  /** Content hash of the local data at that point. */
  readonly lastSyncedHash?: string;
  /** Highest snapshot sequence this device uploaded or applied. */
  readonly lastSequence?: number;
  /** ISO time of the last successful sync. */
  readonly lastSyncedAt?: string;
  /**
   * Drive files encrypted under a replaced key that still have to be deleted.
   * Retried on every sync until Drive confirms each is gone.
   */
  readonly pendingDeletes?: readonly string[];
  /** Write-ahead recovery record; device-only, just like vaultKey. */
  readonly replaceIntent?: {
    readonly lockId: string;
    readonly newKey: Uint8Array;
    /** New vault first, followed by re-encrypted copies. */
    readonly createdIds: readonly string[];
    readonly pendingDeletes: readonly string[];
  };
  readonly googleEmail?: string;
  readonly token?: SyncToken;
}

export const EMPTY_SYNC_STATE: SyncState = { stateVersion: 1 };

export interface SyncStateStorage {
  load(): Promise<SyncState>;
  save(state: SyncState): Promise<void>;
}

/** In-memory storage (tests, or a browser without IndexedDB). */
export class MemorySyncStateStorage implements SyncStateStorage {
  private state: SyncState;
  constructor(initial: SyncState = EMPTY_SYNC_STATE) {
    this.state = initial;
  }
  async load(): Promise<SyncState> {
    return this.state;
  }
  async save(state: SyncState): Promise<void> {
    this.state = state;
  }
}

const DB_NAME = 'meridian-sync';
const STORE = 'state';
const KEY = 'device';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened.'));
  });
}

/** IndexedDB-backed storage for the browser. */
export class IndexedDbSyncStateStorage implements SyncStateStorage {
  async load(): Promise<SyncState> {
    const db = await openDb();
    try {
      const value = await new Promise<unknown>((resolve, reject) => {
        const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Sync settings could not be read.'));
      });
      if (typeof value !== 'object' || value === null || (value as { stateVersion?: unknown }).stateVersion !== 1) {
        return EMPTY_SYNC_STATE;
      }
      return value as SyncState;
    } finally {
      db.close();
    }
  }

  async save(state: SyncState): Promise<void> {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(state, KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Sync settings could not be saved.'));
        tx.onabort = () => reject(tx.error ?? new Error('Sync settings could not be saved.'));
      });
    } finally {
      db.close();
    }
  }
}

/** The browser's storage, falling back to memory where IndexedDB is missing. */
export function createSyncStateStorage(): SyncStateStorage {
  return typeof indexedDB === 'undefined' ? new MemorySyncStateStorage() : new IndexedDbSyncStateStorage();
}
