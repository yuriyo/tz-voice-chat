/**
 * Serves the browser runtime assets at /vendor/ort, /vendor/vad, /vendor/transformers and
 * /vendor/kokoro: onnxruntime-web (used by the VAD), the VAD, the transformers.js bundle and
 * the browser build of Kokoro. They are same-origin runtime URLs, never loaded from a CDN.
 *
 * Installed copies ship them inside the package (vendor/, created by scripts/bundle-vendor.mjs).
 * In this repository (no vendor/ yet) they fall back to the packages in node_modules.
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bundled = path.resolve(here, '../vendor');

/** Find an installed package's directory by walking up node_modules from this file. */
function findPackageDir(name) {
  let dir = here;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const SOURCES = [
  { mount: 'ort', pkg: 'onnxruntime-web', allow: f => f === 'ort.wasm.min.js' || f.startsWith('ort-wasm') },
  { mount: 'vad', pkg: '@ricky0123/vad-web',
    allow: f => ['bundle.min.js', 'vad.worklet.bundle.min.js', 'silero_vad_legacy.onnx'].includes(f) },
  { mount: 'transformers', pkg: '@huggingface/transformers',
    allow: f => f === 'transformers.min.js' || f.endsWith('.wasm') || f.endsWith('.mjs') },
  { mount: 'kokoro', pkg: 'kokoro-js', allow: f => f === 'kokoro.web.js' },
];

/** @returns {import('express').Router} */
export function createVendorRouter() {
  const router = express.Router();
  for (const { mount, pkg, allow } of SOURCES) {
    const pkgDir = findPackageDir(pkg);
    const dirs = [path.join(bundled, mount), pkgDir && path.join(pkgDir, 'dist')].filter(d => d && fs.existsSync(d));
    if (!dirs.length) {
      console.warn(`[tz-voice-chat] no browser files found for /vendor/${mount}/* — it will 404 (run "npm run build" in the package)`);
      continue;
    }
    router.use(`/${mount}`, (req, res, next) => {
      const name = decodeURIComponent(req.path.slice(1));
      if (!name || name.includes('/') || name.includes('..') || !allow(name)) return next();
      const dir = dirs.find(d => fs.existsSync(path.join(d, name)));
      if (!dir) return next();
      res.sendFile(path.join(dir, name), { maxAge: '1d' }, (err) => { if (err) next(); });
    });
  }
  return router;
}
