import { describe, it, expect } from 'vitest';

/**
 * §24 of the Stage 1B brief: `src/domain/**` (and any financial-engine folder)
 * must not import React, browser APIs, Vite APIs, database libraries, Graphify,
 * or UI libraries. The engine must remain runnable under Vitest in a plain Node
 * environment. This test statically scans the domain source for forbidden
 * import specifiers.
 *
 * Uses Vite's `import.meta.glob` (raw, eager) so no Node built-ins and no
 * filesystem access are needed — the test runs anywhere Vitest runs.
 */
describe('engine purity — the domain never imports UI/framework/database', () => {
  const files = import.meta.glob('../../domain/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  const entries = Object.entries(files);

  const FORBIDDEN_SPECIFIER =
    /\b(react|react-dom|vite|vitest|jsdom|@sqlite|sqlite|better-sqlite|dexie|indexeddb|opfs|graphify|@vitejs|tailwindcss)\b/i;
  const BROWSER_GLOBALS = /\b(document|window|navigator|localStorage|fetch)\b/;

  it('scans at least the money, ledger and budget modules', () => {
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some(([path]) => path.includes('/money/'))).toBe(true);
    expect(entries.some(([path]) => path.includes('/ledger/'))).toBe(true);
    expect(entries.some(([path]) => path.includes('/budget/'))).toBe(true);
  });

  it('no domain file imports a forbidden module', () => {
    const offenders: Array<{ file: string; line: string }> = [];
    for (const [path, content] of entries) {
      for (const [i, line] of content.split('\n').entries()) {
        if (/^\s*(import|export)\s.*from\s*['"]/.test(line) && FORBIDDEN_SPECIFIER.test(line)) {
          offenders.push({ file: path, line: `${i + 1}: ${line.trim()}` });
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('domain files contain no browser globals (document, window, navigator, fetch, localStorage)', () => {
    const offenders = entries
      .filter(([, content]) => BROWSER_GLOBALS.test(content))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});