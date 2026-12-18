import type { SqliteConnection } from './connection';
import { DatabaseTooNewError, MigrationError } from './errors';
import { SCHEMA_V1, SCHEMA_V2_ADDITIONS, SCHEMA_V3_ADDITIONS, SCHEMA_V4_ADDITIONS, SCHEMA_V5_ADDITIONS, SCHEMA_V6_ADDITIONS, SCHEMA_V7_ADDITIONS, SCHEMA_V8_ADDITIONS, SCHEMA_V9_ADDITIONS, SCHEMA_V10_ADDITIONS, SCHEMA_V11_ADDITIONS, SCHEMA_V12_ADDITIONS } from './schema';

/**
 * The latest schema version this build understands.
 */
export const SCHEMA_VERSION = 12;

/**
 * Migration failure rule (spike brief §12/§13):
 *
 * - Each migration runs inside its own transaction (BEGIN…COMMIT). `PRAGMA
 *   user_version` is only bumped *after* the migration's schema statements
 *   succeed, so a mid-migration failure rolls back and leaves the database at
 *   its prior, openable version — never half-migrated.
 * - On any failure the caller receives a {@link MigrationError}; the
 *   application should surface it and refuse to operate on an unversioned/
 *   partially-migrated DB, guiding the user to restore from backup.
 * - Because migrations here are additive and non-destructive of stored money,
 *   no pre-migration export is required for them; destructive/data-altering
 *   migrations (a future release) must require an explicit backup first.
 */

export type Migration = {
  readonly version: number;
  /** Statements to run to bring a DB at `version - 1` up to `version`. */
  readonly up: string;
};

export const MIGRATIONS: readonly Migration[] = [
  // V1: initial schema.
  { version: 1, up: SCHEMA_V1 },
  // V2: add optional provenance column to transactions.
  { version: 2, up: SCHEMA_V2_ADDITIONS },
  // V3: savings goals + goal contributions (Stage 3, additive).
  { version: 3, up: SCHEMA_V3_ADDITIONS },
  { version: 4, up: SCHEMA_V4_ADDITIONS },
  // V5: categories + categorization rules + categorization provenance (Stage 7).
  { version: 5, up: SCHEMA_V5_ADDITIONS },
  { version: 6, up: SCHEMA_V6_ADDITIONS },
  // V7: investment holdings + dated manual prices (Stage 15, additive).
  { version: 7, up: SCHEMA_V7_ADDITIONS },
  // V8: holding cost basis + asset class, planning scenarios/events (roadmap Stages 15/16, additive).
  { version: 8, up: SCHEMA_V8_ADDITIONS },
  // V9: per-category spending changes in plan scenarios (additive).
  { version: 9, up: SCHEMA_V9_ADDITIONS },
  // V10: repeating bills (issue 130, additive).
  { version: 10, up: SCHEMA_V10_ADDITIONS },
  // V11: a transaction's note and receipt photo (additive).
  { version: 11, up: SCHEMA_V11_ADDITIONS },
  // V12: money owed, with reminders (additive).
  { version: 12, up: SCHEMA_V12_ADDITIONS },
];

/**
 * Migrates `connection` to the latest schema version, if needed. Dies early if
 * the DB reports a version *newer* than this build understands (downgrade —
 * refuse rather than corrupt). Returns the version the DB ended at.
 */
export async function runMigrations(connection: SqliteConnection): Promise<number> {
  const current = await connection.userVersion();

  if (current > SCHEMA_VERSION) {
    throw new DatabaseTooNewError(
      `database schema version ${current} is newer than this build supports (${SCHEMA_VERSION}); ` +
        `refusing to open. Update the app before continuing.`,
    );
  }

  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;
    await connection.transaction(async (tx) => {
      try {
        await tx.exec(migration.up);
        await tx.setUserVersion(migration.version);
      } catch (err) {
        throw new MigrationError(
          `migration to schema version ${migration.version} failed: ${
            err instanceof Error ? err.message : String(err)
          }. The database remains at version ${current}.`,
        );
      }
    });
  }

  return SCHEMA_VERSION;
}
