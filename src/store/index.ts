/**
 * Public surface of the production Store.
 *
 * This is the only module application code should import for persistence. It
 * exposes the {@link Store} boundary plus two facts factories:
 *
 *  - `createMemoryStore()` — a Node in-memory SQLite store (deterministic tests,
 *    explicit demo mode). No OPFS, no worker, no browser.
 *  - `createBrowserStore()` — the OPFS-backed store in a dedicated Web Worker,
 *    using the official `@sqlite.org/sqlite-wasm` on the `opfs-sahpool` VFS.
 *
 * Nothing about SQL, table names, OPFS, workers, or WASM leaks past this
 * surface. Low-level connections in `src/persistence` and the developer
 * diagnostic harness in `src/spike` are not part of this API.
 */

export type { Store } from './store';
export { createStore } from './store';
export { SCHEMA_VERSION } from '../persistence/migrations';

export { createMemoryStore, createBrowserStore, OPFS_UNAVAILABLE_MESSAGE, type BrowserStoreOptions } from './factory';

export type {
  AccountRepository,
  TransactionRepository,
  BudgetAssignmentRepository,
  GoalRepository,
  GoalContributionRepository,
  CategoryRepository,
  CategorizationRuleRepository,
  CategorizationProvenanceRepository,
  HoldingRepository,
  HoldingPriceRepository,
  TransactionFilter,
  PersistedTransactionMeta,
  DeletionSelection,
  DeletionSnapshot,
  DeletedEntry,
} from './repositories';
export type { ImportBatch, ImportProvenance, ImportCommitInput, ImportBatchRepository } from './import-repository';
export type { PlanScenarioRepository } from './plan-repository';
export type { RecurringItemRepository } from './recurring-repository';
export type { AttachmentSummary, TransactionAttachmentRepository } from './attachment-repository';
export type { OwedItemRepository } from './owed-repository';

export {
  BACKUP_FORMAT_VERSION,
  validateBackup,
  exportBackup,
  exportBackupJSON,
  restoreBackup,
  restoreBackupJSON,
  type BackupData,
  type BackupTransaction,
  type BackupAssignment,
  type BackupGoal,
  type BackupGoalContribution,
  type BackupMoney,
  type BackupCategory,
  type BackupCategorizationRule,
  type BackupCategorizationProvenance,
  type BackupHolding,
  type BackupHoldingPrice,
  type BackupPlanScenario,
  type BackupPlanEvent,
  type BackupRecurringItem,
  type BackupAttachment,
  SUPPORTED_BACKUP_FORMAT_VERSIONS,
} from './backup';

export type {
  StorageBackend,
  StorageCapability,
  StorageStatus,
  DurabilityState,
} from './capability';
export { requestPersistentStorage } from './capability';

export {
  PersistenceError,
  MoneyOutOfRangeError,
  DatabaseOpenError,
  DatabaseInUseError,
  isDatabaseInUseError,
  type DatabaseInUseReason,
  StorageUnavailableError,
  isStorageUnavailableError,
  DatabaseMissingError,
  isDatabaseMissingError,
  DatabaseUnreadableError,
  isDatabaseUnreadableError,
  MigrationError,
  DatabaseTooNewError,
  isDatabaseTooNewError,
  BackupError,
  ConstraintError as ConstraintViolationError,
  IntegrityError,
  RecordNotFoundError,
  DuplicateRecordError,
  TransferIntegrityError,
  SplitIntegrityError,
  InvalidStoreStateError,
  InvalidStoredValueError,
  InvalidInputError,
  StorageBackendError,
  RestoreConflictError,
} from '../persistence/errors';
export { assertStorableMinorUnits, INT64_MIN, INT64_MAX } from '../persistence/int64';
