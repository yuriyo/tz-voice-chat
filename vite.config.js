import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000'
    }
  },
  build: {
    rollupOptions: {
      // Any import starting with /vendor/ is a self-hosted runtime asset —
      // tell Rollup to leave these dynamic import() calls untouched rather
      // than trying to resolve them at build time (they don't exist yet in
      // the source tree; copy-vendor.mjs populates public/vendor/ before build).
      external: (id) => id.startsWith('/vendor/'),
    },
  },
  worker: {
    rollupOptions: {
      // Worker files are bundled in a separate Rollup pass that doesn't
      // inherit build.rollupOptions, so we must repeat the rule here.
      external: (id) => id.startsWith('/vendor/'),
    },
  },
});
