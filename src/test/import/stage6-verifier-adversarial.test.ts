import { describe, expect, it } from 'vitest';
import { parseCsv } from '../../import';

describe('Stage 6 independent verifier adversarial cases', () => {
  it('rejects a bare-CR record separator outside the locked CRLF/LF dialect', () => {
    expect(() => parseCsv('Date,Memo,Amount\r2026-01-01,Coffee,-1.00\r')).toThrow();
  });
});
