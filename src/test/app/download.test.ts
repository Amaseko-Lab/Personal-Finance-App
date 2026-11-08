// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ save: vi.fn(), android: true }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.android, getPlatform: () => (native.android ? 'android' : 'web') },
  registerPlugin: () => native,
}));
import { downloadTextFile } from '../../app/settings/download';

beforeEach(() => {
  native.android = true;
  native.save.mockReset();
});

describe('downloadTextFile in the Android app', () => {
  it('saves through the native plugin, not a web download', async () => {
    native.save.mockResolvedValue(undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    await downloadTextFile('meridian-backup-2026-11-08.json', '{"a":1}');
    expect(native.save).toHaveBeenCalledWith({
      filename: 'meridian-backup-2026-11-08.json', text: '{"a":1}', mimeType: 'application/json',
    });
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it('rejects in plain words when the person cancels', async () => {
    native.save.mockRejectedValue(Object.assign(new Error('x'), { code: 'CANCELLED' }));
    await expect(downloadTextFile('a.csv', 'x', 'text/csv')).rejects.toThrow('The file was not saved.');
  });

  it('rejects in plain words when the write fails, without the native detail', async () => {
    native.save.mockRejectedValue(Object.assign(new Error('java.io.IOException: /storage/…'), { code: 'WRITE_FAILED' }));
    await expect(downloadTextFile('a.csv', 'x', 'text/csv')).rejects.toThrow('The file could not be saved.');
  });
});

describe('downloadTextFile on the web', () => {
  it('uses a web download and never the native plugin', async () => {
    native.android = false;
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await downloadTextFile('a.json', '{}');
    expect(click).toHaveBeenCalledTimes(1);
    expect(native.save).not.toHaveBeenCalled();
    click.mockRestore();
  });
});
