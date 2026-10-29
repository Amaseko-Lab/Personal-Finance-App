/**
 * Stage 11 data-management hook — the single owner of every async read and
 * write for the Settings data-ownership section.
 *
 * Responsibilities, in the order the user meets them:
 *
 *  1. **Export** — one `store.backup.export()` + the injectable download;
 *  2. **Restore** — file text → parse → `validate` (before anything can be
 *     written) → a described summary → an explicit typed confirmation → the
 *     atomic REPLACE restore → **application-wide invalidation** so every
 *     mounted fact-reading surface re-reads the Store;
 *  3. **Durability** — one `store.status()` read for this screen, plus an
 *     explicit, user-initiated persist request (never called on load);
 *  4. **Integrity** — an explicit, non-destructive `store.integrity()` check.
 *
 * Deliberate properties:
 *
 *  - the restore **gate** is enforced here, not in the JSX: `confirmRestore()`
 *    returns without calling the Store unless a payload validated *and* the typed
 *    confirmation is satisfied;
 *  - a **request-identity guard** protects every async read (status, file read),
 *    so a slower earlier response can never overwrite a newer one;
 *  - a busy state blocks repeat writes, so a double click cannot restore twice;
 *  - nothing calls `requestPersistentStorage()` automatically.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BackupData, StorageStatus, Store } from '../../store';
import { useDataInvalidation } from '../store/data-revision';
import { describeBackup, type BackupSummary } from './backup-summary';
import {
  errorText,
  exportBackupForDownload,
  readValidatedBackup,
  restoreValidatedBackup,
  type ExportResult,
} from './data-commands';
import { downloadTextFile, type DownloadAction } from './download';
import { readLastDownloadedAt, recordBackupDownloaded } from './backup-status';
import { assertFileSize, MAX_BACKUP_FILE_BYTES } from '../../import/limits';

/** The exact word the user must type to confirm a destructive restore. */
export const RESTORE_CONFIRMATION_WORD = 'REPLACE';

export type ExportPhase = 'idle' | 'exporting' | 'exported' | 'failed';

export type RestorePhase =
  | 'idle'
  | 'reading'
  | 'invalid'
  | 'validated'
  | 'restoring'
  | 'success'
  | 'failed';

export type PersistRequestPhase =
  | 'idle'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'unavailable'
  | 'failed';

export type IntegrityPhase = 'idle' | 'checking' | 'clean' | 'problems' | 'failed';

export interface DataManagementData {
  // --- Export ---------------------------------------------------------------
  readonly exportPhase: ExportPhase;
  readonly exportError: string | null;
  readonly lastExport: ExportResult | null;
  /** ISO time of the last successful download on this device (null if none recorded). */
  readonly lastDownloadedAt: string | null;
  /** Export the complete dataset and download it (also the "export first" action). */
  readonly exportBackup: () => Promise<void>;

  // --- Restore --------------------------------------------------------------
  readonly restorePhase: RestorePhase;
  readonly restoreError: string | null;
  /** The description of the validated payload; `null` until one validates. */
  readonly summary: BackupSummary | null;
  readonly confirmation: string;
  readonly setConfirmation: (value: string) => void;
  /** True once the typed confirmation exactly matches the required word. */
  readonly confirmationSatisfied: boolean;
  /** True only when a validated payload and the typed confirmation are both present. */
  readonly canRestore: boolean;
  /** Read + validate a selected file. Never writes. */
  readonly selectFile: (file: File | null) => Promise<void>;
  /** Abandon the restore flow, clearing any validated payload. */
  readonly cancelRestore: () => void;
  /** Perform the atomic REPLACE restore. No-ops unless {@link canRestore}. */
  readonly confirmRestore: () => Promise<void>;

  // --- Durability -----------------------------------------------------------
  readonly status: StorageStatus | null;
  readonly statusError: string | null;
  readonly statusLoading: boolean;
  readonly reloadStatus: () => Promise<void>;
  readonly persistPhase: PersistRequestPhase;
  readonly requestPersistent: () => Promise<void>;

  // --- Integrity ------------------------------------------------------------
  readonly integrityPhase: IntegrityPhase;
  readonly integrityReport: string | null;
  readonly runIntegrityCheck: () => Promise<void>;
}

export interface UseDataManagementOptions {
  /** Download boundary (injectable so tests never trigger a real download). */
  readonly download?: DownloadAction;
  /** Clock (injectable so the deterministic filename is testable). */
  readonly now?: () => Date;
}

