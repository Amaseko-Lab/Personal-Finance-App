/**
 * The encrypted sync envelope: what Google Drive stores.
 *
 * Layout (all lengths in bytes):
 *
 *   magic "MRDNSYNC" (8) ‖ format (1) ‖ key check (16) ‖ nonce (12) ‖ AES-GCM ciphertext + tag
 *
 * - The plaintext is the gzip of a UTF-8 JSON {@link SnapshotPayload}.
 * - Keys are derived from the 32-byte vault key with HKDF-SHA-256, one per
 *   purpose: the AES-256-GCM key and a public key check. The key check lets a
 *   device say "that recovery code is for a different sync" without guessing
 *   from a failed decryption.
 * - The whole header (magic, format, key check, nonce) is the GCM associated
 *   data, so none of it can be altered without failing authentication.
 * - The nonce is 96 random bits per envelope. A vault produces a handful of
 *   envelopes a day, far below the random-nonce limit for one GCM key.
 * - Opening refuses an unknown format, a mismatched key, any tampering or
 *   truncation, and a decompressed payload over {@link MAX_PLAINTEXT_BYTES}.
 *   Nothing is returned until all checks pass.
 */

import type { BackupData } from '../store';

const MAGIC = new TextEncoder().encode('MRDNSYNC');
export const ENVELOPE_FORMAT = 1;
const KEY_CHECK_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + KEY_CHECK_BYTES + NONCE_BYTES;
const HKDF_SALT = new TextEncoder().encode('meridian-sync/v1');

/** Upper bound on a decompressed snapshot (far above any personal ledger). */
export const MAX_PLAINTEXT_BYTES = 256 * 1024 * 1024;

/** What one envelope carries. */
export interface SnapshotPayload {
  readonly kind: 'meridian-sync-snapshot';
  readonly payloadVersion: 1;
  /** ISO time the snapshot was sealed. */
  readonly createdAt: string;
  /**
   * Upload counter of the vault (each upload is one more than the highest
   * the uploading device has seen). Lets a device notice an older copy put
   * back in place of a newer one. 0 for conflict copies.
   */
  readonly sequence: number;
  readonly backup: BackupData;
}

export type EnvelopeErrorCode = 'not-an-envelope' | 'newer-format' | 'wrong-key' | 'damaged' | 'too-large';

export class EnvelopeError extends Error {
  readonly code: EnvelopeErrorCode;
  constructor(code: EnvelopeErrorCode, message: string) {
    super(message);
    this.name = 'EnvelopeError';
    this.code = code;
  }
}

/** The vault key's derived keys, imported once per session. */
export interface VaultKeys {
  readonly encryption: CryptoKey;
  readonly keyCheck: Uint8Array;
}

async function hkdf(key: Uint8Array, info: string, bits: number): Promise<ArrayBuffer> {
  const base = await crypto.subtle.importKey('raw', key as BufferSource, 'HKDF', false, ['deriveBits']);
  return crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: new TextEncoder().encode(info) },
    base,
    bits,
  );
}

export async function deriveVaultKeys(vaultKey: Uint8Array): Promise<VaultKeys> {
  if (vaultKey.length !== 32) throw new EnvelopeError('wrong-key', 'A vault key is 32 bytes.');
  const [encBits, checkBits] = await Promise.all([
    hkdf(vaultKey, 'meridian-sync/v1/snapshot-aes-256-gcm', 256),
    hkdf(vaultKey, 'meridian-sync/v1/key-check', KEY_CHECK_BYTES * 8),
  ]);
  const encryption = await crypto.subtle.importKey('raw', encBits, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return { encryption, keyCheck: new Uint8Array(checkBits) };
}

async function pipeThrough(bytes: Uint8Array, transform: GenericTransformStream, limit: number): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const stream = source.pipeThrough(transform as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new EnvelopeError('too-large', 'The synced data is larger than this app accepts.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Seal a snapshot for upload. */
export async function sealSnapshot(keys: VaultKeys, payload: SnapshotPayload): Promise<Uint8Array> {
  const json = new TextEncoder().encode(JSON.stringify(payload));
  if (json.length > MAX_PLAINTEXT_BYTES) throw new EnvelopeError('too-large', 'This data is too large to sync.');
  const compressed = await pipeThrough(json, new CompressionStream('gzip'), Number.MAX_SAFE_INTEGER);
  const header = new Uint8Array(HEADER_BYTES);
  header.set(MAGIC, 0);
  header[MAGIC.length] = ENVELOPE_FORMAT;
  header.set(keys.keyCheck, MAGIC.length + 1);
  header.set(crypto.getRandomValues(new Uint8Array(NONCE_BYTES)), MAGIC.length + 1 + KEY_CHECK_BYTES);
  const nonce = header.slice(HEADER_BYTES - NONCE_BYTES);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: header, tagLength: TAG_BYTES * 8 }, keys.encryption, compressed as BufferSource),
  );
  const out = new Uint8Array(HEADER_BYTES + ciphertext.length);
  out.set(header);
  out.set(ciphertext, HEADER_BYTES);
  return out;
}

