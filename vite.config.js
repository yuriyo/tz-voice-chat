import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

const isDev = process.env.NODE_ENV !== 'production';

// /vendor/* files live in public/ and are loaded at runtime by the browser.
// When the package source is aliased directly, Vite's import-analysis tries to
// resolve these absolute paths as modules — mark them external so it leaves them alone.
const vendorPassthrough = {
  name: 'vendor-passthrough',
  enforce: 'pre',
  resolveId(id) {
    if (id.startsWith('/vendor/')) return { id, external: true };
  },
};

export default defineConfig({
  plugins: [react(), ...(isDev ? [vendorPassthrough] : [])],
  resolve: {
    // In dev: compile package source directly so edits hot-reload without a dist rebuild.
    // In production build: use the dist (same as npm registry behaviour).
    ...(isDev && {
      // Array form required so the sub-path alias is matched before the package alias.
      alias: [
        {
          find: /^tz-voice-chat\/style\.css$/,
          replacement: resolve(__dirname, 'packages/tz-voice-chat/src/AIAssistantButton.scss'),
        },
        {
          find: 'tz-voice-chat',
          replacement: resolve(__dirname, 'packages/tz-voice-chat/src/index.js'),
        },
      ],
    }),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000'
    }
  },
  css: {
    preprocessorOptions: {
      scss: { api: 'modern-compiler' },
    },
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
