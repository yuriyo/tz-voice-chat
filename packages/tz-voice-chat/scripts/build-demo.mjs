/**
 * Builds the static GitHub Pages demo into dist-demo/: the page (vite.demo.config.js) plus the browser
 * runtime files from vendor/ (run `npm run build` once first, or just use `npm run build:demo`).
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (!existsSync(join(root, 'vendor', 'ort'))) run('node', ['scripts/bundle-vendor.mjs']);
run('npx', ['vite', 'build', '--config', 'vite.demo.config.js']);

const out = join(root, 'dist-demo');
// Skip what only Node uses (the browser demo never loads the transformers.node.* builds).
cpSync(join(root, 'vendor'), join(out, 'vendor'), {
  recursive: true,
  filter: (src) => !/transformers\.node\./.test(src),
});
writeFileSync(join(out, '.nojekyll'), ''); // GitHub Pages: serve files as they are
console.log(`demo built in ${out}`);
