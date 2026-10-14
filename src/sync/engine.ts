/**
 * The sync engine: keeps one encrypted whole-database snapshot in Google
 * Drive in step with this device.
 *
 * Model (docs/security/SYNC_DECISION.md):
 *   - The cloud holds one snapshot. Each device remembers the Drive revision
 *     it last uploaded or applied, and the content hash of its data then.
 *   - On each sync: if only this device changed, upload; if only the cloud
 *     changed, replace local data with it; if both changed, stop and ask —
 *     a conflict. Nothing is ever merged.
 *   - Whichever side is not chosen in a conflict is saved as an encrypted
 *     conflict copy in Drive, so a choice never silently loses data.
 *   - Drive has no "update only if unchanged" request, so after each upload
 *     the engine reads the revision list: a revision between the one it
 *     started from and its own means another device wrote at the same moment.
 *     That is reported as a conflict too, with the other device's revision
 *     available to choose.
 *
 * All operations run one at a time. The engine never touches the network
 * without a vault key and a current Google token.
 */

import type { BackupData } from '../store';
import { DriveError, VAULT_FILE_NAME, CONFLICT_FILE_PREFIX, type DriveApi, type DriveFile } from './drive';
import { deriveVaultKeys, EnvelopeError, openSnapshot, sealSnapshot, type SnapshotPayload, type VaultKeys } from './envelope';
import { formatRecoveryCode, generateVaultKey, recoveryQrText } from './recovery-code';
import { backupContentHash, backupIsEmpty } from './snapshot';
import { EMPTY_SYNC_STATE, type SyncState, type SyncStateStorage, type SyncToken } from './state';

/** The local database, as the engine sees it. */
export interface SyncDataSource {
  /** A consistent export of every authoritative fact. */
  exportSnapshot(): Promise<BackupData>;
  /** Validate and atomically replace every fact; throws without changing anything on failure. */
  restoreSnapshot(backup: BackupData): Promise<void>;
}

export interface SyncCounts {
  readonly accounts: number;
  readonly transactions: number;
}

export interface SyncConflict {
  /**
   * `diverged`: both sides changed before syncing. `raced`: two uploads
   * crossed. `older-cloud`: the cloud copy is older than one this device
   * already synced (it was restored or replaced outside Meridian).
   */
  readonly kind: 'diverged' | 'raced' | 'older-cloud';
  /** When the other side's snapshot was saved. */
  readonly otherSavedAt: string;
  readonly otherCounts: SyncCounts;
  readonly thisCounts: SyncCounts;
}

export interface ConflictCopy {
  readonly id: string;
  readonly savedAt: string;
  /** Which side was set aside. */
  readonly source: 'this-device' | 'other-device';
}

export type SyncPhase =
  /** No vault on this device and not signed in. */
  | 'off'
  /** Signed in to Google, sync not yet created or joined. */
  | 'setup'
  /** Sync is set up but the Google sign-in must be renewed. */
  | 'needs-sign-in'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'conflict'
  /** The cloud copy uses a different recovery code (it was changed on another device). */
  | 'key-changed'
  | 'error';

export interface SyncStatus {
  readonly phase: SyncPhase;
  readonly lastSyncedAt: string | null;
  readonly googleEmail: string | null;
  /** True when this device has changes the cloud does not have yet (when known). */
  readonly pendingChanges: boolean;
  readonly message: string | null;
  readonly conflict: SyncConflict | null;
  /** True while conflict copies from before a recovery-code change are still being removed from Drive. */
  readonly oldCopiesPending: boolean;
}

/** Platform authorization hooks; the web engine needs neither. */
export interface SyncAuth {
  /** Invalidate pending sign-in immediately, even while engine work is queued. */
  cancelSignIn(): void;
  refreshToken(token: SyncToken, googleEmail: string | null): Promise<SyncToken>;
  signOut(googleEmail: string | null): Promise<void>;
}

export interface SyncEngineOptions {
  readonly source: SyncDataSource;
  readonly drive: DriveApi;
  readonly storage: SyncStateStorage;
  /** Called after cloud data replaced the local database. */
  readonly onDataReplaced?: () => void;
  readonly now?: () => Date;
  /**
   * Aborted when this engine's Store is no longer the one this tab owns (a
   * handover to another tab). An aborted engine stops between steps and never
   * records sync state: the new owner's state in the shared storage stands.
   */
  readonly signal?: AbortSignal;
  readonly auth?: SyncAuth;
}

