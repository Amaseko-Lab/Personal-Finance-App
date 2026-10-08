import { describe, expect, it } from 'vitest';
import { formatRecoveryCode, generateVaultKey, parseRecoveryCode, QR_PREFIX, recoveryQrText, RecoveryCodeError } from '../../sync/recovery-code';

describe('sync recovery code', () => {
  it('round-trips a key through 11 groups of 5 characters', async () => {
    const key = generateVaultKey();
    const code = await formatRecoveryCode(key);
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(await parseRecoveryCode(code)).toEqual(key);
  });

  it('accepts lower case, missing dashes, spaces and the I/L/O confusions', async () => {
    const key = new Uint8Array(32).fill(0); // encodes to zeros and ones only in its first groups
    const code = await formatRecoveryCode(key);
    const sloppy = code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    expect(await parseRecoveryCode(sloppy)).toEqual(key);
  });

  it('rejects a single mistyped character with a typo message', async () => {
    const code = await formatRecoveryCode(generateVaultKey());
    const index = code.indexOf('-') - 1;
    const swapped = code.slice(0, index) + (code[index] === 'A' ? 'B' : 'A') + code.slice(index + 1);
    await expect(parseRecoveryCode(swapped)).rejects.toThrow(/typo/);
  });

  it('rejects the wrong length and invalid characters', async () => {
    const code = await formatRecoveryCode(generateVaultKey());
    await expect(parseRecoveryCode(code.slice(0, -1))).rejects.toBeInstanceOf(RecoveryCodeError);
    await expect(parseRecoveryCode(`${code}A`)).rejects.toBeInstanceOf(RecoveryCodeError);
    await expect(parseRecoveryCode(code.replace(/^./, 'U'))).rejects.toThrow(/not a valid/);
    await expect(parseRecoveryCode('   ')).rejects.toThrow(/Enter/);
  });

  it('reads the QR text back to the same key', async () => {
    const key = generateVaultKey();
    const text = await recoveryQrText(key);
    expect(text.startsWith(QR_PREFIX)).toBe(true);
    expect(text).toMatch(/^[0-9A-Z:-]+$/); // QR alphanumeric mode
    expect(await parseRecoveryCode(text)).toEqual(key);
  });
});
