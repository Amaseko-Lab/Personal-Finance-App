/**
 * Renderer-neutral description of a validated backup payload.
 *
 * Pure composition only: this module reads the already-validated
 * {@link BackupData} shape and reports what it *contains*. It never re-validates,
 * never re-serializes and performs no money arithmetic — every count is an array
 * length and every field is echoed from the payload.
 *
 * `absentCollections` is the honest part of the restore warning: a payload that
 * does not carry a collection (every legacy format 1 payload, and any format 2
 * payload written before that collection existed) restores that collection
 * **empty**, because restore is a complete-dataset REPLACE.
 */

import type { BackupData } from '../../store';

/** The only format version that predates every optional collection. */
export const LEGACY_FORMAT_VERSION = 1;

export interface BackupSummaryCounts {
  readonly accounts: number;
  readonly transactions: number;
  readonly budgetAssignments: number;
  readonly goals: number;
  readonly goalContributions: number;
  readonly categories: number;
  readonly categorizationRules: number;
  readonly categorizationProvenance: number;
  readonly importBatches: number;
  readonly importRows: number;
  readonly holdings: number;
  readonly holdingPrices: number;
  readonly planScenarios: number;
  readonly recurringItems: number;
  readonly attachments: number;
  readonly owedItems: number;
}

export interface BackupSummary {
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly currency: string;
  /** The payload's own `created` timestamp, or `null` when it carries none. */
  readonly created: string | null;
  /** True for a legacy format 1 payload (no categories, rules, goals, import history or holdings). */
  readonly legacy: boolean;
  readonly counts: BackupSummaryCounts;
  /** Human labels of the optional collections this payload does not carry at all. */
  readonly absentCollections: readonly string[];
}

const OPTIONAL_COLLECTIONS: readonly { readonly key: keyof BackupData; readonly label: string }[] = [
  { key: 'goals', label: 'savings goals' },
  { key: 'goalContributions', label: 'goal contributions' },
  { key: 'importBatches', label: 'import history' },
  { key: 'importRows', label: 'import provenance' },
  { key: 'categories', label: 'categories' },
  { key: 'categorizationRules', label: 'categorization rules' },
  { key: 'categorizationProvenance', label: 'categorization provenance' },
  { key: 'holdings', label: 'investment holdings' },
  { key: 'holdingPrices', label: 'holding prices' },
  { key: 'planScenarios', label: 'planning scenarios' },
  { key: 'recurringItems', label: 'repeating bills' },
  { key: 'attachments', label: 'notes and receipt photos' },
  { key: 'owedItems', label: 'money owed' },
];

/**
 * The deterministic download filename for an export taken at `createdIso`.
 * Derived from the same timestamp written into the payload, so the file name and
 * the file contents agree.
 */
export function backupFilename(createdIso: string): string {
  return `meridian-backup-${createdIso.slice(0, 10)}.json`;
}

/** Describe a validated payload for the restore summary. */
export function describeBackup(backup: BackupData): BackupSummary {
  const absent = OPTIONAL_COLLECTIONS.filter((entry) => backup[entry.key] === undefined).map(
    (entry) => entry.label,
  );
  return {
    formatVersion: backup.formatVersion,
    schemaVersion: backup.schemaVersion,
    currency: backup.currency,
    created: backup.created ?? null,
    legacy: backup.formatVersion === LEGACY_FORMAT_VERSION,
    counts: {
      accounts: backup.accounts.length,
      transactions: backup.transactions.length,
      budgetAssignments: backup.budgetAssignments.length,
      goals: backup.goals?.length ?? 0,
      goalContributions: backup.goalContributions?.length ?? 0,
      categories: backup.categories?.length ?? 0,
      categorizationRules: backup.categorizationRules?.length ?? 0,
      categorizationProvenance: backup.categorizationProvenance?.length ?? 0,
      importBatches: backup.importBatches?.length ?? 0,
      importRows: backup.importRows?.length ?? 0,
      holdings: backup.holdings?.length ?? 0,
      holdingPrices: backup.holdingPrices?.length ?? 0,
      planScenarios: backup.planScenarios?.length ?? 0,
      recurringItems: backup.recurringItems?.length ?? 0,
      attachments: backup.attachments?.length ?? 0,
      owedItems: backup.owedItems?.length ?? 0,
    },
    absentCollections: absent,
  };
}

/**
 * Format a byte count for display, or `null` when the browser did not report one.
 * Deliberately an app-layer display formatter: the capability layer reports raw
 * numbers (`null` = unknown) and this never invents a value for `null`.
 */
export function formatByteSize(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'] as const;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]!}`;
}