/** Thrown between sync steps once the engine's signal is aborted. */
class SyncAbortedError extends Error {
  constructor() {
    super('sync stopped: this tab no longer owns the database');
    this.name = 'SyncAbortedError';
  }
}

/** Tokens this close to expiry are treated as expired. */
const TOKEN_MARGIN_MS = 60_000;
const MAX_CONFLICT_COPIES = 10;

interface PendingConflict {
  readonly info: SyncConflict;
  readonly fileId: string;
  /** The other side's snapshot. */
  readonly other: SnapshotPayload;
  /** Revision the cloud head holds now, and the hash of its content. */
  readonly headRevisionId: string;
  readonly headHash: string;
}

function counts(backup: BackupData): SyncCounts {
  const record = backup as unknown as Record<string, unknown>;
  const length = (key: string): number => (Array.isArray(record[key]) ? (record[key] as unknown[]).length : 0);
  return { accounts: length('accounts'), transactions: length('transactions') };
}

export class SyncEngine {
  private readonly source: SyncDataSource;
  private readonly drive: DriveApi;
  private readonly storage: SyncStateStorage;
  private readonly onDataReplaced: () => void;
  private readonly now: () => Date;
  private readonly signal: AbortSignal | undefined;
  private readonly auth: SyncAuth | undefined;

  private state: SyncState = EMPTY_SYNC_STATE;
  private keys: VaultKeys | null = null;
  private loaded: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private syncRun: Promise<void> | null = null;
  private syncAgain = false;
  private listeners = new Set<(status: SyncStatus) => void>();
  private transient: { phase: SyncPhase; message: string | null } | null = null;
  private pending = false;
  private conflict: PendingConflict | null = null;

  constructor(options: SyncEngineOptions) {
    this.source = options.source;
    this.drive = options.drive;
    this.storage = options.storage;
    this.onDataReplaced = options.onDataReplaced ?? (() => undefined);
    this.now = options.now ?? (() => new Date());
    this.signal = options.signal;
    this.auth = options.auth;
  }

  private isAborted(): boolean {
    return this.signal?.aborted === true;
  }

  /**
   * Stop between steps once the signal is aborted. Every queued operation
   * starts with one, and one comes before each sync-state write, Drive change
   * and local restore, so a tab that handed the database over changes nothing.
   */
  private checkpoint(): void {
    if (this.isAborted()) throw new SyncAbortedError();
  }

  // ---------------------------------------------------------------- state

  /** Load this device's settings. Safe to call repeatedly. */
  load(): Promise<void> {
    this.loaded ??= (async () => {
      this.state = await this.storage.load();
      this.keys = this.state.vaultKey !== undefined ? await deriveVaultKeys(this.state.vaultKey) : null;
      this.emit();
    })();
    return this.loaded;
  }

