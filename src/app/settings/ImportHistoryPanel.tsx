/**
 * Import history (roadmap Stage 13): every committed import batch — CSV, OFX,
 * QFX or QIF — with its source file, destination account, row count and exact
 * signed total, and a two-step undo that removes only the rows that batch
 * created (atomically, via the Store's batch-owned undo).
 */

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { Store } from '../../store';
import { Badge, Button, ErrorNote, MoneyText, ScrollRegion } from '../../components/ui';
import { listImportHistory, undoImport, type ImportHistoryItem } from '../transactions/import-commands';
import { useDataInvalidation, useDataRevision } from '../store/data-revision';

function importedOn(epochMs: number): string {
  // Wall-clock bookkeeping only: shown as the local date/time of the import.
  const date = new Date(epochMs);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export function ImportHistoryPanel({ store }: { readonly store: Store }): ReactElement {
  const revision = useDataRevision();
  const invalidate = useDataInvalidation();
  const [items, setItems] = useState<ImportHistoryItem[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Inline confirmation focus: Keep gets focus when it opens, the row's Undo
  // button gets it back on cancel, the section heading on a successful undo.
  const keepRef = useRef<HTMLButtonElement | null>(null);
  const undoRefs = useRef(new Map<string, HTMLButtonElement>());
  const returnFocusTo = useRef<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (confirming !== null) {
      keepRef.current?.focus();
    } else if (returnFocusTo.current !== null) {
      undoRefs.current.get(returnFocusTo.current)?.focus();
      returnFocusTo.current = null;
    }
  }, [confirming]);

  function cancelConfirm(id: string): void {
    returnFocusTo.current = id;
    setConfirming(null);
  }

  const load = useCallback(async () => {
    try { setItems(await listImportHistory(store)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); }
  }, [store]);

  useEffect(() => { void load(); }, [load, revision]);

  async function undo(item: ImportHistoryItem): Promise<void> {
    setBusy(true); setError(null); setMessage(null);
    try {
      await undoImport(store, item.batch.id);
      setConfirming(null);
      headingRef.current?.focus();
      setMessage(`Removed the ${item.batch.acceptedCount} transactions imported from ${item.batch.sourceName}.`);
      invalidate();
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section" aria-labelledby="import-history-title">
      <h2 id="import-history-title" ref={headingRef} tabIndex={-1}>Import history</h2>
      <p>Each import is one batch. Undoing a batch removes exactly the transactions it created and nothing else.</p>
      {error !== null && <ErrorNote title="The import could not be undone" detail={error} />}
      {message !== null && <p role="status">{message}</p>}
      {items === null ? (
        <p aria-busy="true">Loading import history…</p>
      ) : items.length === 0 ? (
        <p>No imports yet. Import a CSV, OFX, QFX or QIF file from the Transactions page.</p>
      ) : (
        <ScrollRegion className="settings-table-wrap" label="Import history table, scrolls sideways">
          <table className="settings-table">
            <caption className="settings-visually-hidden">Committed import batches, newest first</caption>
            <thead>
              <tr><th scope="col">File</th><th scope="col">Format</th><th scope="col">Account</th><th scope="col">Imported</th><th scope="col" className="num">Rows</th><th scope="col" className="num">Net total</th><th scope="col"><span className="settings-visually-hidden">Actions</span></th></tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.batch.id} data-testid={`import-batch-${item.batch.id}`}>
                  <th scope="row">{item.batch.sourceName}</th>
                  <td><Badge>{item.format}</Badge></td>
                  <td>{item.accountName}{item.accountArchived && <> <Badge>Archived</Badge></>}</td>
                  <td>{importedOn(item.batch.importedAt)}</td>
                  <td className="num">{item.batch.acceptedCount}</td>
                  <td className="num"><MoneyText value={item.total} sign="signed" /></td>
                  <td>
                    {confirming === item.batch.id ? (
                      <span className="settings-confirm">
                        <Button size="sm" variant="destructive" disabled={busy} onClick={() => void undo(item)}>
                          Remove {item.batch.acceptedCount} transactions
                        </Button>
                        <Button ref={keepRef} size="sm" variant="ghost" disabled={busy} onClick={() => cancelConfirm(item.batch.id)}>Keep</Button>
                      </span>
                    ) : (
                      <Button
                        ref={(node) => { if (node === null) undoRefs.current.delete(item.batch.id); else undoRefs.current.set(item.batch.id, node); }}
                        size="sm"
                        disabled={busy}
                        aria-label={`Undo import of ${item.batch.sourceName}`} onClick={() => setConfirming(item.batch.id)}>
                        Undo
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}
