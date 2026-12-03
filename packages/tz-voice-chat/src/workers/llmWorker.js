// Local LLM Web Worker — HuggingFaceTB/SmolLM2-360M-Instruct (q4, ~200 MB).
// Used when no server-side API key is configured.
// Loads transformers.js from self-hosted vendor copy; no CDN requests.

import { createProgressAggregator } from '../modules/progress.js';
import { installModelCache } from '../modules/idbCache.js';

let generator = null;
let HFTextStreamer = null;

self.onmessage = async (event) => {
  const { type, messages, modelProxyUrl } = event.data;
  const vendorBase = event.data.vendorBase || '/vendor/';

  if (type === 'init') {
    try {
      const { pipeline, TextStreamer, env } = await import(
        /* @vite-ignore */ `${vendorBase}transformers/transformers.min.js`
      );
      // Route all model downloads through our own server proxy.
      env.remoteHost = modelProxyUrl || '/api/models/';
      installModelCache(env);
      if (env?.backends?.onnx?.wasm) env.backends.onnx.wasm.wasmPaths = `${vendorBase}transformers/`;
      HFTextStreamer = TextStreamer;
      generator = await pipeline(
        'text-generation',
        'HuggingFaceTB/SmolLM2-360M-Instruct',
        {
          dtype: 'q4',
          progress_callback: createProgressAggregator((progress) => self.postMessage({ type: 'progress', progress })),
        }
      );
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err?.message ?? err) });
    }
    return;
  }

  if (type === 'generate') {
    if (!generator || !HFTextStreamer) {
      self.postMessage({ type: 'done' });
      return;
    }
    try {
      const streamer = new HFTextStreamer(generator.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (token) => {
          self.postMessage({ type: 'token', text: token });
        },
      });
      // Pass messages array directly — the pipeline applies the chat template internally.
      await generator(messages, {
        max_new_tokens: 150,
        do_sample: false,
        streamer,
      });
      self.postMessage({ type: 'done' });
    } catch (err) {
      console.error('[LLM worker] generate error:', err);
      self.postMessage({ type: 'done' }); // always end the stream so the app unblocks
    }
  }
};
