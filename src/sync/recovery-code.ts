/**
 * The sync recovery code: the 32-byte vault key as text a person can print,
 * type or scan.
 *
 * Encoding: Crockford base32 of `key ‖ checksum`, where the checksum is the
 * first two bytes of SHA-256("meridian-sync/v1/code" ‖ key). The checksum
 * catches a mistyped code before any network or decryption work. Crockford's
 * alphabet has no I, L, O or U; on input those common confusions are mapped
 * (I/L → 1, O → 0), case is ignored and spaces and dashes are skipped.
 *
 * The QR payload is the same code with a fixed prefix, using only characters
 * of the QR alphanumeric mode.
 */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const KEY_BYTES = 32;
const CHECKSUM_BYTES = 2;
const CHECKSUM_LABEL = new TextEncoder().encode('meridian-sync/v1/code');
const GROUP = 5;

/** Prefix of the text inside the "add a device" QR code. */
export const QR_PREFIX = 'MERIDIAN-SYNC1:';

export class RecoveryCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecoveryCodeError';
  }
}

/** A fresh random vault key. */
export function generateVaultKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(KEY_BYTES));
}

async function checksum(key: Uint8Array): Promise<Uint8Array> {
  const input = new Uint8Array(CHECKSUM_LABEL.length + key.length);
  input.set(CHECKSUM_LABEL);
  input.set(key, CHECKSUM_LABEL.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return digest.slice(0, CHECKSUM_BYTES);
}

function base32Encode(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string, byteLength: number): Uint8Array {
  const out = new Uint8Array(byteLength);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw new RecoveryCodeError(`"${char}" is not a valid recovery code character.`);
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      if (index < byteLength) out[index] = (buffer >>> (bits - 8)) & 0xff;
      index += 1;
      bits -= 8;
    }
    buffer &= (1 << bits) - 1;
  }
  if (index !== byteLength) throw new RecoveryCodeError('The recovery code is the wrong length.');
  return out;
}

/** Strip separators, upper-case and map the common confusions. */
export function normalizeRecoveryCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
}

/** The key as a grouped recovery code, e.g. `ABCDE-FGHJK-…`. */
export async function formatRecoveryCode(key: Uint8Array): Promise<string> {
  if (key.length !== KEY_BYTES) throw new RecoveryCodeError('A vault key is 32 bytes.');
  const payload = new Uint8Array(KEY_BYTES + CHECKSUM_BYTES);
  payload.set(key);
  payload.set(await checksum(key), KEY_BYTES);
  const plain = base32Encode(payload);
  const groups: string[] = [];
  for (let i = 0; i < plain.length; i += GROUP) groups.push(plain.slice(i, i + GROUP));
  return groups.join('-');
}

/** Parse a typed or scanned recovery code back to the key; throws on any mistake. */
export async function parseRecoveryCode(input: string): Promise<Uint8Array> {
  let text = input.trim();
  if (text.toUpperCase().startsWith(QR_PREFIX)) text = text.slice(QR_PREFIX.length);
  const normalized = normalizeRecoveryCode(text);
  if (normalized.length === 0) throw new RecoveryCodeError('Enter the recovery code.');
  const payload = base32Decode(normalized, KEY_BYTES + CHECKSUM_BYTES);
  const key = payload.slice(0, KEY_BYTES);
  const expected = await checksum(key);
  const actual = payload.slice(KEY_BYTES);
  if (expected[0] !== actual[0] || expected[1] !== actual[1]) {
    throw new RecoveryCodeError('That recovery code has a typo — check it and try again.');
  }
  return key;
}

/** The text placed in the "add a device" QR code. */
export async function recoveryQrText(key: Uint8Array): Promise<string> {
  return QR_PREFIX + (await formatRecoveryCode(key)).replace(/-/g, '');
}
