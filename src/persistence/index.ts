/**
 * Persistence spike (Stage 1F) — public surface.
 *
 * Kept deliberately small. The repository seam (ARCHITECTURE/DATABASE) is the
 * only place persistence touches the domain; nothing here is imported by
 * `src/domain/**`. Browser/OPFS-specific code lives under `browser/` and is
 * not part of this barrel (it is only wired by the dev harness + Playwright).
 */
export type { SqliteConnection, SqlValue, SqlRow } from './connection';
export type {
  AccountRepository,
  TransactionRepository,
  BudgetAssignmentRepository,
  PersistenceStore,
  PersistedTransactionMeta,
} from './sqlite-repos';
export {
  SqlitePersistenceStore,
} from './sqlite-repos';
export { openPersistence } from './open';
export { runMigrations, SCHEMA_VERSION } from './migrations';
export {
  exportBackup,
  exportBackupJSON,
  restoreBackup,
  restoreBackupJSON,
  BACKUP_FORMAT_VERSION,
  type BackupData,
  type BackupTransaction,
  type BackupAssignment,
} from './backup';
export { openNodeConnection } from './node/open-node';
export { assertStorableMinorUnits, INT64_MIN, INT64_MAX } from './int64';
export {
  PersistenceError,
  MoneyOutOfRangeError,
  DatabaseOpenError,
  MigrationError,
  BackupError,
  ConstraintError as ConstraintViolationError,
  IntegrityError,
} from './errors';
