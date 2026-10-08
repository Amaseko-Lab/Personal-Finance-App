import { describe, expect, it } from 'vitest';
import { deriveVaultKeys, EnvelopeError, openSnapshot, sealSnapshot, type SnapshotPayload } from '../../sync/envelope';
import { generateVaultKey } from '../../sync/recovery-code';
import type { BackupData } from '../../store';

const HEADER = 8 + 1 + 16 + 12;

function payload(memo = 'Rent for the flat'): SnapshotPayload {
  const backup = { formatVersion: 4, schemaVersion: 8, currency: 'USD', accounts: [{ id: 'a', name: memo }], transactions: [] } as unknown as BackupData;
  return { kind: 'meridian-sync-snapshot', payloadVersion: 1, createdAt: '2026-10-08T00:00:00.000Z', sequence: 3, backup };
}

async function expectCode(promise: Promise<unknown>, code: EnvelopeError['code']): Promise<void> {
  await expect(promise).rejects.toSatisfy((err: unknown) => err instanceof EnvelopeError && err.code === code);
}

describe('sync envelope', () => {
  it('round-trips a snapshot and hides its content', async () => {
    const keys = await deriveVaultKeys(generateVaultKey());
    const sealed = await sealSnapshot(keys, payload());
    expect(new TextDecoder().decode(sealed.slice(0, 8))).toBe('MRDNSYNC');
    expect(new TextDecoder('latin1').decode(sealed)).not.toContain('Rent for the flat');
    expect(await openSnapshot(keys, sealed)).toEqual(payload());
  });

  it('uses a fresh nonce for every seal', async () => {
    const keys = await deriveVaultKeys(generateVaultKey());
    const a = await sealSnapshot(keys, payload());
    const b = await sealSnapshot(keys, payload());
    expect(a.slice(HEADER - 12, HEADER)).not.toEqual(b.slice(HEADER - 12, HEADER));
  });

  it('reports a different key as wrong-key before decrypting', async () => {
    const sealed = await sealSnapshot(await deriveVaultKeys(generateVaultKey()), payload());
    await expectCode(openSnapshot(await deriveVaultKeys(generateVaultKey()), sealed), 'wrong-key');
  });

  it('rejects any changed byte in the nonce, ciphertext or tag as damaged', async () => {
    const keys = await deriveVaultKeys(generateVaultKey());
    const sealed = await sealSnapshot(keys, payload());
    for (const index of [HEADER - 1, HEADER, Math.floor((HEADER + sealed.length) / 2), sealed.length - 1]) {
      const tampered = sealed.slice();
      tampered[index] = tampered[index]! ^ 0x01;
      await expectCode(openSnapshot(keys, tampered), 'damaged');
    }
  });

  it('rejects truncation, foreign files and newer formats', async () => {
    const keys = await deriveVaultKeys(generateVaultKey());
    const sealed = await sealSnapshot(keys, payload());
    await expectCode(openSnapshot(keys, sealed.slice(0, sealed.length - 1)), 'damaged');
    await expectCode(openSnapshot(keys, sealed.slice(0, HEADER + 4)), 'damaged');
    await expectCode(openSnapshot(keys, sealed.slice(0, 10)), 'not-an-envelope');
    await expectCode(openSnapshot(keys, new TextEncoder().encode('{"formatVersion":4}')), 'not-an-envelope');
    const newer = sealed.slice();
    newer[8] = 2;
    await expectCode(openSnapshot(keys, newer), 'newer-format');
    const older = sealed.slice();
    older[8] = 0;
    await expectCode(openSnapshot(keys, older), 'not-an-envelope');
  });

  it('refuses a vault key of the wrong size', async () => {
    await expect(deriveVaultKeys(new Uint8Array(16))).rejects.toBeInstanceOf(EnvelopeError);
  });
});
