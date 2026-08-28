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
  constructor(message: string) {
    super('DATABASE_OPEN_FAILED', message);
  }
}

/** Raised when a migration fails; the database should be left openable at its prior version. */
export class MigrationError extends PersistenceError {
  constructor(message: string) {
    super('MIGRATION_FAILED', message);
  }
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
