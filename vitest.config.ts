import { defineConfig } from 'vitest/config';

// Vitest runs the pure domain engine tests in a plain Node environment (no DOM
// needed for Money). Node DOM/jsdom will be added when the React shell gets
// component tests in a later stage.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});