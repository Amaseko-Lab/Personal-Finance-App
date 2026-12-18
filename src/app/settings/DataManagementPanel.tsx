/**
 * Stage 11 data-management panel — local data ownership.
 *
 * Backup export, validated restore, storage-durability status and a
 * non-destructive integrity check. It is a thin presentation over
 * {@link useDataManagement}: every async read/write, the restore gate and the
 * request-identity guarding live in the hook; this file only maps its state to
 * accessible UI.
 *
 * Deliberate UI properties:
 *
 *  - results are announced with `role="status"`, errors with `role="alert"`;
 *  - the destructive replace is never signalled by colour alone: it carries an
 *    explicit label, a typed confirmation and a two-part warning;
 *  - unknown/absent durability facts are reported plainly (never as danger),
 *    with a note that the app only repeats what the browser reports.
 */

import {
  useEffect,
  useRef,
  Fragment,
  type ChangeEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { DurabilityState, Store } from '../../store';
import {
  Badge,
  Button,
  Callout,
  Readout,
  ReadoutRow,
  ErrorNote,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
  InfoTip,
  useToast,
} from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import { formatByteSize } from './backup-summary';
import {
  RESTORE_CONFIRMATION_WORD,
  useDataManagement,
  type UseDataManagementOptions,
} from './useDataManagement';
import { formatDate } from '../format/dates';
import { useSync } from '../sync/SyncProvider';
import { StatusText } from './StatusText';
import { backupStatus } from './backup-status';
import './DataManagementPanel.css';

export interface DataManagementPanelProps {
  /** The bound Store this panel reads/writes through the data-management hook. */
  readonly store: Store;
  /** Download/clock injection (tests never trigger a real download). */
  readonly options?: UseDataManagementOptions;
}

/** Plain names for where the browser keeps the data. */
const BACKEND_LABEL: Readonly<Record<string, string>> = {
  opfs: 'Browser file storage',
  'opfs-sahpool': 'Browser file storage',
  file: 'File on this device',
  memory: 'Temporary memory (not saved)',
  unavailable: 'Unavailable',
};

/** Backup creation time as a calendar date (UTC, the same date as the file name). */
function createdLabel(created: string | null): string {
  if (created === null) return 'Not recorded';
  return /^\d{4}-\d{2}-\d{2}/.test(created) ? formatDate(created.slice(0, 10)) : created;
}

/** Clear, colour-independent labels for the durability classification. */
const DURABILITY_LABEL: Readonly<Record<DurabilityState, string>> = {
  durable: 'Durable',
  best_effort: 'Best effort — could be evicted',
  unavailable: 'Unavailable',
  unknown: 'Unknown',
};

const DURABILITY_TONE: Readonly<Record<DurabilityState, 'positive' | 'attention' | 'negative' | 'neutral'>> = {
  durable: 'positive',
  best_effort: 'attention',
  unavailable: 'negative',
  unknown: 'neutral',
};

/** Best-effort incognito signal — deliberately never a certainty. */
const PRIVATE_MODE_LABEL: Readonly<Record<'unknown' | 'likely' | 'unlikely', string>> = {
  unknown: 'Unknown',
  likely: 'Likely private mode',
  unlikely: 'Not in a private mode',
};

function persistentGrantedLabel(value: boolean | null): string {
  if (value === true) return 'Granted';
  if (value === false) return 'Not granted';
  return 'Not reported';
}

/** Render a byte count, or the honest "browser said nothing" fallback. */
function reportedSize(bytes: number | null): string {
  return formatByteSize(bytes) ?? 'Not reported by this browser';
}

/**
 * Focus the error summary when it appears (§7.9). The error notes are already
 * `role="alert"`, so a screen reader announces them; moving focus as well keeps a
 * keyboard user's next Tab inside the failure instead of stranding them after a
 * control that is now gone (e.g. the restore confirmation panel).
 */
function ErrorFocus({ children }: { readonly children: ReactNode }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div ref={ref} className="data-management__error-focus" tabIndex={-1}>
      {children}
    </div>
  );
}

