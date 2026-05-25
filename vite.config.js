import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    // In the workspace, always resolve the package from source so the app's
    // Vite handles JSX/SCSS/workers directly instead of re-processing pre-built
    // dist/ artifacts.  External npm consumers see dist/ as usual.
    alias: {
      'tz-voice-chat': resolve(__dirname, 'packages/tz-voice-chat/src/index.js'),
    },
  },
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