  private async update(patch: Partial<SyncState>, remove: readonly (keyof SyncState)[] = []): Promise<void> {
    this.checkpoint();
    const next: Record<string, unknown> = { ...this.state, ...patch };
    for (const key of remove) delete next[key];
    this.state = next as unknown as SyncState;
    await this.storage.save(this.state);
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      await this.load();
      this.checkpoint();
      return fn();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status());
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const status = this.status();
    for (const listener of this.listeners) listener(status);
  }

  /** A current access token, or null. */
  accessToken(): string | null {
    const token = this.state.token;
    if (token === undefined) return null;
    return token.expiresAt - this.now().getTime() > TOKEN_MARGIN_MS ? token.accessToken : null;
  }

  /** True when this device has a vault key (sync was set up here). */
  get isSetUp(): boolean {
    return this.state.vaultKey !== undefined;
  }

  status(): SyncStatus {
    const base = {
      lastSyncedAt: this.state.lastSyncedAt ?? null,
      googleEmail: this.state.googleEmail ?? null,
      pendingChanges: this.pending,
      conflict: this.conflict?.info ?? null,
      oldCopiesPending: (this.state.pendingDeletes?.length ?? 0) > 0,
    };
    if (this.conflict !== null) return { ...base, phase: 'conflict', message: null };
    if (this.state.vaultKey === undefined) {
      return { ...base, phase: this.accessToken() !== null ? 'setup' : 'off', message: null };
    }
    if (this.transient !== null) return { ...base, phase: this.transient.phase, message: this.transient.message };
    if (this.accessToken() === null) return { ...base, phase: 'needs-sign-in', message: null };
    return { ...base, phase: this.state.lastSyncedAt !== undefined ? 'synced' : 'syncing', message: null };
  }

  private setTransient(phase: SyncPhase | null, message: string | null = null): void {
    this.transient = phase === null ? null : { phase, message };
    this.emit();
  }

  // ---------------------------------------------------------------- account

  private async refreshToken(): Promise<void> {
    if (this.auth === undefined || this.state.token === undefined || this.accessToken() !== null) return;
    const token = await this.auth.refreshToken(this.state.token, this.state.googleEmail ?? null);
    this.checkpoint();
    await this.update({ token });
    this.emit();
  }

  /** Store a token from a completed Google sign-in. */
  setToken(token: SyncToken, googleEmail?: string | null): Promise<void> {
    return this.exclusive(async () => {
      await this.update({ token, ...(googleEmail ? { googleEmail } : {}) },
        this.auth !== undefined && googleEmail === null ? ['googleEmail'] : []);
      if (this.transient?.phase === 'needs-sign-in') this.transient = null;
      this.emit();
    });
  }

  /** Forget the Google sign-in on this device (keeps the vault key). */
  signOut(): Promise<void> {
    this.auth?.cancelSignIn();
    return this.exclusive(async () => {
      const disconnect = this.auth?.signOut(this.state.googleEmail ?? null);
      await this.update({}, ['token']);
      this.emit();
      await disconnect;
    });
  }

  /**
   * Stop syncing on this device. Local data and the cloud copy are kept.
   *
   * Refuses while copies under a replaced recovery code are still waiting to
   * be deleted ({@link SyncStatus.oldCopiesPending}): forgetting them would
   * leave data in Drive that the revoked code can still open.
   */
  turnOff(): Promise<void> {
    this.auth?.cancelSignIn();
    return this.exclusive(async () => {
      if (this.accessToken() !== null) await this.removePendingDeletes();
      if ((this.state.pendingDeletes?.length ?? 0) > 0) {
        throw new Error(
          'Old copies under the replaced recovery code are still being removed from Google Drive. Sign in to Google and sync once, then turn off sync.',
        );
      }
      this.checkpoint();
      const disconnect = this.auth?.signOut(this.state.googleEmail ?? null);
      await this.storage.save(EMPTY_SYNC_STATE);
      this.state = EMPTY_SYNC_STATE;
      this.keys = null;
      this.conflict = null;
      this.transient = null;
      this.pending = false;
      this.emit();
      await disconnect;
    });
  }

  /** The recovery code for this device's vault key. */
  async recoveryCode(): Promise<string> {
    await this.load();
    if (this.state.vaultKey === undefined) throw new Error('Sync is not set up on this device.');
    return formatRecoveryCode(this.state.vaultKey);
  }

  /** The "add a device" QR text. */
  async recoveryQr(): Promise<string> {
    await this.load();
    if (this.state.vaultKey === undefined) throw new Error('Sync is not set up on this device.');
    return recoveryQrText(this.state.vaultKey);
  }

  // ---------------------------------------------------------------- setup

  /** Whether the signed-in Google account already holds a Meridian sync. */
  hasCloudVault(): Promise<boolean> {
    return this.exclusive(async () => {
      await this.refreshToken();
      return (await this.drive.findVault()) !== null;
    });
  }

  /** Start a new sync from this device's data. Returns the recovery code. */
  createVault(): Promise<string> {
    return this.exclusive(async () => {
      await this.refreshToken();
      if ((await this.drive.findVault()) !== null) {
        throw new Error('This Google account already has a Meridian sync. Join it with its recovery code instead.');
      }
      const key = generateVaultKey();
      const keys = await deriveVaultKeys(key);
      const local = await this.source.exportSnapshot();
      const sealed = await this.seal(keys, local, 1);
      this.checkpoint();
      const file = await this.drive.createFile(VAULT_FILE_NAME, sealed);
      this.keys = keys;
      await this.update({
        vaultKey: key,
        vaultFileId: file.id,
        lastRevisionId: file.headRevisionId,
        lastSyncedHash: await backupContentHash(local),
        lastSyncedAt: this.now().toISOString(),
        lastSequence: 1,
      });
      this.pending = false;
      this.transient = null;
      this.emit();
      return formatRecoveryCode(key);
    });
  }

  /**
   * Join the cloud sync with its key: replace this device's data with the
   * cloud copy. Any data already on this device is first saved as a conflict
   * copy. Throws {@link EnvelopeError} `wrong-key` for a code from another sync.
   */
  joinVault(key: Uint8Array): Promise<void> {
    return this.exclusive(async () => {
      await this.refreshToken();
      const keys = await deriveVaultKeys(key);
      const file = await this.drive.findVault();
      if (file === null) throw new Error('There is no Meridian sync in this Google account yet.');
      const payload = await openSnapshot(keys, await this.drive.download(file.id));
      const local = await this.source.exportSnapshot();
      if (!backupIsEmpty(local) && (await backupContentHash(local)) !== (await backupContentHash(payload.backup))) {
        await this.saveConflictCopy(keys, local, 'this-device');
      }
      this.checkpoint();
      await this.source.restoreSnapshot(payload.backup);
      this.keys = keys;
      this.conflict = null;
      await this.update({
        vaultKey: key,
        vaultFileId: file.id,
        lastRevisionId: file.headRevisionId,
        lastSyncedHash: await backupContentHash(await this.source.exportSnapshot()),
        lastSyncedAt: this.now().toISOString(),
        lastSequence: payload.sequence,
      });
      this.pending = false;
      this.transient = null;
      this.emit();
      this.onDataReplaced();
    });
  }

  /**
   * Replace the vault key (for a lost device or a leaked recovery code): the
   * cloud copy is re-created under a new key from this device's data, and each
   * conflict copy is re-encrypted under the new key before the old files are
   * deleted. Other devices must enter the new code. Returns it.
   *
   * The old copies are encrypted under the revoked key, so their ids are saved
   * with the new key (`pendingDeletes`) and deleted afterwards. Any delete that
   * fails is retried at the start of each sync until Drive confirms it, and
   * {@link SyncStatus.oldCopiesPending} says so meanwhile.
   *
   * Refuses, changing nothing, while a conflict is open or when the cloud copy
   * has changed since this device last synced: replacing would delete the
   * other device's newer data. Conflict copies that cannot be opened with the
   * current key are left in place.
   */
  replaceKey(): Promise<string> {
    return this.exclusive(async () => {
      await this.refreshToken();
      const oldKeys = this.requireVault();
      if (this.conflict !== null) {
        throw new Error('Sync has a conflict waiting. Choose which copy to keep first, then replace the recovery code.');
      }
      const old = await this.currentVaultFile();
      if (old !== null && old.headRevisionId !== this.state.lastRevisionId) throw this.staleHeadError();
      const key = generateVaultKey();
      const keys = await deriveVaultKeys(key);
      const local = await this.source.exportSnapshot();
      const sequence = this.nextSequence();
      const sealed = await this.seal(keys, local, sequence);
      // Read every conflict copy with the old key before anything is written.
      const copies: { file: DriveFile; backup: BackupData }[] = [];
      for (const file of await this.drive.listConflictCopies()) {
        this.checkpoint();
        try {
          copies.push({ file, backup: (await openSnapshot(oldKeys, await this.drive.download(file.id))).backup });
        } catch (err) {
          if (!(err instanceof EnvelopeError)) throw err;
        }
      }
      // Files created under the new key. Until the old vault is deleted, any
      // failure removes them again so no vault under an unseen key is left.
      const created: string[] = [];
      let file: DriveFile;
      try {
        this.checkpoint();
        file = await this.drive.createFile(VAULT_FILE_NAME, sealed);
        created.push(file.id);
        for (const copy of copies) {
          this.checkpoint();
          const made = await this.drive.createFile(copy.file.name, await this.seal(keys, copy.backup, 0), copy.file.appProperties);
          created.push(made.id);
        }
        if (old !== null) {
          // Another device may have uploaded while this ran; its data is in the file about to be deleted.
          this.checkpoint();
          const head = await this.currentVaultFile();
          if (head !== null && head.id === old.id && head.headRevisionId !== old.headRevisionId) throw this.staleHeadError();
          this.checkpoint();
          await this.drive.deleteFile(old.id);
        }
      } catch (err) {
        for (const id of created) {
          try {
            await this.drive.deleteFile(id);
          } catch {
            // Best effort: the original error is what the person needs to see.
          }
        }
        throw err;
      }
      this.keys = keys;
      await this.update({
        vaultKey: key,
        vaultFileId: file.id,
        lastRevisionId: file.headRevisionId,
        lastSyncedHash: await backupContentHash(local),
        lastSyncedAt: this.now().toISOString(),
        lastSequence: sequence,
        ...(copies.length > 0 || (this.state.pendingDeletes?.length ?? 0) > 0
          ? { pendingDeletes: [...(this.state.pendingDeletes ?? []), ...copies.map((c) => c.file.id)] }
          : {}),
      });
      // The new key is recorded; copies under the old key are removed now, or on a later sync.
      try {
        await this.removePendingDeletes();
      } catch (err) {
        if (err instanceof SyncAbortedError) throw err;
      }
      this.pending = false;
      this.transient = null;
      this.emit();
      return formatRecoveryCode(key);
    });
  }

  /**
   * Delete the Drive files in `pendingDeletes`, forgetting each id once it is
   * gone (a not-found answer counts). Ids whose delete fails are kept.
   */
  private async removePendingDeletes(): Promise<void> {
    const ids = this.state.pendingDeletes ?? [];
    if (ids.length === 0) return;
    const remaining: string[] = [];
    for (const id of ids) {
      this.checkpoint();
      try {
        await this.drive.deleteFile(id);
      } catch (err) {
        if (!(err instanceof DriveError) || err.kind !== 'not-found') remaining.push(id);
      }
    }
    if (remaining.length === ids.length) return;
    if (remaining.length === 0) await this.update({}, ['pendingDeletes']);
    else await this.update({ pendingDeletes: remaining });
    this.emit();
  }

  private staleHeadError(): Error {
    return new Error(
      'Another device has changed the synced data since this one last synced. Sync first and resolve anything that comes up, then replace the recovery code.',
    );
  }

  // ---------------------------------------------------------------- sync

  /**
   * Bring this device and the cloud into step. Concurrent calls share one run;
   * a call that arrives during a run schedules one more run after it.
   */
  sync(): Promise<void> {
    if (this.syncRun !== null) {
      this.syncAgain = true;
      return this.syncRun;
    }
    this.syncRun = (async () => {
      try {
        do {
          this.syncAgain = false;
          await this.exclusive(() => this.syncOnce());
        } while (this.syncAgain);
      } catch (err) {
        // A run aborted before it started ends quietly, like one aborted mid-way.
        if (!(err instanceof SyncAbortedError)) throw err;
      } finally {
        this.syncRun = null;
      }
    })();
    return this.syncRun;
  }

  private requireVault(): VaultKeys {
    if (this.keys === null) throw new Error('Sync is not set up on this device.');
    return this.keys;
  }

  private async syncOnce(): Promise<void> {
    if (this.keys === null || this.isAborted()) return;
    try {
      await this.refreshToken();
    } catch (err) {
      if (err instanceof SyncAbortedError) return;
      await this.fail(err);
      return;
    }
    if (this.accessToken() !== null) await this.removePendingDeletes();
    if (this.conflict !== null) return;
    if (this.accessToken() === null) {
      this.setTransient(null);
      return;
    }
    const keys = this.keys;
    this.setTransient('syncing');
    let local: BackupData;
    let hash: string;
    try {
      local = await this.source.exportSnapshot();
      this.checkpoint();
      hash = await backupContentHash(local);
      this.checkpoint();
      this.pending = hash !== this.state.lastSyncedHash;

      const file = await this.currentVaultFile();
      this.checkpoint();
      if (file === null) {
        // The cloud copy is gone (deleted in Drive): restore it from this device.
        const sequence = this.nextSequence();
        const sealed = await this.seal(keys, local, sequence);
        this.checkpoint();
        const created = await this.drive.createFile(VAULT_FILE_NAME, sealed);
        this.checkpoint();
        await this.markSynced(created, hash, sequence);
        return;
      }
      if (file.headRevisionId === this.state.lastRevisionId) {
        if (this.pending) await this.upload(keys, file, local, hash);
        else await this.markSynced(file, hash);
        return;
      }

      // The cloud changed since this device last synced.
      const remote = await openSnapshot(keys, await this.drive.download(file.id));
      this.checkpoint();
      const remoteHash = await backupContentHash(remote.backup);
      this.checkpoint();
      if (remoteHash === hash) {
        await this.markSynced(file, hash, remote.sequence);
        return;
      }
      if (remote.sequence < (this.state.lastSequence ?? 0)) {
        // Never apply an older copy over a newer one, whatever this device holds.
        this.conflict = {
          info: { kind: 'older-cloud', otherSavedAt: remote.createdAt, otherCounts: counts(remote.backup), thisCounts: counts(local) },
          fileId: file.id,
          other: remote,
          headRevisionId: file.headRevisionId,
          headHash: remoteHash,
        };
        this.setTransient(null);
        return;
      }
      // Re-check just before replacing, so an edit made during the download
      // becomes a conflict instead of being overwritten.
      if (!this.pending && (await backupContentHash(await this.source.exportSnapshot())) !== hash) this.pending = true;
      this.checkpoint();
      if (!this.pending) {
        await this.source.restoreSnapshot(remote.backup);
        this.checkpoint();
        await this.markSynced(file, await backupContentHash(await this.source.exportSnapshot()), remote.sequence);
        this.onDataReplaced();
        return;
      }
      this.conflict = {
        info: { kind: 'diverged', otherSavedAt: remote.createdAt, otherCounts: counts(remote.backup), thisCounts: counts(local) },
        fileId: file.id,
        other: remote,
        headRevisionId: file.headRevisionId,
        headHash: remoteHash,
      };
      this.setTransient(null);
    } catch (err) {
      // An aborted run just ends: no state, no status, no error to show.
      if (err instanceof SyncAbortedError || this.isAborted()) return;
      await this.fail(err);
    }
  }

  private async fail(err: unknown): Promise<void> {
    if (err instanceof DriveError) {
      if (err.kind === 'auth') {
        await this.update({}, ['token']);
        this.setTransient(null);
        return;
      }
      if (err.kind === 'offline') {
        this.setTransient('offline');
        return;
      }
      this.setTransient('error', `${err.message} Sync will try again.`);
      return;
    }
    if (err instanceof EnvelopeError) {
      if (err.code === 'wrong-key') {
        this.setTransient('key-changed', 'The sync recovery code was changed on another device. Enter the new code to keep syncing.');
        return;
      }
      this.setTransient('error', err.message);
      return;
    }
    this.setTransient('error', err instanceof Error ? err.message : String(err));
  }

  private async currentVaultFile(): Promise<DriveFile | null> {
    if (this.state.vaultFileId !== undefined) {
      try {
        return await this.drive.getFile(this.state.vaultFileId);
      } catch (err) {
        if (!(err instanceof DriveError) || err.kind !== 'not-found') throw err;
      }
    }
    return this.drive.findVault();
  }

  /** The sequence for this device's next upload. */
  private nextSequence(): number {
    return (this.state.lastSequence ?? 0) + 1;
  }

  private async markSynced(file: DriveFile, hash: string, sequence?: number): Promise<void> {
    // Never record sync state for a database this tab no longer owns.
    this.checkpoint();
    await this.update({
      vaultFileId: file.id,
      lastRevisionId: file.headRevisionId,
      lastSyncedHash: hash,
      lastSyncedAt: this.now().toISOString(),
      ...(sequence !== undefined ? { lastSequence: Math.max(sequence, this.state.lastSequence ?? 0) } : {}),
    });
    this.pending = false;
    this.setTransient(null);
  }

  private async upload(keys: VaultKeys, file: DriveFile, local: BackupData, hash: string): Promise<void> {
    const from = file.headRevisionId;
    const sequence = this.nextSequence();
    const sealed = await this.seal(keys, local, sequence);
    this.checkpoint();
    const updated = await this.drive.updateFile(file.id, sealed);
    this.checkpoint();
    await this.markSynced(updated, hash, sequence);
    await this.checkForRace(keys, updated, from, hash, local);
  }

  /** Best effort: detect another device's upload that landed between ours and the revision we started from. */
  private async checkForRace(keys: VaultKeys, file: DriveFile, from: string, hash: string, local: BackupData): Promise<void> {
    try {
      this.checkpoint();
      const revisions = await this.drive.listRevisions(file.id);
      const start = revisions.findIndex((r) => r.id === from);
      const ours = revisions.findIndex((r) => r.id === file.headRevisionId);
      if (start < 0 || ours <= start + 1) return;
      const crossed = revisions[ours - 1]!;
      const other = await openSnapshot(keys, await this.drive.downloadRevision(file.id, crossed.id));
      if ((await backupContentHash(other.backup)) === hash) return;
      this.conflict = {
        info: { kind: 'raced', otherSavedAt: other.createdAt, otherCounts: counts(other.backup), thisCounts: counts(local) },
        fileId: file.id,
        other,
        headRevisionId: file.headRevisionId,
        headHash: hash,
      };
      this.emit();
    } catch {
      // Revision history is a safety check, not part of the upload.
    }
  }

  /**
   * Resolve the open conflict. The side not chosen is saved as a conflict
   * copy first, then sync continues.
   */
  resolveConflict(keep: 'this-device' | 'other-device'): Promise<void> {
    const run = this.exclusive(async () => {
      await this.refreshToken();
      const conflict = this.conflict;
      if (conflict === null) return;
      const keys = this.requireVault();
      if (keep === 'this-device') {
        await this.saveConflictCopy(keys, conflict.other.backup, 'other-device');
      } else {
        await this.saveConflictCopy(keys, await this.source.exportSnapshot(), 'this-device');
        this.checkpoint();
        await this.source.restoreSnapshot(conflict.other.backup);
        this.onDataReplaced();
      }
      // Record what the cloud head holds now; the next sync uploads this
      // device's data if it differs from that. Never go below the other
      // device's sequence, or the next upload would look like an older copy.
      await this.update({
        vaultFileId: conflict.fileId,
        lastRevisionId: conflict.headRevisionId,
        lastSyncedHash: conflict.headHash,
        lastSequence: Math.max(this.state.lastSequence ?? 0, conflict.other.sequence),
      });
      this.conflict = null;
      this.emit();
    });
    return run.then(() => this.sync());
  }

  // ---------------------------------------------------------------- conflict copies

  private async seal(keys: VaultKeys, backup: BackupData, sequence: number): Promise<Uint8Array> {
    return sealSnapshot(keys, { kind: 'meridian-sync-snapshot', payloadVersion: 1, createdAt: this.now().toISOString(), sequence, backup });
  }

  private async saveConflictCopy(keys: VaultKeys, backup: BackupData, source: ConflictCopy['source']): Promise<void> {
    const savedAt = this.now().toISOString();
    const name = `${CONFLICT_FILE_PREFIX}${savedAt.replace(/[:.]/g, '-')}-${source}.msync`;
    const sealed = await this.seal(keys, backup, 0);
    this.checkpoint();
    await this.drive.createFile(name, sealed, { savedAt, source });
    const copies = await this.drive.listConflictCopies();
    const excess = copies.length - MAX_CONFLICT_COPIES;
    for (const copy of copies.slice(0, Math.max(0, excess))) {
      this.checkpoint();
      await this.drive.deleteFile(copy.id);
    }
  }

  /** Conflict copies, newest first. */
  listConflictCopies(): Promise<ConflictCopy[]> {
    return this.exclusive(async () => {
      await this.refreshToken();
      this.requireVault();
      const files = await this.drive.listConflictCopies();
      return files
        .map((file) => ({
          id: file.id,
          savedAt: file.appProperties?.savedAt ?? file.modifiedTime,
          source: file.appProperties?.source === 'other-device' ? 'other-device' as const : 'this-device' as const,
        }))
        .sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
    });
  }

  /**
   * Replace this device's data with a conflict copy; the data it replaces is
   * itself saved as a conflict copy. Resolves after local replacement and
   * invalidation; the follow-up sync runs in the background and reports status.
   */
  restoreConflictCopy(copyId: string): Promise<void> {
    const run = this.exclusive(async () => {
      await this.refreshToken();
      const keys = this.requireVault();
      const payload = await openSnapshot(keys, await this.drive.download(copyId));
      await this.saveConflictCopy(keys, await this.source.exportSnapshot(), 'this-device');
      this.checkpoint();
      await this.source.restoreSnapshot(payload.backup);
      this.onDataReplaced();
    });
    return run.then(() => {
      void this.sync().catch((err: unknown) => {
        // Normal network failures already report through syncOnce(). Queue or
        // storage failures must also report status, without failing the restore.
        if (!this.isAborted()) this.setTransient('error', err instanceof Error ? err.message : String(err));
      });
    });
  }

  deleteConflictCopy(copyId: string): Promise<void> {
    return this.exclusive(async () => {
      await this.refreshToken();
      await this.drive.deleteFile(copyId);
    });
  }
}
