import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { patchSahPoolInstall, SAHPOOL_GUARD_MARKER } from '../../persistence/browser/sahpool-install-guard';

/**
 * Security audit 2026-10: sqlite-wasm's `installOpfsSAHPoolVfs()` cleans up a
 * failed install by recursively deleting the `.opfs-sahpool` directory, the
 * user's whole database. The build-time guard replaces that cleanup with a
 * non-destructive release, and refuses to build against code it has not
 * reviewed. These tests run it against the installed library.
 */

const LIB_DIR = resolve(process.cwd(), 'node_modules/@sqlite.org/sqlite-wasm');
const LIB_ID = join(LIB_DIR, 'dist/index.mjs');
const original = readFileSync(LIB_ID, 'utf8');
const removeVfsCalls = (code: string): number => (code.match(/\.removeVfs\(/g) ?? []).length;

describe('sahpool install guard (transform)', () => {
  it('targets the reviewed sqlite-wasm release', () => {
    const { version } = JSON.parse(readFileSync(join(LIB_DIR, 'package.json'), 'utf8')) as { version: string };
    // An upgrade must be reviewed against the guard (and this pin moved) on purpose.
    expect(version).toMatch(/^3\.53\./);
  });

  it('replaces the destructive install cleanup in the installed library', () => {
    const patched = patchSahPoolInstall(original, LIB_ID);
    expect(patched).not.toBeNull();
    expect(patched).toContain(SAHPOOL_GUARD_MARKER);
    expect(patched).not.toContain('thePool.removeVfs()');
    expect(patched).toContain('thePool.releaseAccessHandles()');
    // Only the public wrapper (never called by the app) still reaches removeVfs.
    expect(removeVfsCalls(original)).toBe(2);
    expect(removeVfsCalls(patched!)).toBe(1);
  });

  it('patches the bundled worker1 build too, and leaves other modules alone', () => {
    const worker1 = join(LIB_DIR, 'dist/sqlite3-worker1.mjs');
    expect(patchSahPoolInstall(readFileSync(worker1, 'utf8'), worker1)).toContain(SAHPOOL_GUARD_MARKER);
    const node = join(LIB_DIR, 'dist/node.mjs');
    expect(patchSahPoolInstall(readFileSync(node, 'utf8'), node)).toBeNull();
    const worker = resolve(process.cwd(), 'src/persistence/browser/db.worker.js');
    expect(patchSahPoolInstall(readFileSync(worker, 'utf8'), worker)).toBeNull();
  });

  it('fails loudly when the cleanup has changed (a library upgrade)', () => {
    const drifted = original.replace('await thePool.removeVfs().catch(() => {});', 'await thePool.removeVfs();');
    expect(drifted).not.toBe(original);
    expect(() => patchSahPoolInstall(drifted, LIB_ID)).toThrow(/does not match the reviewed/);
  });

  it('fails loudly when removeVfs() gains another call site', () => {
    const extra = original.replace('pauseVfs() {', 'pauseVfs() { if (globalThis.x) this.removeVfs();');
    expect(extra).not.toBe(original);
    expect(() => patchSahPoolInstall(extra, LIB_ID)).toThrow(/does not match the reviewed/);
  });

  it('recognises the installer by its content, whatever the module id (e.g. a pre-bundled dep)', () => {
    expect(() => patchSahPoolInstall(original.replace('await thePool.removeVfs().catch(() => {});', ''), '/app/node_modules/.vite/deps/sqlite.js')).toThrow();
  });
});

describe('sahpool install guard (simulated install failure)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meridian-sahpool-'));
  const wasm = join(LIB_DIR, 'dist/sqlite3.wasm');
  const sim = resolve(process.cwd(), 'src/test/persistence/fixtures/sahpool-install-sim.mjs');
  const patchedPath = join(dir, 'patched.mjs');
  const originalPath = join(dir, 'original.mjs');
  writeFileSync(patchedPath, patchSahPoolInstall(original, LIB_ID)!);
  writeFileSync(originalPath, original);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  interface SimResult {
    readonly outcome: string;
    readonly errorName: string | null;
    readonly removed: readonly string[];
    readonly poolPresent: boolean;
    readonly filesPresent: boolean;
  }

  function simulate(lib: string, scenario: 'existing-file' | 'add-capacity'): SimResult {
    const run = spawnSync(process.execPath, [sim, lib, wasm, scenario], { encoding: 'utf8', timeout: 60_000 });
    expect(run.status, run.stderr).toBe(0);
    return JSON.parse(run.stdout.trim().split('\n').pop()!) as SimResult;
  }

  const poolDeletions = (r: SimResult): string[] => r.removed.filter((p) => /\/\.opfs-sahpool$|\/\.opaque$/.test(p));

  it.each(['existing-file', 'add-capacity'] as const)(
    'unguarded, a failed install (%s) deletes the pool: the simulation reaches the destructive path',
    (scenario) => {
      const result = simulate(originalPath, scenario);
      expect(result.outcome).toBe('rejected');
      expect(poolDeletions(result).length).toBeGreaterThan(0);
      expect(result.poolPresent).toBe(false);
    },
    60_000,
  );

  it.each(['existing-file', 'add-capacity'] as const)(
    'guarded, a failed install (%s) rejects and keeps every pool file',
    (scenario) => {
      const result = simulate(patchedPath, scenario);
      expect(result.outcome).toBe('rejected');
      expect(result.errorName).toBe('UnknownError');
      expect(poolDeletions(result)).toEqual([]);
      expect(result.poolPresent).toBe(true);
      expect(result.filesPresent).toBe(true);
    },
    60_000,
  );
});
