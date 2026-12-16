/**
 * Add receipt photo (Meridian board, Add details): a button that opens the
 * phone's camera or photo picker, then a thumbnail with Change and Remove.
 *
 * The picture is shrunk and re-saved as JPEG on this device before it is kept,
 * so it stays small in backups and carries no location data.
 */

import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { Camera, RefreshCw, Trash2 } from 'lucide-react';
import type { ReceiptPhoto } from '../../domain/ledger';
import { ReceiptFileError, receiptPhotoUrl, shrinkReceiptPhoto } from '../../receipts';
import './ReceiptPhotoField.css';

export interface ReceiptPhotoFieldProps {
  readonly value: ReceiptPhoto | null;
  readonly onChange: (photo: ReceiptPhoto | null) => void;
  readonly disabled?: boolean;
}

/** A short-lived address for showing a stored photo; freed when the photo changes or the view closes. */
export function useReceiptPhotoUrl(photo: ReceiptPhoto | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (photo === null || photo === undefined) { setUrl(null); return undefined; }
    const next = receiptPhotoUrl(photo);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo]);
  return url;
}

export function ReceiptPhotoField({ value, onChange, disabled = false }: ReceiptPhotoFieldProps): ReactElement {
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = useReceiptPhotoUrl(value);

  async function choose(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.currentTarget.files?.[0];
    // Clear the input so choosing the same picture again still fires.
    event.currentTarget.value = '';
    if (file === undefined) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await shrinkReceiptPhoto(file));
    } catch (err) {
      setError(err instanceof ReceiptFileError ? err.message : 'This photo could not be added. Try another one.');
    } finally {
      setBusy(false);
    }
  }

  const off = disabled || busy;
  const pick = (): void => inputRef.current?.click();

  return (
    <div className="receipt-photo">
      <input ref={inputRef} id={inputId} className="receipt-photo__input" type="file" accept="image/*" tabIndex={-1}
        aria-hidden="true" disabled={off} data-testid="receipt-photo-input" onChange={(e) => void choose(e)} />
      {value === null ? (
        <button type="button" className="receipt-photo__add m-press" disabled={off} onClick={pick}
          aria-describedby={error !== null ? errorId : undefined}>
          <Camera size={20} aria-hidden={true} />
          <span>{busy ? 'Preparing photo…' : 'Add receipt photo'}</span>
        </button>
      ) : (
        <div className="receipt-photo__chosen">
          {url !== null && <img className="receipt-photo__thumb" src={url} alt="Receipt photo" />}
          <div className="receipt-photo__actions">
            <button type="button" className="receipt-photo__action m-press" disabled={off} onClick={pick}>
              <RefreshCw size={18} aria-hidden={true} />{busy ? 'Preparing…' : 'Change photo'}
            </button>
            <button type="button" className="receipt-photo__action receipt-photo__action--remove m-press" disabled={off}
              onClick={() => { setError(null); onChange(null); }}>
              <Trash2 size={18} aria-hidden={true} />Remove photo
            </button>
          </div>
        </div>
      )}
      {error !== null && <p id={errorId} className="receipt-photo__error" role="alert">{error}</p>}
    </div>
  );
}
