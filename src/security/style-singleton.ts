/**
 * Drop-in replacement for `react-style-singleton` (2.2.x), aliased by
 * `inlineStyleGuardPlugin`.
 *
 * Radix's scroll lock (`react-remove-scroll`, used by Select and by vaul's
 * Drawer) adds its CSS through this package, which appends a `<style>` element.
 * The CSP (`style-src 'self'`) blocks that element, so the scroll lock would
 * not apply and every open would log a CSP violation. This version applies the
 * same CSS as a constructable stylesheet (CSSOM), which the CSP allows just as
 * it allows React `style` props, so the CSP needs no `'unsafe-inline'`.
 *
 * Same API and lifecycle: CSS is added when the first user mounts and removed
 * when the last one unmounts. Where constructable stylesheets are missing
 * (jsdom) it does nothing.
 */

import { useEffect, type ReactElement } from 'react';

interface Stylesheet {
  add(style: string): void;
  remove(): void;
}

function supportsAdoptedSheets(): boolean {
  return typeof document !== 'undefined' && Array.isArray(document.adoptedStyleSheets) && typeof CSSStyleSheet === 'function' && 'replaceSync' in CSSStyleSheet.prototype;
}

export function stylesheetSingleton(): Stylesheet {
  let counter = 0;
  let sheet: CSSStyleSheet | null = null;
  return {
    add(style) {
      if (counter === 0 && supportsAdoptedSheets()) {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(style);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }
      counter++;
    },
    remove() {
      counter--;
      if (counter === 0 && sheet !== null) {
        const removed = sheet;
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== removed);
        sheet = null;
      }
    },
  };
}

export function styleHookSingleton(): (styles: string, isDynamic?: boolean) => void {
  const sheet = stylesheetSingleton();
  return (styles, isDynamic) => {
    useEffect(() => {
      sheet.add(styles);
      return () => sheet.remove();
    }, [styles && isDynamic]); // the original package's dependency, kept as is
  };
}

export function styleSingleton(): (props: { styles: string; dynamic?: boolean }) => ReactElement | null {
  const useStyle = styleHookSingleton();
  return function Sheet({ styles, dynamic }) {
    useStyle(styles, dynamic);
    return null;
  };
}
