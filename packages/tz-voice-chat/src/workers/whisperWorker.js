import { createProgressAggregator } from '../modules/progress.js';
import { installModelCache } from '../modules/idbCache.js';

let whisperPipeline = null;
let processingChain = Promise.resolve();

self.onmessage = async (event) => {
  const { type, audio } = event.data;

  if (type === 'init') {
    const model = event.data.model || 'onnx-community/whisper-tiny.en';
    // In the browser transformers.js accepts only 'wasm' | 'webgpu'; 'cpu' is the legacy name for wasm.
    const requested = event.data.device || 'wasm';
    const device = requested === 'cpu' ? 'wasm' : requested;
    const remoteHost = event.data.modelProxyUrl || '/api/models/';
    const vendorBase = event.data.vendorBase || '/vendor/';
    let dtype = event.data.dtype || 'q8';
    if (device === 'webgpu' && (dtype === 'q4' || dtype === 'q8')) {
      console.warn(`[Whisper worker] dtype "${dtype}" not supported on WebGPU — using "fp32".`);
      dtype = 'fp32';
    }
    try {
      const { pipeline, env } = await import(/* @vite-ignore */ `${vendorBase}transformers/transformers.min.js`);
      env.remoteHost = remoteHost;
      installModelCache(env); // plain-http pages have no Cache API: keep models in IndexedDB instead
      if (env?.backends?.onnx?.wasm) env.backends.onnx.wasm.wasmPaths = `${vendorBase}transformers/`;
      whisperPipeline = await pipeline('automatic-speech-recognition', model, {
        dtype,
        device,
        // One smooth, monotonic fraction across all downloaded files (not per-file percentages).
        progress_callback: createProgressAggregator((progress) => self.postMessage({ type: 'progress', progress })),
      });
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err?.message ?? err) });
    }
    return;
  }

  if (type === 'transcribe') {
    console.log('[Whisper worker] transcribe — samples:', audio?.length);
    processingChain = processingChain.then(async () => {
      try {
        if (!whisperPipeline) {
          console.warn('[Whisper worker] pipeline not ready, dropping segment');
          self.postMessage({ type: 'transcript', text: '' });
          return;
        }
        const result = await whisperPipeline(audio);
        const text = result?.text ?? result?.[0]?.text ?? '';
        self.postMessage({ type: 'transcript', text });
      } catch (err) {
        console.error('[Whisper worker] transcription error:', err);
        self.postMessage({ type: 'transcript', text: '' });
      }
    });
  }
};
