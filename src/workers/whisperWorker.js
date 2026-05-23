let whisperPipeline = null;
// Serial queue — ensures transcriptions run one at a time even if onSpeechEnd fires
// rapidly (e.g. two short utterances back-to-back).
let processingChain = Promise.resolve();

self.onmessage = async (event) => {
  const { type, audio } = event.data;

  if (type === 'init') {
    const model = event.data.model || 'onnx-community/whisper-tiny.en';
    const device = event.data.device || 'cpu';
    // q4/q8 are WASM-only quantized formats; WebGPU needs fp32 (or fp16)
    let dtype = event.data.dtype || 'q8';
    if (device === 'webgpu' && (dtype === 'q4' || dtype === 'q8')) {
      console.warn(`[Whisper worker] dtype "${dtype}" not supported on WebGPU — using "fp32" instead.`);
      dtype = 'fp32';
    }
    // Load transformers.js from self-hosted vendor copy. Workers don't inherit the
    // main thread's import map, so we import directly by URL. @vite-ignore prevents
    // Vite from trying to bundle this at build time.
    try {
      const { pipeline, env } = await import(/* @vite-ignore */ '/vendor/transformers/transformers.min.js');
      // Route all model downloads through our own server proxy.
      env.remoteHost = '/api/models/';
      if (env?.backends?.onnx?.wasm) env.backends.onnx.wasm.wasmPaths = '/vendor/transformers/';
      whisperPipeline = await pipeline('automatic-speech-recognition', model, {
        dtype,
        device,
        // progress_callback receives { status, name, file, progress (0-100), loaded, total }
        progress_callback: ({ status, progress } = {}) => {
          self.postMessage({ type: 'progress', status, progress: (progress ?? 0) / 100 });
        }
      });
      self.postMessage({ type: 'ready' });
    } catch (err) {
      // Forward the error to the main thread so the app doesn't hang on "loading" forever.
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
        // whisper-tiny.en is English-only; newer transformers.js throws if you
        // pass `language` or `task` to an English-only model.
        const result = await whisperPipeline(audio);
        console.log('[Whisper worker] result:', result);
        // Handle both {text} and [{text}] output shapes across transformers.js versions.
        const text = result?.text ?? result?.[0]?.text ?? '';
        console.log('[Whisper worker] transcript text:', JSON.stringify(text));
        self.postMessage({ type: 'transcript', text });
      } catch (err) {
        console.error('[Whisper worker] transcription error:', err);
        self.postMessage({ type: 'transcript', text: '' });
      }
    });
  }
};
