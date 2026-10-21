import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/**
 * Build-time guard: no dependency may add a `<style>` element at runtime.
 *
 * The CSP is `style-src 'self'`, so an inline `<style>` element is blocked
 * (and logged as a CSP violation). Three places in the approved round 3
 * primitives add one:
 *  - `react-style-singleton` (Radix scroll lock, used by Select and Drawer):
 *    aliased to `src/security/style-singleton.ts`, which uses a constructable
 *    stylesheet instead;
 *  - vaul 1.1.2 inserts its drawer CSS when the module loads: the insert is
 *    switched off and the rules the Drawer needs live in `Drawer.css`;
 *  - `@radix-ui/react-select` 2.4.1 renders a `<style>` that hides the list's
 *    scrollbar: the element is removed, so the scrollbar stays visible.
 *
 * It fails the build, rather than shipping code the CSP would block, when a
 * package's code no longer reads exactly as reviewed (an upgrade changed it)
 * or an output chunk still contains one of the inline styles.
 *
 * It also aliases `aria-hidden` to `src/security/aria-hidden.ts`, so what
 * Radix hides behind a modal surface is inert as well (not a CSP matter, but
 * the same "make the primitives fit this app" seam).
 */

/** vaul's one call that inserts its CSS, when the module loads. */
const VAUL_INSERT_CSS = /__insertCSS\("(?:[^"\\]|\\.)*"\);/g;

/** Radix Select's viewport `<style>` element. */
const SELECT_VIEWPORT_STYLE =
  /\/\* @__PURE__ \*\/ jsx\(\s*"style",\s*\{\s*dangerouslySetInnerHTML:\s*\{\s*__html: `\[data-radix-select-viewport\][^`]*`\s*\},\s*nonce\s*\}\s*\)/g;

/** Text that only appears in the unpatched inline styles. */
const INLINE_STYLE_SIGNATURES = ['[data-radix-select-viewport]{scrollbar-width', "document.createElement('style')", 'document.createElement("style")'];

function isPackage(id: string, name: string): boolean {
  return id.replace(/\\/g, '/').includes(`/node_modules/${name}/`);
}

function replaceExactlyOnce(code: string, pattern: RegExp, replacement: string, id: string): string {
  const found = code.match(pattern)?.length ?? 0;
  if (found !== 1) {
    throw new Error(
      `inline-style-guard: ${id} does not match the reviewed code (found ${found} match(es) for ${pattern.source}). ` +
        'The CSP blocks inline <style> elements: review how the new version adds its CSS before upgrading.',
    );
  }
  return code.replace(pattern, replacement);
}

/** Patch a module that adds an inline `<style>`; `null` for any other module. */
export function patchInlineStyles(code: string, id: string): string | null {
  if (isPackage(id, 'vaul') && code.includes('__insertCSS')) {
    return replaceExactlyOnce(code, VAUL_INSERT_CSS, '/* meridian: CSS is in Drawer.css */', id);
  }
  if (isPackage(id, '@radix-ui/react-select') && code.includes('SelectViewport')) {
    return replaceExactlyOnce(code, SELECT_VIEWPORT_STYLE, 'null', id);
  }
  return null;
}

/** Vite plugin applying {@link patchInlineStyles} and the style-singleton alias. */
export function inlineStyleGuardPlugin(): Plugin {
  return {
    name: 'meridian-inline-style-guard',
    enforce: 'pre',
    config: () => ({
      resolve: {
        alias: [
          { find: /^react-style-singleton$/, replacement: fileURLToPath(new URL('./style-singleton.ts', import.meta.url)) },
          // Not a CSP fix: makes what Radix hides behind a modal surface inert too (see aria-hidden.ts).
          { find: /^aria-hidden$/, replacement: fileURLToPath(new URL('./aria-hidden.ts', import.meta.url)) },
        ],
      },
      // Pre-bundled dependencies skip plugin transforms; serve these two
      // through them so the dev server matches the build.
      optimizeDeps: { exclude: ['vaul', '@radix-ui/react-select'] },
    }),
    transform(code, id) {
      const patched = patchInlineStyles(code, id);
      if (patched === null) return null;
      // vaul has no `sideEffects: false`; its only one was the CSS insert, so
      // let it tree-shake away from pages that do not use the Drawer.
      return { code: patched, map: null, ...(isPackage(id, 'vaul') ? { moduleSideEffects: false } : {}) };
    },
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        const found = INLINE_STYLE_SIGNATURES.find((signature) => output.code.includes(signature));
        if (found !== undefined) this.error(`inline-style-guard: ${output.fileName} still adds an inline <style> (${found}).`);
      }
    },
  };
}
