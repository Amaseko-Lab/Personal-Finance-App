import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { patchInlineStyles } from '../../security/inline-style-guard';
import { stylesheetSingleton } from '../../security/style-singleton';

/** The ESM build Vite bundles (the package's `module` entry), as installed. */
function installedModule(pkg: string): { id: string; code: string } {
  const id = join(process.cwd(), 'node_modules', pkg, 'dist', 'index.mjs');
  return { id, code: readFileSync(id, 'utf8') };
}

describe('inline-style-guard', () => {
  it("removes vaul's runtime <style> insert from the installed package", () => {
    const { id, code } = installedModule('vaul');
    expect(code).toContain('__insertCSS("[data-vaul-drawer]');
    const patched = patchInlineStyles(code, id);
    expect(patched).not.toBeNull();
    expect(patched).not.toContain('__insertCSS("');
    expect(patched).not.toContain('[data-vaul-drawer]{touch-action');
    expect(patched).toContain('meridian: CSS is in Drawer.css');
  });

  it("removes Radix Select's viewport <style> element from the installed package", () => {
    const { id, code } = installedModule('@radix-ui/react-select');
    expect(code).toContain('[data-radix-select-viewport]{scrollbar-width');
    const patched = patchInlineStyles(code, id);
    expect(patched).not.toBeNull();
    expect(patched).not.toContain('[data-radix-select-viewport]{scrollbar-width');
    expect(patched).not.toContain('"style"');
    // Only the <style> element went: the viewport and its children are intact.
    expect(patched).toContain('Collection.Slot');
  });

  it('fails the build when a package no longer reads as reviewed', () => {
    const vaul = '/x/node_modules/vaul/dist/index.mjs';
    expect(() => patchInlineStyles('function __insertCSS(code) {}\n__insertCSS(css);', vaul)).toThrow(/inline-style-guard/);
    const select = '/x/node_modules/@radix-ui/react-select/dist/index.mjs';
    expect(() => patchInlineStyles('var SelectViewport = 1; jsx("style", { __html: "x" })', select)).toThrow(/inline-style-guard/);
  });

  it('leaves every other module alone', () => {
    expect(patchInlineStyles('document.createElement("style")', '/x/src/app/App.tsx')).toBeNull();
    expect(patchInlineStyles('export const a = 1;', '/x/node_modules/vaul/dist/other.mjs')).toBeNull();
  });
});

describe('style-singleton (react-style-singleton replacement)', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalSheet = (globalThis as { CSSStyleSheet?: unknown }).CSSStyleSheet;

  afterEach(() => {
    if (original !== undefined) Object.defineProperty(globalThis, 'document', original);
    else delete (globalThis as { document?: unknown }).document;
    (globalThis as { CSSStyleSheet?: unknown }).CSSStyleSheet = originalSheet;
  });

  class FakeSheet {
    text = '';
    replaceSync(css: string): void {
      this.text = css;
    }
  }

  it('adopts one constructable stylesheet while any user is mounted, and never adds a <style> element', () => {
    const fakeDocument = {
      adoptedStyleSheets: [] as FakeSheet[],
      createElement: () => {
        throw new Error('no <style> element may be created');
      },
    };
    Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
    (globalThis as { CSSStyleSheet?: unknown }).CSSStyleSheet = FakeSheet;

    const sheet = stylesheetSingleton();
    sheet.add('body{overflow:hidden}');
    sheet.add('body{overflow:hidden}');
    expect(fakeDocument.adoptedStyleSheets.map((s) => s.text)).toEqual(['body{overflow:hidden}']);
    sheet.remove();
    expect(fakeDocument.adoptedStyleSheets).toHaveLength(1);
    sheet.remove();
    expect(fakeDocument.adoptedStyleSheets).toEqual([]);
  });

  it('does nothing where constructable stylesheets are missing', () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => { throw new Error('no <style>'); } } });
    const sheet = stylesheetSingleton();
    expect(() => {
      sheet.add('body{overflow:hidden}');
      sheet.remove();
    }).not.toThrow();
  });
});
