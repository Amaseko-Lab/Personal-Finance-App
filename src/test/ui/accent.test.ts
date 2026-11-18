// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ACCENT_KEY,
  ACCENT_OPTIONS,
  applyAccentPreference,
  isAccentPreference,
  readAccentPreference,
  saveAccentPreference,
} from '../../app/theme/accent';

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.accent;
});

describe('accent colour preference (design round 3)', () => {
  it('offers mint (the default), sky, iris, rose, lime and brass in that order', () => {
    expect(ACCENT_OPTIONS.map((option) => option.value)).toEqual(['mint', 'sky', 'iris', 'rose', 'lime', 'brass']);
    expect(ACCENT_OPTIONS.map((option) => option.label)).toEqual(['Mint', 'Sky', 'Iris', 'Rose', 'Lime', 'Brass']);
    expect(ACCENT_KEY).toBe('meridian.accent.v1');
  });

  it('defaults to mint when nothing is stored', () => {
    expect(readAccentPreference()).toBe('mint');
  });

  it('stores a chosen accent on this device and sets data-accent on the document', () => {
    saveAccentPreference('sky');
    expect(localStorage.getItem(ACCENT_KEY)).toBe('sky');
    expect(document.documentElement.dataset.accent).toBe('sky');
    expect(readAccentPreference()).toBe('sky');

    saveAccentPreference('lime');
    expect(localStorage.getItem(ACCENT_KEY)).toBe('lime');
    expect(document.documentElement.dataset.accent).toBe('lime');

    saveAccentPreference('brass');
    expect(localStorage.getItem(ACCENT_KEY)).toBe('brass');
    expect(document.documentElement.dataset.accent).toBe('brass');
    expect(readAccentPreference()).toBe('brass');
  });

  it('removes the attribute and the stored value when mint (the default) is chosen again', () => {
    saveAccentPreference('rose');
    saveAccentPreference('mint');
    expect(localStorage.getItem(ACCENT_KEY)).toBeNull();
    expect(document.documentElement.dataset.accent).toBeUndefined();
  });

  it('falls back to mint for a stored value that is not an accent', () => {
    localStorage.setItem(ACCENT_KEY, 'neon');
    expect(readAccentPreference()).toBe('mint');
    expect(isAccentPreference('neon')).toBe(false);
    expect(isAccentPreference('iris')).toBe(true);
    expect(isAccentPreference(null)).toBe(false);
  });

  it('applies a saved accent before first paint without writing anything', () => {
    localStorage.setItem(ACCENT_KEY, 'iris');
    applyAccentPreference(readAccentPreference());
    expect(document.documentElement.dataset.accent).toBe('iris');
    applyAccentPreference('mint');
    expect(document.documentElement.dataset.accent).toBeUndefined();
    expect(localStorage.getItem(ACCENT_KEY)).toBe('iris');
  });

  it('still applies the choice for this page when storage is unavailable', () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException('blocked', 'SecurityError'); };
    try {
      expect(() => saveAccentPreference('sky')).not.toThrow();
      expect(document.documentElement.dataset.accent).toBe('sky');
    } finally {
      Storage.prototype.setItem = original;
    }
  });

  it('reads as the default when storage throws', () => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
    try {
      expect(readAccentPreference()).toBe('mint');
    } finally {
      Storage.prototype.getItem = original;
    }
  });
});
