import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

// Vite lib mode emits worker URLs as absolute paths ("/assets/worker.js").
// Rewrite them to relative ("./assets/worker.js") so consuming apps can
// resolve the worker file correctly from node_modules.
const fixWorkerUrls = {
  name: 'fix-lib-worker-urls',
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type === 'chunk' && chunk.code) {
        chunk.code = chunk.code.replace(/"\/assets\//g, '"./assets/');
      }
    }
  },
};

export default defineConfig({
  plugins: [react(), fixWorkerUrls],
  css: {
    preprocessorOptions: {
      scss: { api: 'modern-compiler' },
    },
  },
  // When building worker files, treat runtime-served vendor paths as external
  worker: {
    rollupOptions: {
      external: [/^\/vendor\//],
    },
  },
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.js'),
      formats: ['es', 'cjs'],
      fileName: (format) => (format === 'cjs' ? 'index.cjs' : 'index.js'),
    },
    rollupOptions: {
      external: [
        'react',
        'react/jsx-runtime',
        '@huggingface/transformers',
        '@ricky0123/vad-web',
        'kokoro-js',
        /^\/vendor\//,
      ],
      output: {
        globals: { react: 'React' },
      },
    },
    // Extract all CSS into a single dist/style.css
    cssCodeSplit: false,
  },
});
