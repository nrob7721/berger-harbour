import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { securityHeadersPlugin } from './security-headers';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  // securityHeadersPlugin writes dist/_headers from security-headers.ts (§11.3); there is no public/_headers.
  plugins: [react(), securityHeadersPlugin()],
  resolve: { alias: { '@': r('./src'), '@shared': r('../shared/src') } },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://localhost:5080' },
  },
  build: {
    rollupOptions: {
      input: { main: r('./index.html'), pay: r('./pay/index.html') },
    },
  },
  test: {
    globals: true,
    env: { TZ: 'UTC' },
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          include: ['src/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['./src/testing/setup.tsx'],
          css: { modules: { classNameStrategy: 'non-scoped' } },
        },
      },
      {
        // Maintenance mode runs as a Pages Function, so it is tested in Node (§15).
        extends: true,
        test: { name: 'edge', include: ['maintenance/**/*.test.ts'], environment: 'node' },
      },
    ],
  },
});