/** Whether `bytes` starts like an envelope whose key check matches `keys`. */
export function envelopeKeyMatches(keys: VaultKeys, bytes: Uint8Array): boolean {
  if (bytes.length < HEADER_BYTES) return false;
  const check = bytes.subarray(MAGIC.length + 1, MAGIC.length + 1 + KEY_CHECK_BYTES);
  return check.every((byte, i) => byte === keys.keyCheck[i]);
}

/** Open and fully validate an envelope; throws {@link EnvelopeError}. */
export async function openSnapshot(keys: VaultKeys, bytes: Uint8Array): Promise<SnapshotPayload> {
  if (bytes.length < HEADER_BYTES || !MAGIC.every((byte, i) => bytes[i] === byte)) {
    throw new EnvelopeError('not-an-envelope', 'The synced file is not Meridian sync data.');
  }
  const format = bytes[MAGIC.length]!;
  if (format !== ENVELOPE_FORMAT) {
    throw new EnvelopeError(
      format > ENVELOPE_FORMAT ? 'newer-format' : 'not-an-envelope',
      format > ENVELOPE_FORMAT
        ? 'The synced data was saved by a newer version of Meridian. Update this app to keep syncing.'
        : 'The synced file has an unknown format.',
    );
  }
  if (!envelopeKeyMatches(keys, bytes)) {
    throw new EnvelopeError('wrong-key', 'This recovery code is for a different sync.');
  }
  if (bytes.length < HEADER_BYTES + TAG_BYTES) throw new EnvelopeError('damaged', 'The synced data is damaged or incomplete.');
  const header = bytes.slice(0, HEADER_BYTES);
  const nonce = header.slice(HEADER_BYTES - NONCE_BYTES);
  let compressed: Uint8Array;
  try {
    compressed = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: nonce, additionalData: header, tagLength: TAG_BYTES * 8 },
        keys.encryption,
        bytes.slice(HEADER_BYTES) as BufferSource,
      ),
    );
  } catch {
    throw new EnvelopeError('damaged', 'The synced data is damaged or was changed outside Meridian.');
  }
  let json: Uint8Array;
  try {
    json = await pipeThrough(compressed, new DecompressionStream('gzip'), MAX_PLAINTEXT_BYTES);
  } catch (err) {
    if (err instanceof EnvelopeError) throw err;
    throw new EnvelopeError('damaged', 'The synced data could not be unpacked.');
  }
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    throw new EnvelopeError('damaged', 'The synced data could not be read.');
  }
  if (
    typeof payload !== 'object' || payload === null ||
    (payload as { kind?: unknown }).kind !== 'meridian-sync-snapshot' ||
    (payload as { payloadVersion?: unknown }).payloadVersion !== 1 ||
    typeof (payload as { createdAt?: unknown }).createdAt !== 'string' ||
    !Number.isSafeInteger((payload as { sequence?: unknown }).sequence) ||
    (payload as { sequence: number }).sequence < 0 ||
    typeof (payload as { backup?: unknown }).backup !== 'object'
  ) {
    throw new EnvelopeError('damaged', 'The synced data has an unexpected shape.');
  }
  return payload as SnapshotPayload;
}
