import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

// Builds the standalone client page served by the `tz-voice-chat` CLI (-> dist-app/).
// /vendor/* are runtime assets served by the CLI from node_modules; leave them alone.
const external = (id) => id.startsWith('/vendor/');

export default defineConfig({
  root: resolve(__dirname, 'app'),
  plugins: [react()],
  css: { preprocessorOptions: { scss: { api: 'modern-compiler' } } },
  build: {
    outDir: resolve(__dirname, 'dist-app'),
    emptyOutDir: true,
    rollupOptions: { external },
  },
  worker: { rollupOptions: { external } },
});
