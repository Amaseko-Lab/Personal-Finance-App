// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyTextSizePreference,
  isTextSizePreference,
  readTextSizePreference,
  saveTextSizePreference,
  TEXT_SIZE_KEY,
  TEXT_SIZE_OPTIONS,
} from '../../app/theme/text-size';

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.textSize;
});

describe('text size preference (design round 3)', () => {
  it('offers Small, Medium (default), Large and Extra large with 15, 17, 19 and 21px body text', () => {
    expect(TEXT_SIZE_OPTIONS.map((option) => [option.value, option.label, option.bodyPx])).toEqual([
      ['s', 'Small', 15],
      ['m', 'Medium', 17],
      ['l', 'Large', 19],
      ['xl', 'Extra large', 21],
    ]);
    expect(TEXT_SIZE_KEY).toBe('meridian.textsize.v1');
  });

  it('defaults to medium when nothing is stored', () => {
    expect(readTextSizePreference()).toBe('m');
  });

  it('stores a chosen size on this device and sets data-text-size on the document', () => {
    saveTextSizePreference('xl');
    expect(localStorage.getItem(TEXT_SIZE_KEY)).toBe('xl');
    expect(document.documentElement.dataset.textSize).toBe('xl');
    expect(readTextSizePreference()).toBe('xl');
  });

  it('removes the attribute and the stored value when medium (the default) is chosen again', () => {
    saveTextSizePreference('l');
    saveTextSizePreference('m');
    expect(localStorage.getItem(TEXT_SIZE_KEY)).toBeNull();
    expect(document.documentElement.dataset.textSize).toBeUndefined();
  });

  it('falls back to medium for a stored value that is not a size', () => {
    localStorage.setItem(TEXT_SIZE_KEY, 'huge');
    expect(readTextSizePreference()).toBe('m');
    expect(isTextSizePreference('huge')).toBe(false);
    expect(isTextSizePreference('s')).toBe(true);
    expect(isTextSizePreference(undefined)).toBe(false);
  });

  it('applies a saved size before first paint without writing anything', () => {
    localStorage.setItem(TEXT_SIZE_KEY, 's');
    applyTextSizePreference(readTextSizePreference());
    expect(document.documentElement.dataset.textSize).toBe('s');
    applyTextSizePreference('m');
    expect(document.documentElement.dataset.textSize).toBeUndefined();
    expect(localStorage.getItem(TEXT_SIZE_KEY)).toBe('s');
  });

  it('still applies the choice for this page when storage is unavailable', () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException('blocked', 'SecurityError'); };
    try {
      expect(() => saveTextSizePreference('l')).not.toThrow();
      expect(document.documentElement.dataset.textSize).toBe('l');
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});
