/**
 * Serves the browser runtime assets (/vendor/ort, /vendor/vad, /vendor/transformers,
 * /vendor/kokoro) straight out of the installed dependencies, so nothing has to be
 * copied or downloaded from a CDN. Mirrors scripts/copy-vendor.mjs.
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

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
  { mount: 'ort', pkg: 'onnxruntime-web', dir: 'dist', allow: f => f === 'ort.wasm.min.js' || f.startsWith('ort-wasm') },
  { mount: 'vad', pkg: '@ricky0123/vad-web', dir: 'dist',
    allow: f => ['bundle.min.js', 'vad.worklet.bundle.min.js', 'silero_vad_legacy.onnx'].includes(f) },
  { mount: 'transformers', pkg: '@huggingface/transformers', dir: 'dist',
    allow: f => f === 'transformers.min.js' || f.endsWith('.wasm') || f.endsWith('.mjs') },
  { mount: 'kokoro', pkg: 'kokoro-js', dir: 'dist', allow: f => f === 'kokoro.web.js' },
];

/** @returns {import('express').Router} */
export function createVendorRouter() {
  const router = express.Router();
  for (const { mount, pkg, dir, allow } of SOURCES) {
    const root = findPackageDir(pkg);
    if (!root) {
      console.warn(`[tz-voice-chat] ${pkg} is not installed — /vendor/${mount}/* will 404`);
      continue;
    }
    const base = path.join(root, dir);
    router.use(`/${mount}`, (req, res, next) => {
      const name = decodeURIComponent(req.path.slice(1));
      if (!name || name.includes('/') || name.includes('..') || !allow(name)) return next();
      res.sendFile(path.join(base, name), { maxAge: '1d' }, (err) => { if (err) next(); });
    });
  }
  return router;
}
