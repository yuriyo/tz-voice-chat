import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

// Static demo for GitHub Pages (-> dist-demo/). `base: './'` keeps every URL relative so it works under /<repo>/.
// scripts/build-demo.mjs runs this and then copies vendor/ next to the page.
export default defineConfig({
  root: resolve(__dirname, 'demo'),
  base: './',
  plugins: [react()],
  css: { preprocessorOptions: { scss: { api: 'modern-compiler' } } },
  build: { outDir: resolve(__dirname, 'dist-demo'), emptyOutDir: true },
});
