/**
 * Typed errors for the persistence layer (Stage 1F spike).
 *
 * Domain errors (money/ledger/budget) are authoritative and still thrown by the
 * domain modules. Persistence errors describe failures that happen *at the
 * storage boundary*: a Money value that cannot be represented, a migration that
 * failed, a corrupted or unopenable database, or a backup/restore problem.
 *
 * These live OUTSIDE the domain (never imported by `src/domain/**`), so the
 * domain stays pure and persistence-aware only through its repository seam.
 */
export abstract class PersistenceError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/**
 * Raised when a domain `Money.minorUnits` (a JS `bigint`) falls outside the
 * SQLite signed 64-bit `INTEGER` range and therefore cannot be stored in an
 * `INTEGER` column without loss. The adapter boundary rejects it (never
 * silently truncates), per FINANCIAL_ENGINE.md's persistence rule.
 */
export class MoneyOutOfRangeError extends PersistenceError {
  constructor(minorUnits: bigint) {
    super(
      'MONEY_OUT_OF_RANGE',
      `minor units ${minorUnits} fall outside the SQLite signed 64-bit INTEGER range and ` +
        `cannot be stored losslessly as an INTEGER. The MVP stores minor units as a 64-bit ` +
        `INTEGER and rejects out-of-range values at the adapter boundary.`,
    );
  }
}

/** Raised when a database cannot be opened (e.g. OPFS unavailable, corruption). */
export class DatabaseOpenError extends PersistenceError {
  constructor(message: string, code = 'DATABASE_OPEN_FAILED') {
    super(code, message);
  }
}

/** Stable code of {@link StorageUnavailableError}; match on it across module graphs. */
export const STORAGE_UNAVAILABLE_CODE = 'STORAGE_UNAVAILABLE';

/**
 * Raised when the browser/context lacks the private on-device storage APIs the
 * database requires (the origin-private file system with synchronous access
 * handles). A {@link DatabaseOpenError} with its own stable code, so callers
 * can tell "this browser cannot store your data" from "this database failed to
 * open". The application refuses to run rather than fall back to non-durable
 * storage.
 */
export class StorageUnavailableError extends DatabaseOpenError {
  constructor(message: string) {
    super(message, STORAGE_UNAVAILABLE_CODE);
  }
}

/** True for a {@link StorageUnavailableError} (by stable code, not identity). */
export function isStorageUnavailableError(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === STORAGE_UNAVAILABLE_CODE;
}

/** Stable code of {@link DatabaseInUseError}; match on it across module graphs. */
export const DATABASE_IN_USE_CODE = 'DATABASE_IN_USE';

/**
 * Why the database is not available to this tab:
 *  - `elsewhere`: another tab had it open when this one tried to open it;
 *  - `handed-over`: this tab had it, and gave it to another tab that asked;
 *  - `no-response`: this tab asked for it, and the tab holding it did not let go.
 */
export type DatabaseInUseReason = 'elsewhere' | 'handed-over' | 'no-response';

/**
 * Raised when the database is open in another tab of this browser. The
 * on-device database has exactly one writer at a time, so a second tab is
 * refused (never given a second handle) until the first one lets go. A
 * {@link DatabaseOpenError} with its own stable code, so callers can offer to
 * move the app to this tab instead of reporting a failure.
 */
export class DatabaseInUseError extends DatabaseOpenError {
  readonly reason: DatabaseInUseReason;
  constructor(reason: DatabaseInUseReason, message = `the database is open in another tab (${reason})`) {
    super(message, DATABASE_IN_USE_CODE);
    this.reason = reason;
  }
}

/** True for a {@link DatabaseInUseError} (by stable code, not identity). */
export function isDatabaseInUseError(error: unknown): error is DatabaseInUseError {
  return error instanceof Error && (error as { code?: unknown }).code === DATABASE_IN_USE_CODE;
}

/** Stable code of {@link DatabaseMissingError}; match on it across module graphs. */
export const DATABASE_MISSING_CODE = 'DATABASE_MISSING';

/**
 * Raised when this device recorded a database (after its first successful
 * open) but its files are now gone or empty. The app refuses to open rather
 * than create an empty database in its place; starting again empty is a
 * separate, deliberate choice (`createBrowserStore(name, { startFresh: true })`).
 */
export class DatabaseMissingError extends DatabaseOpenError {
  constructor(
    message = 'Meridian kept a database on this device, but its files are no longer there. ' +
      'It has not created a new, empty one in their place.',
  ) {
    super(message, DATABASE_MISSING_CODE);
  }
}

/** True for a {@link DatabaseMissingError} (by stable code, not identity). */
export function isDatabaseMissingError(error: unknown): error is DatabaseMissingError {
  return error instanceof Error && (error as { code?: unknown }).code === DATABASE_MISSING_CODE;
}

/** Stable code of {@link DatabaseUnreadableError}; match on it across module graphs. */
export const DATABASE_UNREADABLE_CODE = 'DATABASE_UNREADABLE';

/**
 * Raised when the database files could not be read: looking them up failed, or
 * the storage engine failed to open them after the check that no other tab
 * holds them. Not "in use", so never retried automatically; the files are left
 * exactly as they were. `filesPresent` says whether they were still there
 * afterwards (`null`: could not tell).
 */
export class DatabaseUnreadableError extends DatabaseOpenError {
  readonly filesPresent: boolean | null;
  constructor(filesPresent: boolean | null, message = databaseUnreadableMessage(filesPresent)) {
    super(message, DATABASE_UNREADABLE_CODE);
    this.filesPresent = filesPresent;
  }
}

