/**
 * Copies the browser runtime files into this package (vendor/), so that people who install
 * tz-voice-chat need none of the packages they come from — in particular not
 * @huggingface/transformers / kokoro-js, whose onnxruntime-node install script downloads
 * binaries from GitHub at install time. Runs as part of `npm run build`; the source packages are
 * devDependencies (build-time only). Mirrors the layout served at /vendor/* by server/vendor.js.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'vendor');

function findPackage(name) {
  let dir = root;
  for (;;) {
    const c = join(dir, 'node_modules', name);
    if (existsSync(join(c, 'package.json'))) return c;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`bundle-vendor: "${name}" is not installed (needed at build time)`);
    dir = parent;
  }
}

const SETS = [
  { mount: 'ort', pkg: 'onnxruntime-web', allow: f => f === 'ort.wasm.min.js' || f.startsWith('ort-wasm') },
  { mount: 'vad', pkg: '@ricky0123/vad-web',
    allow: f => ['bundle.min.js', 'vad.worklet.bundle.min.js', 'silero_vad_legacy.onnx'].includes(f) },
  { mount: 'transformers', pkg: '@huggingface/transformers',
    allow: f => f === 'transformers.min.js' || f.endsWith('.wasm') || f.endsWith('.mjs') },
  { mount: 'kokoro', pkg: 'kokoro-js', allow: f => f === 'kokoro.web.js' },
];

let total = 0;
for (const { mount, pkg, allow } of SETS) {
  const src = join(findPackage(pkg), 'dist');
  const dest = join(out, mount);
  mkdirSync(dest, { recursive: true });
  let n = 0;
  for (const f of readdirSync(src)) {
    const p = join(src, f);
    if (statSync(p).isFile() && allow(f)) { copyFileSync(p, join(dest, f)); total += statSync(p).size; n++; }
  }
  if (!n) throw new Error(`bundle-vendor: nothing copied for ${mount} from ${src}`);
  console.log(`  vendor/${mount}: ${n} files`);
}
console.log(`bundled ${(total / 1e6).toFixed(1)} MB of browser runtime files into vendor/`);