export function DataManagementPanel({
  store,
  options,
}: DataManagementPanelProps): ReactElement {
  const data = useDataManagement(store, options);
  const phone = useIsPhone();
  const toast = useToast();

  // A phone reports these outcomes as toasts (issue 139); each effect fires once per outcome.
  useEffect(() => { if (phone && data.lastExport !== null) toast.show({ message: 'Backup downloaded.' }); }, [data.lastExport]);
  useEffect(() => { if (phone && data.restorePhase === 'success') toast.show({ message: 'Backup restored.' }); }, [data.restorePhase]);
  useEffect(() => {
    if (!phone) return;
    if (data.persistPhase === 'granted') toast.show({ message: 'Granted.' });
    if (data.persistPhase === 'denied') toast.show({ message: 'Not granted.' });
  }, [data.persistPhase]);

  const restoreFlowActive =
    data.restorePhase === 'reading' ||
    data.restorePhase === 'invalid' ||
    data.restorePhase === 'validated' ||
    data.restorePhase === 'failed';

  function onChooseFile(event: ChangeEvent<HTMLInputElement>): void {
    const input = event.currentTarget;
    const files = input.files;
    const file = files !== null && files.length > 0 ? (files[0] ?? null) : null;
    void data.selectFile(file);
    // Reset the native input so picking the same file again still fires change.
    input.value = '';
  }

  const { configured, status: syncStatus } = useSync();
  const backup = backupStatus(data.lastDownloadedAt, syncStatus?.phase ?? (configured ? null : 'off'));
  const restoredSize = data.lastExport !== null ? reportedSize(data.lastExport.bytes) : null;

  return (
    <section
      className={phone ? 'settings-section m-card data-management-panel settings-first' : 'settings-section m-card data-management-panel'}
      aria-labelledby="data-management-title"
    >
      <h2 id="data-management-title" {...(phone ? { className: 'meridian-visually-hidden' } : {})}>Your data</h2>
      {phone ? (
        <div className="meridian-with-info data-management__backup-row">
          <h3>Backup</h3>
          <p data-testid="backup-status"><StatusText {...backup} /></p>
          <InfoTip label="backup status">
            The app cannot tell whether the file was kept. Backups downloaded before this was tracked show as none until the next download.
          </InfoTip>
        </div>
      ) : (
        <ReadoutRow minWidth="16rem">
          <Readout
            label="Backup on this device"
            testId="backup-status"
            value={<StatusText {...backup} />}
            note="The app cannot tell whether the file was kept. Backups downloaded before this was tracked show as none until the next download."
          />
        </ReadoutRow>
      )}

      {/* ---- Backup: export -------------------------------------------- */}
      {!phone && <h3>Backup</h3>}
      <div className="data-management__export">
        {!phone && <p className="data-management__intro">
          Download a complete copy of every record you store here, then restore
          it later or on another device.
        </p>}
        <Button
          variant="secondary"
          disabled={data.exportPhase === 'exporting'}
          onClick={() => void data.exportBackup()}
        >
          {data.exportPhase === 'exporting' ? 'Preparing backup…' : 'Download backup'}
        </Button>
        {!phone && data.exportPhase === 'exported' && data.lastExport !== null && (
          <p className="data-management__status" role="status">
            Backup downloaded as <strong>{data.lastExport.filename}</strong>
            ({restoredSize}).
          </p>
        )}
        {data.exportPhase === 'failed' && data.exportError !== null && (
          <ErrorFocus>
            <ErrorNote
              title="That backup did not download"
              detail={data.exportError}
            />
          </ErrorFocus>
        )}
      </div>

      {/* ---- Backup: restore ------------------------------------------- */}
      <div className="data-management__restore">
        <p className="data-management__intro">
          {phone
            ? 'Replaces your current data with a backup file.'
            : 'Restoring replaces what you have now with the contents of a backup file. Every record in the file is checked before anything changes.'}
        </p>

        <div
          className="data-management__restore-picker"
          aria-busy={data.restorePhase === 'reading'}
        >
          <label className="data-management__file-label">
            Choose a backup file
            <input
              type="file"
              accept=".json,application/json"
              onChange={onChooseFile}
            />
          </label>
          {restoreFlowActive && (
            <Button variant="secondary" onClick={data.cancelRestore}>
              Cancel
            </Button>
          )}
        </div>

        {data.restorePhase === 'reading' && (
          <p className="data-management__status" role="status">Reading backup…</p>
        )}

        {data.restorePhase === 'validated' && data.summary !== null && (
          <>
            <Callout tone="negative" role="note">
              {phone ? (
                <p><strong>Replaces everything you have now with this backup.</strong></p>
              ) : (
                <p>
                  <strong>Restoring replaces everything.</strong> This restores your{' '}
                  <strong>entire dataset</strong>: everything currently stored — not
                  just the records that overlap with this file — will be replaced by
                  this backup's contents. Any collection this file does not carry
                  becomes empty.
                </p>
              )}
              {data.summary.absentCollections.length > 0 && (
                <p className="data-management__warning-absent">
                  {phone
                    ? `This backup has no ${joinHuman(data.summary.absentCollections)}; they will be empty.`
                    : `This backup does not include ${joinHuman(data.summary.absentCollections)} — those will be empty after the restore.`}
                </p>
              )}
              {data.summary.legacy && (
                <p className="data-management__warning-legacy">
                  {phone
                    ? 'Legacy format 1 backup: no categories, rules, goals or import history.'
                    : 'This is a legacy format 1 backup: it contains no categories, no categorization rules, no savings goals and no import history.'}
                </p>
              )}
            </Callout>

            <div className="data-management__summary">
              <h4>What is in this backup</h4>
              {(() => {
                const c = data.summary.counts;
                // [label, value, shown on a phone without opening Details]
                const rows: ReadonlyArray<readonly [string, ReactNode, boolean]> = [
                  ['Accounts', c.accounts, true],
                  ['Transactions', c.transactions, true],
                  ['Budget assignments', c.budgetAssignments, false],
                  ['Savings goals', c.goals, false],
                  ['Goal contributions', c.goalContributions, false],
                  ['Categories', c.categories, false],
                  ['Categorization rules', c.categorizationRules, false],
                  ['Category assignment history', c.categorizationProvenance, false],
                  ['Import batches', c.importBatches, false],
                  ['Import rows', c.importRows, false],
                  ['Investment holdings', c.holdings, false],
                  ['Holding prices', c.holdingPrices, false],
                  ['Planning scenarios', c.planScenarios, false],
                  ['Repeating bills', c.recurringItems, false],
                  ['Notes and receipt photos', c.attachments, false],
                  ['Money owed', c.owedItems, false],
                  ['Format version', data.summary.formatVersion, false],
                  ['Source schema version', data.summary.schemaVersion, false],
                  ['Currency', data.summary.currency, false],
                  ['Created', createdLabel(data.summary.created), true],
                ];
                const list = (shown: ReadonlyArray<readonly [string, ReactNode, boolean]>): ReactElement => (
                  <dl className="data-management__summary-list">
                    {shown.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
                  </dl>
                );
                return phone ? <>
                  {list(rows.filter((row) => row[2]))}
                  <details className="settings-details"><summary>Details</summary>{list(rows.filter((row) => !row[2]))}</details>
                </> : list(rows);
              })()}
            </div>

            <div className="data-management__confirm">
              {!phone && <p className="data-management__confirm-hint">
                Before you continue, you can download a copy of your current data.
              </p>}
              <Button
                variant="secondary"
                onClick={() => void data.exportBackup()}
              >
                Export current data first
              </Button>
              <TextField
                label="Type REPLACE to confirm"
                value={data.confirmation}
                onChange={(event) => data.setConfirmation(event.target.value)}
                {...(phone ? {} : { helper: `Type ${RESTORE_CONFIRMATION_WORD} exactly, then choose Replace my data.` })}
              />
              <Button
                variant="destructive"
                disabled={!data.canRestore}
                onClick={() => void data.confirmRestore()}
              >
                Replace my data
              </Button>
            </div>
          </>
        )}

        {(data.restorePhase === 'invalid' || data.restorePhase === 'failed') &&
          data.restoreError !== null && (
            <ErrorFocus>
              <ErrorNote
                title={
                  data.restorePhase === 'invalid'
                    ? 'That file could not be restored'
                    : 'That restore did not complete'
                }
                detail={
                  <>
                    {data.restoreError}
                    <br />
                    Nothing was changed — your current data is untouched.
                  </>
                }
              />
            </ErrorFocus>
          )}

        {data.restorePhase === 'restoring' && (
          <p className="data-management__status" role="status" aria-busy="true">
            {phone ? 'Restoring…' : 'Restoring your backup… Either the whole backup is restored or nothing changes.'}
          </p>
        )}

        {!phone && data.restorePhase === 'success' && (
          <p className="data-management__status" role="status">
            Backup restored. Every screen now shows the restored data.
          </p>
        )}
      </div>

      <StorageGroup phone={phone}>
      {/* ---- Storage durability ---------------------------------------- */}
      <h3>Storage durability</h3>
      <div className="data-management__durability" aria-busy={data.statusLoading}>
        {data.statusError !== null && (
          <ErrorFocus>
            <ErrorNote
              title="Storage status could not be read"
              detail={data.statusError}
            />
          </ErrorFocus>
        )}

        {data.status === null || data.statusLoading ? (
          <div className="data-management__loading" aria-hidden="true">
            <Skeleton width="100%" height={14} />
          </div>
        ) : (
          <>
            {(() => {
              const s = data.status;
              // [label, value, shown on a phone without opening Details]
              const rows: ReadonlyArray<readonly [string, ReactNode, boolean]> = [
                ['Storage backend', BACKEND_LABEL[s.backend] ?? s.backend, false],
                ['Durability', <Badge tone={DURABILITY_TONE[s.durability]}>{DURABILITY_LABEL[s.durability]}</Badge>, true],
                ['Persistent storage', persistentGrantedLabel(s.capability.persistentGranted), false],
                ['Usage', reportedSize(s.capability.usageBytes), true],
                ['Quota', reportedSize(s.capability.quotaBytes), false],
                ['Private-mode signal', PRIVATE_MODE_LABEL[s.privateModeRisk], false],
              ];
              const table = (shown: typeof rows): ReactElement => (
                <Table>
                  <THead>
                    <TR>
                      <TH>Property</TH>
                      <TH>Value</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {shown.map(([label, value]) => (
                      <TR key={label}>
                        <TD className="dm-durability-label">{label}</TD>
                        <TD className="dm-durability-value">{value}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              );
              return phone ? <>
                {table(rows.filter((row) => row[2]))}
                <details className="settings-details"><summary>Details</summary>{table(rows.filter((row) => !row[2]))}</details>
              </> : table(rows);
            })()}

            {phone ? (
              <div className="meridian-with-info">
                <InfoTip label="storage details">
                  These details come from your browser. “Not reported” or “Unknown”
                  means the browser did not say; it does not mean something is wrong.
                </InfoTip>
              </div>
            ) : (
              <p className="data-management__durability-note">
                These details come from your browser. “Not reported” or “Unknown”
                means the browser did not say; it does not mean something is wrong.
              </p>
            )}

            <div className="data-management__durability-actions">
              <Button
                variant="secondary"
                disabled={
                  !data.status.capability.persistRequestAvailable ||
                  data.persistPhase === 'requesting'
                }
                onClick={() => void data.requestPersistent()}
              >
                {data.persistPhase === 'requesting'
                  ? 'Requesting…'
                  : 'Request durable storage'}
              </Button>
              {!data.status.capability.persistRequestAvailable && (
                <p className="data-management__durability-hint">
                  {phone
                    ? 'Not supported in this browser.'
                    : 'This browser has no way to ask for persistent storage. Your data is still saved normally.'}
                </p>
              )}
            </div>

            {renderPersistResult(data.persistPhase, phone)}
          </>
        )}
      </div>

      {/* ---- Integrity -------------------------------------------------- */}
      <h3>Integrity</h3>
      <div
        className="data-management__integrity"
        aria-busy={data.integrityPhase === 'checking'}
      >
        {!phone && <p className="data-management__intro">
          Check your stored data for problems. Nothing is changed while it
          runs.
        </p>}
        <Button
          variant="secondary"
          disabled={data.integrityPhase === 'checking'}
          onClick={() => void data.runIntegrityCheck()}
        >
          {data.integrityPhase === 'checking' ? 'Checking…' : 'Run integrity check'}
        </Button>

        {data.integrityPhase === 'clean' && (
          <p className="data-management__status" role="status">
            No storage problems found.
          </p>
        )}

        {data.integrityPhase === 'problems' && data.integrityReport !== null && (
          <Callout tone="attention" role="status">
            <p>
              <strong>Storage problems found.</strong>
            </p>
            <p className="data-management__problems-report">{data.integrityReport}</p>
            <p>
              {phone
                ? 'Export a backup now, then restore it after a fresh start.'
                : 'If you want to protect against this, export a backup now and restore it after a fresh start. Restoring may help reorganise your data, but it is not guaranteed to repair every storage problem.'}
            </p>
          </Callout>
        )}

        {data.integrityPhase === 'failed' && data.integrityReport !== null && (
          <ErrorNote
            title="The integrity check could not run"
            detail={data.integrityReport}
          />
        )}
      </div>
      </StorageGroup>
    </section>
  );
}

/** A phone folds Storage and Integrity into one collapsed group. */
function StorageGroup({ phone, children }: { readonly phone: boolean; readonly children: ReactNode }): ReactElement {
  return phone
    ? <details className="settings-details"><summary>Storage and checks</summary>{children}</details>
    : <>{children}</>;
}

/** Render the outcome of an explicit durable-storage request (a phone shows granted/denied as toasts). */
function renderPersistResult(
  phase: 'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable' | 'failed',
  phone: boolean,
): ReactElement | null {
  if (phone && (phase === 'granted' || phase === 'denied')) return null;
  switch (phase) {
    case 'granted':
      return (
        <p className="data-management__status" role="status">
          Persistent storage granted. Your data is more likely to remain on this
          device between visits.
        </p>
      );
    case 'denied':
      return (
        <p className="data-management__status" role="status">
          Persistent storage was not granted. Your data remains stored as before.
        </p>
      );
    case 'unavailable':
      return (
        <p className="data-management__status" role="status">
          This browser could not respond to the persistent-storage request. Nothing
          is wrong with your data.
        </p>
      );
    case 'failed':
      return (
        <ErrorNote
          title="The durable-storage request failed"
          detail="The browser rejected the request. Your data is still stored as before."
        />
      );
    default:
      return null;
  }
}

/** Join a small list of human labels for sentence copy, e.g. "a, b and c". */
function joinHuman(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}