function databaseUnreadableMessage(filesPresent: boolean | null): string {
  if (filesPresent === false) {
    return 'Meridian could not open its database files on this device, and they can no longer be found.';
  }
  return 'Meridian could not read its database files on this device. They have been left exactly as they were.';
}

/** True for a {@link DatabaseUnreadableError} (by stable code, not identity). */
export function isDatabaseUnreadableError(error: unknown): error is DatabaseUnreadableError {
  return error instanceof Error && (error as { code?: unknown }).code === DATABASE_UNREADABLE_CODE;
}

/** Raised when a migration fails; the database should be left openable at its prior version. */
export class MigrationError extends PersistenceError {
  constructor(message: string, code = 'MIGRATION_FAILED') {
    super(code, message);
  }
}

/** Stable code of {@link DatabaseTooNewError}; match on it across module graphs. */
export const DATABASE_TOO_NEW_CODE = 'DATABASE_TOO_NEW';

/**
 * Raised when the database was written by a newer version of the app than this
 * build. Refused rather than downgraded; the fix is to load the latest version
 * of the app, not to retry.
 */
export class DatabaseTooNewError extends MigrationError {
  constructor(message: string) {
    super(message, DATABASE_TOO_NEW_CODE);
  }
}

/** True for a {@link DatabaseTooNewError} (by stable code, not identity). */
export function isDatabaseTooNewError(error: unknown): error is DatabaseTooNewError {
  return error instanceof Error && (error as { code?: unknown }).code === DATABASE_TOO_NEW_CODE;
}

/** Raised when a backup payload is malformed, has an unsupported version, or fails to apply. */
export class BackupError extends PersistenceError {
  constructor(message: string) {
    super('BACKUP_INVALID', message);
  }
}

/** Raised when a relational-integrity / schema constraint is violated at write time. */
export class ConstraintError extends PersistenceError {
  constructor(message: string) {
    super('CONSTRAINT_VIOLATION', message);
  }
}

/** Raised when `PRAGMA integrity_check` reports corruption. */
export class IntegrityError extends PersistenceError {
  constructor(report: string) {
    super('INTEGRITY_FAILED', `database integrity check failed: ${report}`);
  }
}

/**
 * Raised when an update/delete targets a record that does not exist. The
 * production write semantics are explicit: an "update the existing record" API
 * must never silently no-op or invent a record; it reports the missing target.
 */
export class RecordNotFoundError extends PersistenceError {
  constructor(kind: string, id: string) {
    super('RECORD_NOT_FOUND', `${kind} '${id}' does not exist`);
  }
}

/**
 * Raised when a create/insert targets an id that already exists. The
 * production repository never guesses whether a call means insert or upsert;
 * an explicit-create on an existing id is a caller error.
 */
export class DuplicateRecordError extends PersistenceError {
  constructor(kind: string, id: string) {
    super('DUPLICATE_RECORD', `${kind} '${id}' already exists`);
  }
}

/**
 * Raised when a write would corrupt a linked transfer (both legs share one
 * `transferId` and must change or die together). The production API routes
 * transfer edits/deletes through dedicated atomic operations; a generic
 * single-transaction update that would strand a leg is rejected.
 */
export class TransferIntegrityError extends PersistenceError {
  constructor(message: string) {
    super('TRANSFER_INTEGRITY', message);
  }
}

/**
 * Raised when a split edit would leave children that do not reconcile to the
 * parent, or otherwise violate the split parent/children invariant.
 */
export class SplitIntegrityError extends PersistenceError {
  constructor(message: string) {
    super('SPLIT_INTEGRITY', message);
  }
}

/**
 * Raised when a store operation is invoked in a lifecycle state that cannot
 * support it (e.g. using a closed store, or opening twice), or when the
 * environment cannot host the requested backend.
 */
export class InvalidStoreStateError extends PersistenceError {
  constructor(message: string) {
    super('INVALID_STORE_STATE', message);
  }
}

/**
 * Raised when a stored row cannot be mapped back to a domain value (an enum
 * outside its set, a malformed date/month, a currency code that fails
 * validation, a Money value that cannot be reconstructed). Persisted values
 * are never trusted merely because the app wrote them — the row mapper fails
 * loudly rather than constructing an invalid domain object.
 */
export class InvalidStoredValueError extends PersistenceError {
  constructor(message: string) {
    super('INVALID_STORED_VALUE', message);
  }
}

/**
 * Raised when a worker-transported persistence error does not map onto a more
 * specific subclass. It remains a structured {@link PersistenceError} with a
 * stable `code` the application can switch on — never a bare `Error.message`.
 */
export class StorageBackendError extends PersistenceError {
  constructor(code: string, message: string) {
    super(code, message);
  }
}

/**
 * Raised when the persistence boundary receives invalid caller input (e.g. a
 * malformed op argument from the WorkerSqliteConnection transport layer).
 */
export class InvalidInputError extends PersistenceError {
  constructor(message: string) {
    super('INVALID_INPUT', message);
  }
}

/**
 * Raised when deleted ledger records cannot be put back exactly as they were:
 * an id or import identity is in use again, the account is gone or archived,
 * or the import batch was undone. A restore is all-or-nothing, so nothing was
 * written; the message is plain language a person can act on.
 */
export class RestoreConflictError extends PersistenceError {
  constructor(message: string) {
    super('RESTORE_CONFLICT', message);
  }
}
