import type { Plugin } from 'vite';

/**
 * Build-time guard: an `opfs-sahpool` install failure must never delete the
 * database.
 *
 * In `@sqlite.org/sqlite-wasm` 3.53, `installOpfsSAHPoolVfs()` cleans up a
 * failed install with `thePool.removeVfs()`, which recursively deletes the
 * `.opfs-sahpool` directory that holds every user's data. Any failure after the
 * pool has found its directory (an access handle refused for I/O, quota or
 * engine reasons, a header read error, a failed `addCapacity`) would wipe the
 * database, and the next open would quietly create an empty one.
 *
 * This transform replaces that cleanup with a non-destructive release of the
 * pool's access handles (the files stay as they are; the worker is terminated
 * after a failed open anyway). It runs on every bundle that contains the
 * library: the app, its DB worker (`worker.plugins`), the dev server and
 * Vitest. It fails the build, rather than shipping unguarded code, when:
 *  - the library's cleanup no longer reads exactly as expected (an upgrade
 *    changed it: review the new install-failure path before adapting this);
 *  - the library calls `removeVfs()` from anywhere else after the patch;
 *  - an output chunk contains the installer without the guard's marker.
 */

/** Kept in the patched code as a string literal, so it survives minification. */
export const SAHPOOL_GUARD_MARKER = 'meridian: opfs-sahpool install failed; pool files kept';

/** sqlite-wasm 3.53's install-failure cleanup (whitespace-tolerant). */
const DESTRUCTIVE_CLEANUP =
  /\.catch\(\s*async\s*\(\s*(\w+)\s*\)\s*=>\s*\{\s*await\s+thePool\.removeVfs\(\)\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\);\s*throw\s+\1;\s*\}\s*\)/g;

/** Call sites of `removeVfs()` in 3.53: the install cleanup and the public wrapper. */
const REMOVE_VFS_CALL = /\.removeVfs\(/g;
const EXPECTED_REMOVE_VFS_CALLS = 2;

/** True for a module that defines (or bundles) sqlite-wasm's SAH pool installer. */
function definesSahPoolInstaller(code: string, id: string): boolean {
  if (/installOpfsSAHPoolVfs\s*=\s*async\s+function/.test(code)) return true;
  return id.replace(/\\/g, '/').includes('/@sqlite.org/sqlite-wasm/') && code.includes('installOpfsSAHPoolVfs');
}

/**
 * Patch sqlite-wasm's SAH pool installer so a failed install keeps the pool's
 * files. Returns `null` for any other module; throws if the installer is there
 * but does not match the reviewed 3.53 code.
 */
export function patchSahPoolInstall(code: string, id: string): string | null {
  if (!definesSahPoolInstaller(code, id)) return null;
  const cleanups = code.match(DESTRUCTIVE_CLEANUP) ?? [];
  const calls = code.match(REMOVE_VFS_CALL) ?? [];
  if (cleanups.length !== 1 || calls.length !== EXPECTED_REMOVE_VFS_CALLS) {
    throw new Error(
      `sahpool-install-guard: ${id} does not match the reviewed @sqlite.org/sqlite-wasm 3.53 ` +
        `installOpfsSAHPoolVfs() cleanup (found ${cleanups.length} cleanup(s), ${calls.length} removeVfs() call(s)). ` +
        'A failed install must never delete the database: review the new install-failure path before upgrading.',
    );
  }
  const patched = code.replace(
    DESTRUCTIVE_CLEANUP,
    (_match, e: string) =>
      `.catch(async (${e}) => { try { thePool.releaseAccessHandles(); } catch (_) {} ` +
      `thePool.warn(${JSON.stringify(SAHPOOL_GUARD_MARKER)}, ${e}); throw ${e}; })`,
  );
  if ((patched.match(REMOVE_VFS_CALL) ?? []).length !== EXPECTED_REMOVE_VFS_CALLS - 1) {
    throw new Error(`sahpool-install-guard: removeVfs() is still reachable from the install path in ${id}.`);
  }
  return patched;
}

/** Vite plugin applying {@link patchSahPoolInstall}; add it to `plugins` and `worker.plugins`. */
export function sahPoolInstallGuardPlugin(): Plugin {
  return {
    name: 'meridian-sahpool-install-guard',
    enforce: 'pre',
    transform(code, id) {
      const patched = patchSahPoolInstall(code, id);
      return patched === null ? null : { code: patched, map: null };
    },
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk' || !output.code.includes('installOpfsSAHPoolVfs')) continue;
        if (!output.code.includes(SAHPOOL_GUARD_MARKER)) {
          this.error(`sahpool-install-guard: ${output.fileName} bundles installOpfsSAHPoolVfs without the install guard.`);
        }
      }
    },
  };
}