export function useDataManagement(
  store: Store,
  options: UseDataManagementOptions = {},
): DataManagementData {
  const invalidate = useDataInvalidation();
  const download = options.download ?? downloadTextFile;
  const now = options.now ?? defaultNow;

  const [exportPhase, setExportPhase] = useState<ExportPhase>('idle');
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<ExportResult | null>(null);
  const [lastDownloadedAt, setLastDownloadedAt] = useState<string | null>(readLastDownloadedAt);

  const [restorePhase, setRestorePhase] = useState<RestorePhase>('idle');
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [summary, setSummary] = useState<BackupSummary | null>(null);
  const [confirmation, setConfirmation] = useState('');

  const [status, setStatus] = useState<StorageStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [persistPhase, setPersistPhase] = useState<PersistRequestPhase>('idle');

  const [integrityPhase, setIntegrityPhase] = useState<IntegrityPhase>('idle');
  const [integrityReport, setIntegrityReport] = useState<string | null>(null);

  /** The validated payload. Held in a ref: it is the exact object handed to the Store. */
  const validated = useRef<BackupData | null>(null);
  /** Request identity for file reads, so a stale read cannot win. */
  const readId = useRef(0);
  /** Request identity for status reads. */
  const statusId = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const loadStatus = useCallback(async (): Promise<void> => {
    const current = statusId.current + 1;
    statusId.current = current;
    setStatusLoading(true);
    try {
      const next = await store.status();
      if (!mounted.current || current !== statusId.current) return;
      setStatus(next);
      setStatusError(null);
    } catch (caught) {
      if (!mounted.current || current !== statusId.current) return;
      setStatus(null);
      setStatusError(errorText(caught));
    } finally {
      if (mounted.current && current === statusId.current) setStatusLoading(false);
    }
  }, [store]);

  useEffect(() => {
    // One status read for this screen only. The shell deliberately does not read
    // it, so no second heavy Store query is issued for one page load.
    void loadStatus();
  }, [loadStatus]);

  const exportBackup = useCallback(async (): Promise<void> => {
    setExportPhase('exporting');
    setExportError(null);
    try {
      const result = await exportBackupForDownload(store, { download, now });
      // Only a finished download counts, even if the person left this page meanwhile; restore and import never reach this line.
      const downloadedAt = recordBackupDownloaded(now());
      if (!mounted.current) return;
      setLastExport(result);
      setLastDownloadedAt(downloadedAt);
      setExportPhase('exported');
    } catch (caught) {
      if (!mounted.current) return;
      setExportError(errorText(caught));
      setExportPhase('failed');
    }
  }, [store, download, now]);

  const selectFile = useCallback(
    async (file: File | null): Promise<void> => {
      const current = readId.current + 1;
      readId.current = current;
      validated.current = null;
      setConfirmation('');
      setSummary(null);
      setRestoreError(null);
      if (file === null) {
        setRestorePhase('idle');
        return;
      }
      setRestorePhase('reading');
      try {
        assertFileSize(file, MAX_BACKUP_FILE_BYTES, 'This does not look like a Meridian backup.');
        const text = await file.text();
        if (!mounted.current || current !== readId.current) return;
        const backup = readValidatedBackup(store, text);
        if (!mounted.current || current !== readId.current) return;
        validated.current = backup;
        setSummary(describeBackup(backup));
        setRestorePhase('validated');
      } catch (caught) {
        if (!mounted.current || current !== readId.current) return;
        setRestoreError(errorText(caught));
        setRestorePhase('invalid');
      }
    },
    [store],
  );

  const cancelRestore = useCallback((): void => {
    // Bump the read identity so an in-flight read cannot resurrect the flow.
    readId.current += 1;
    validated.current = null;
    setConfirmation('');
    setSummary(null);
    setRestoreError(null);
    setRestorePhase('idle');
  }, []);

  const confirmationSatisfied = confirmation.trim() === RESTORE_CONFIRMATION_WORD;
  const canRestore =
    restorePhase === 'validated' && validated.current !== null && confirmationSatisfied;

  const confirmRestore = useCallback(async (): Promise<void> => {
    const backup = validated.current;
    // The gate: no validated payload, no satisfied confirmation, no write.
    if (restorePhase !== 'validated' || backup === null || !confirmationSatisfied) return;
    setRestorePhase('restoring');
    setRestoreError(null);
    try {
      await restoreValidatedBackup(store, backup);
      if (!mounted.current) return;
      validated.current = null;
      setConfirmation('');
      setSummary(null);
      setRestorePhase('success');
      // Every mounted fact-reading surface re-reads the Store. This is the
      // acceptance requirement, not polish: the restore replaced the live data.
      invalidate();
    } catch (caught) {
      if (!mounted.current) return;
      setRestoreError(errorText(caught));
      setRestorePhase('failed');
    }
  }, [store, restorePhase, confirmationSatisfied, invalidate]);

  const requestPersistent = useCallback(async (): Promise<void> => {
    setPersistPhase('requesting');
    try {
      const granted = await store.requestPersistentStorage();
      if (!mounted.current) return;
      setPersistPhase(granted === null ? 'unavailable' : granted ? 'granted' : 'denied');
      await loadStatus();
    } catch {
      if (!mounted.current) return;
      setPersistPhase('failed');
    }
  }, [store, loadStatus]);

  const runIntegrityCheck = useCallback(async (): Promise<void> => {
    setIntegrityPhase('checking');
    setIntegrityReport(null);
    try {
      const report = await store.integrity();
      if (!mounted.current) return;
      if (report.trim().length === 0) {
        setIntegrityPhase('clean');
      } else {
        setIntegrityReport(report);
        setIntegrityPhase('problems');
      }
    } catch (caught) {
      if (!mounted.current) return;
      setIntegrityReport(errorText(caught));
      setIntegrityPhase('failed');
    }
  }, [store]);

  return {
    exportPhase,
    exportError,
    lastExport,
    lastDownloadedAt,
    exportBackup,
    restorePhase,
    restoreError,
    summary,
    confirmation,
    setConfirmation,
    confirmationSatisfied,
    canRestore,
    selectFile,
    cancelRestore,
    confirmRestore,
    status,
    statusError,
    statusLoading,
    reloadStatus: loadStatus,
    persistPhase,
    requestPersistent,
    integrityPhase,
    integrityReport,
    runIntegrityCheck,
  };
}

function defaultNow(): Date {
  return new Date();
}