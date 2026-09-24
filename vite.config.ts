import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { meridianPwaPlugin } from './src/pwa/vite-plugin';
import { SECURITY_HEADERS } from './src/security/headers';

// Vite SPA. No server runtime. Build output is static (dist/) for Vercel.
// The persistence spike harness (src/spike/harness.html) is a second,
// developer-only static entry — not production UI — proven to build so the
// SQLite-WASM + OPFS worker bundles correctly under Vite.
export default defineConfig({
  plugins: [react(), meridianPwaPlugin()],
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
});