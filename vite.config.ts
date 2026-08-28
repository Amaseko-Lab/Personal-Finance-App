import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite SPA. No server runtime. Build output is static (dist/) for Vercel.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
  },
});