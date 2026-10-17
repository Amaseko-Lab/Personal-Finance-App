import type { Plugin } from 'vite';
import { contentSecurityPolicyForMeta } from './headers';

/** The APK has no Vercel response headers; enforce the shared CSP in its HTML. */
export function androidCspPlugin(mode: string): Plugin {
  return {
    name: 'meridian-android-csp',
    apply: 'build',
    transformIndexHtml: {
      // Run after Vite adds scripts/links, then prepend before all of them.
      order: 'post',
      handler: () => mode === 'android' ? [{
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicyForMeta() },
        injectTo: 'head-prepend',
      }] : [],
    },
  };
}
