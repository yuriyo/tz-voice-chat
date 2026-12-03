import { createProgressAggregator } from './progress.js';
import { installModelCache } from './idbCache.js';
import { getVendorBase } from './assets.js';

export async function loadModels(onProgress, {
  dtype = 'q8',
  device = 'cpu',
  modelProxyUrl = '/api/models/',
} = {}) {
  // Whisper is loaded inside the Web Worker (whisperWorker.js).
  // Only Kokoro is loaded here on the main thread.
  const { env: tfEnv } = await import(/* @vite-ignore */ `${getVendorBase()}transformers/transformers.min.js`);
  tfEnv.remoteHost = modelProxyUrl;
  installModelCache(tfEnv); // plain-http pages have no Cache API: keep models in IndexedDB instead
  if (tfEnv?.backends?.onnx?.wasm) tfEnv.backends.onnx.wasm.wasmPaths = `${getVendorBase()}transformers/`;
  if (tfEnv?.onnx) tfEnv.onnx.logSeverityLevel = 3;

  const kokoroModule = await import(/* @vite-ignore */ `${getVendorBase()}kokoro/kokoro.web.js`);
  const { KokoroTTS } = kokoroModule;

  let resolvedDtype = dtype;
  if (device === 'webgpu' && (dtype === 'q4' || dtype === 'q8')) {
    console.warn(`[modelLoader] dtype "${dtype}" not supported on WebGPU — using "fp32".`);
    resolvedDtype = 'fp32';
  }

  // One smooth, monotonic fraction across all downloaded files (reset when we retry on another device).
  let progressCb = createProgressAggregator((f) => onProgress?.('kokoro', f));

  async function tryLoad(dev, dt) {
    return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-ONNX', {
      dtype: dt,
      device: dev,
      progress_callback: progressCb,
    });
  }

  let kokoro;
  try {
    kokoro = await tryLoad(device, resolvedDtype);
  } catch (err) {
    if (device !== 'wasm') {
      console.warn(`[modelLoader] Kokoro on "${device}" failed (${err?.message}) — falling back to WASM.`);
      progressCb = createProgressAggregator((f) => onProgress?.('kokoro', f));
      kokoro = await tryLoad('wasm', dtype);
    } else {
      throw err;
    }
  }

  onProgress?.('kokoro', 1.0);
  return { kokoro };
}
