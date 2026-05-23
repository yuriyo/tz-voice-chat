export async function loadModels(onProgress, { dtype = 'q8', device = 'cpu' } = {}) {
  // Whisper is loaded inside the Web Worker (whisperWorker.js).
  // Only Kokoro is loaded here on the main thread.
  // kokoro.web.js is the browser ESM build; @huggingface/transformers is resolved
  // via the import map (pinned to 3.5.1 — the version kokoro-js@1.2.1 was built against).
  const { env: tfEnv } = await import(/* @vite-ignore */ '/vendor/transformers/transformers.min.js');
  // Proxy all model downloads through our own server (no direct HuggingFace requests from browser).
  tfEnv.remoteHost = '/api/models/';
  // Point ORT WASM loader at our self-hosted copies so no CDN requests are made.
  if (tfEnv?.backends?.onnx?.wasm) tfEnv.backends.onnx.wasm.wasmPaths = '/vendor/transformers/';
  // Suppress ORT "nodes not assigned to preferred EP" warnings where supported.
  if (tfEnv?.onnx) tfEnv.onnx.logSeverityLevel = 3; // 0=verbose 1=info 2=warning 3=error

  const kokoroModule = await import(/* @vite-ignore */ '/vendor/kokoro/kokoro.web.js');
  const { KokoroTTS } = kokoroModule;

  // q4/q8 are ONNX quantised formats for WASM/CPU only.
  // WebGPU needs a float dtype — promote automatically.
  let resolvedDtype = dtype;
  if (device === 'webgpu' && (dtype === 'q4' || dtype === 'q8')) {
    console.warn(`[modelLoader] dtype "${dtype}" is not supported on WebGPU — using "fp32" instead.`);
    resolvedDtype = 'fp32';
  }

  // Track running maximum so the bar never goes backward.
  // 'done'/'initiate'/'cache' events have no `progress` field and would reset to 0
  // if used naively. Cap at 0.99 so the bar visibly jumps to 100% on completion.
  let maxFraction = 0;
  const progressCb = (data) => {
    if (typeof data?.progress === 'number') {
      maxFraction = Math.max(maxFraction, data.progress / 100);
      onProgress?.('kokoro', Math.min(0.99, maxFraction));
    }
  };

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
      console.warn(`[modelLoader] Kokoro failed on device "${device}" (${err?.message}) — falling back to WASM.`);
      maxFraction = 0; // reset progress for retry
      kokoro = await tryLoad('wasm', dtype);
    } else {
      throw err;
    }
  }

  // Guarantee 100% once the model is ready (covers cache-hit paths where no
  // progress events fire and the bar would otherwise stay at 0%).
  onProgress?.('kokoro', 1.0);

  return { kokoro };
}
