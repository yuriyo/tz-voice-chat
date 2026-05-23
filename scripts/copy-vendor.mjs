/**
 * Copy third-party browser assets from node_modules into public/vendor/
 * so the client never fetches anything from a CDN.
 *
 * Directory layout produced:
 *   public/vendor/
 *     ort/           – onnxruntime-web JS + WASM (for @ricky0123/vad-web)
 *     vad/           – vad-web bundle, worklet, and Silero ONNX model
 *     transformers/  – @huggingface/transformers bundle + its ORT WASM files
 *     kokoro/        – kokoro-js browser bundle
 */

import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT   = fileURLToPath(new URL('..', import.meta.url));
const NM     = join(ROOT, 'node_modules');
const VENDOR = join(ROOT, 'public', 'vendor');

async function cp(src, dest) {
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(src, dest);
  console.log(`  ✓  ${dest.slice(ROOT.length + 1)}`);
}

async function cpDir(srcDir, destDir, filter = () => true) {
  await mkdir(destDir, { recursive: true });
  let entries;
  try {
    entries = await readdir(srcDir);
  } catch {
    console.warn(`  ⚠  ${srcDir} not found – skipping`);
    return;
  }
  await Promise.all(
    entries
      .filter(filter)
      .map(f => cp(join(srcDir, f), join(destDir, f)))
  );
}

async function cpFile(src, dest) {
  try {
    await stat(src);
  } catch {
    console.warn(`  ⚠  ${src} not found – skipping`);
    return;
  }
  await cp(src, dest);
}

// ── onnxruntime-web (for @ricky0123/vad-web) ─────────────────────────────────
console.log('\n[ort]');
await cpDir(
  join(NM, 'onnxruntime-web', 'dist'),
  join(VENDOR, 'ort'),
  // Copy the UMD entry, all WASM binaries, and the companion .mjs Worker modules
  // (ort-wasm-simd-threaded.mjs / .jsep.mjs) that ORT spawns for WASM threading.
  f => f === 'ort.wasm.min.js' || f.startsWith('ort-wasm'),
);

// ── @ricky0123/vad-web ───────────────────────────────────────────────────────
console.log('\n[vad]');
const VAD_FILES = ['bundle.min.js', 'vad.worklet.bundle.min.js', 'silero_vad_legacy.onnx'];
await cpDir(
  join(NM, '@ricky0123', 'vad-web', 'dist'),
  join(VENDOR, 'vad'),
  f => VAD_FILES.includes(f),
);

// ── @huggingface/transformers ─────────────────────────────────────────────────
console.log('\n[transformers]');
await cpDir(
  join(NM, '@huggingface', 'transformers', 'dist'),
  join(VENDOR, 'transformers'),
  // Include the main bundle, all ORT WASM binaries, and the ORT .mjs worker
  // modules (e.g. ort-wasm-simd-threaded.jsep.mjs) required by the WebGPU backend.
  f => f === 'transformers.min.js' || f.endsWith('.wasm') || f.endsWith('.mjs'),
);

// ── kokoro-js ─────────────────────────────────────────────────────────────────
console.log('\n[kokoro]');
await cpFile(
  join(NM, 'kokoro-js', 'dist', 'kokoro.web.js'),
  join(VENDOR, 'kokoro', 'kokoro.web.js'),
);

console.log('\n✅  vendor assets ready in public/vendor/\n');
