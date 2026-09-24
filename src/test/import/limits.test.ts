import { describe, expect, it } from 'vitest';
import { assertFileSize, FileTooLargeError, MAX_BACKUP_FILE_BYTES, MAX_IMPORT_FILE_BYTES } from '../../import/limits';

describe('file-size limits (roadmap Stage 20)', () => {
  it('accepts files up to the limit and rejects larger ones with advice', () => {
    expect(() => assertFileSize({ size: MAX_IMPORT_FILE_BYTES }, MAX_IMPORT_FILE_BYTES, 'Split it.')).not.toThrow();
    expect(() => assertFileSize({ size: MAX_IMPORT_FILE_BYTES + 1 }, MAX_IMPORT_FILE_BYTES, 'Split it.')).toThrow(FileTooLargeError);
    expect(() => assertFileSize({ size: 25 * 1024 * 1024 }, MAX_IMPORT_FILE_BYTES, 'Split it.'))
      .toThrow('This file is 25.0 MB; the limit is 10.0 MB. Split it.');
    expect(MAX_BACKUP_FILE_BYTES).toBeGreaterThan(MAX_IMPORT_FILE_BYTES);
  });
});
