/**
 * A transaction's own note and receipt photo (Meridian board: Add details and
 * Edit transaction).
 *
 * These are the user's words and picture about one ledger row. They never
 * change money, so they live beside the row rather than in it: the ledger's
 * facts stay exactly as they were, and a write of a transaction that does not
 * know about notes or photos can never clear one.
 */

import { InvalidAttachmentError } from './errors';

/** The picture types a receipt photo may be stored as. */
export const RECEIPT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ReceiptMime = (typeof RECEIPT_MIME_TYPES)[number];

/** Longest note, in characters. */
export const MAX_NOTE_LENGTH = 500;
/** Largest stored receipt photo, in bytes (the app shrinks photos well below this). */
export const MAX_RECEIPT_BYTES = 1024 * 1024;

export interface ReceiptPhoto {
  readonly mime: ReceiptMime;
  readonly data: Uint8Array;
}

export interface TransactionAttachment {
  readonly transactionId: string;
  /** Free text, trimmed, never empty when present. */
  readonly note?: string;
  readonly receipt?: ReceiptPhoto;
}

export interface CreateTransactionAttachmentInput {
  readonly transactionId: string;
  readonly note?: string | null;
  readonly receipt?: { readonly mime: string; readonly data: Uint8Array } | null;
}

export function isReceiptMime(value: unknown): value is ReceiptMime {
  return typeof value === 'string' && (RECEIPT_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * Validate and normalise a note and photo. A blank note is no note. Returns
 * `undefined` when there is nothing to keep (no note and no photo).
 */
export function createTransactionAttachment(input: CreateTransactionAttachmentInput): TransactionAttachment | undefined {
  if (typeof input.transactionId !== 'string' || input.transactionId.length === 0) {
    throw new InvalidAttachmentError('an attachment needs its transaction id');
  }
  let note: string | undefined;
  if (input.note !== undefined && input.note !== null) {
    if (typeof input.note !== 'string') throw new InvalidAttachmentError('a note must be text');
    const trimmed = input.note.trim();
    if ([...trimmed].length > MAX_NOTE_LENGTH) {
      throw new InvalidAttachmentError(`a note can be at most ${MAX_NOTE_LENGTH} characters`);
    }
    if (trimmed.length > 0) note = trimmed;
  }
  let receipt: ReceiptPhoto | undefined;
  if (input.receipt !== undefined && input.receipt !== null) {
    const { mime, data } = input.receipt;
    if (!isReceiptMime(mime)) throw new InvalidAttachmentError('a receipt photo must be a JPEG, PNG or WebP picture');
    if (!(data instanceof Uint8Array) || data.length === 0) throw new InvalidAttachmentError('a receipt photo cannot be empty');
    if (data.length > MAX_RECEIPT_BYTES) throw new InvalidAttachmentError('this receipt photo is too large to keep');
    receipt = { mime, data };
  }
  if (note === undefined && receipt === undefined) return undefined;
  return {
    transactionId: input.transactionId,
    ...(note !== undefined ? { note } : {}),
    ...(receipt !== undefined ? { receipt } : {}),
  };
}
