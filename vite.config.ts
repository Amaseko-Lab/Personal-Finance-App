import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { meridianPwaPlugin } from './src/pwa/vite-plugin';
import { SECURITY_HEADERS } from './src/security/headers';
import { sahPoolInstallGuardPlugin } from './src/persistence/browser/sahpool-install-guard';
import { androidCspPlugin } from './src/security/android-csp-plugin';
import { inlineStyleGuardPlugin } from './src/security/inline-style-guard';

// Vite SPA. No server runtime. Build output is static (dist/) for Vercel.
// The persistence spike harness (src/spike/harness.html) is a second,
// developer-only static entry — not production UI — proven to build so the
// SQLite-WASM + OPFS worker bundles correctly under Vite.
//
// `--mode e2e` (used by the browser suites) is the same production build with
// a placeholder Google OAuth client id, so Drive sync can be exercised against
// the simulated Google in `e2e/sync.spec.ts`. Real deployments set
// VITE_GOOGLE_CLIENT_ID in the host's environment (see docs/SYNC_SETUP.md).
export default defineConfig(({ mode }) => ({
  // The SQLite engine runs in the DB worker, whose bundle has its own plugin
  // list: the install guard (a failed install must never delete the database)
  // is applied to both, and fails the build if sqlite-wasm's code has drifted.
  // The inline-style guard keeps the primitives' CSS within `style-src 'self'`.
  plugins: [sahPoolInstallGuardPlugin(), inlineStyleGuardPlugin(), react(), androidCspPlugin(mode), meridianPwaPlugin()],
  worker: { plugins: () => [sahPoolInstallGuardPlugin()] },
  ...(mode === 'e2e'
    ? { define: { 'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify('e2e-placeholder.apps.googleusercontent.com') } }
    : {}),
  // The E2E suite runs against `vite preview`, so it exercises the same
  // security headers (including the CSP) as production (`vercel.json`).
  preview: { headers: { ...SECURITY_HEADERS } },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: 'index.html',
        harness: 'src/spike/harness.html',
      },
    },
  },
}));
