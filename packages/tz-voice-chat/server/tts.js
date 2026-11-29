/**
 * server/tts.js — Kokoro TTS running in Node.js via kokoro-js.
 *
 * The model is loaded once and kept in memory for the life of the process.
 * Call loadKokoro() at startup for eager pre-loading; generateWav() lazy-loads
 * on demand if the startup call was skipped.
 *
 * Adding a new provider in the future:
 *   Just add another export or another branch in server/index.js — this module
 *   stays Kokoro-only and the server routes to whichever backend it needs.
 */


let DTYPE         = process.env.KOKORO_DTYPE  || 'q8';
let DEVICE        = process.env.KOKORO_DEVICE || 'cpu';   // Node onnxruntime: cpu
let DEFAULT_VOICE = process.env.KOKORO_VOICE  || 'af_bella';

/** Override the env-derived defaults (call before the model is first loaded). */
export function configureKokoro({ dtype, device, voice } = {}) {
  if (dtype) DTYPE = dtype;
  if (device) DEVICE = device;
  if (voice) DEFAULT_VOICE = voice;
}

let _model       = null;
let _loadPromise = null;

/**
 * kokoro-js is an OPTIONAL extra, needed only for server-side Kokoro. It is not installed with
 * tz-voice-chat because its dependency chain (onnxruntime-node) runs an install script that downloads
 * binaries at install time. Install it yourself if you want this provider.
 */
async function importKokoro() {
  try {
    return await import('kokoro-js');
  } catch (err) {
    if (err.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find (package|module)/.test(err.message)) {
      throw new Error('Server-side Kokoro needs the optional "kokoro-js" package: run "npm install kokoro-js" ' +
        '(on Linux x64 use "ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm install kokoro-js"). ' +
        'Or pick Kokoro in the browser, OpenAI, ElevenLabs or Web Speech in Settings.');
    }
    throw err;
  }
}

/** Drop the loaded model so the next load picks up new dtype/device settings. */
export function resetKokoro() {
  _model = null;
  _loadPromise = null;
}

/**
 * Start loading (or return the already-loaded) Kokoro model.
 * Safe to call multiple times — returns the same Promise until the model is
 * ready, then resolves immediately on every subsequent call.
 * @returns {Promise<KokoroTTS>}
 */
export function loadKokoro() {
  if (_model)       return Promise.resolve(_model);
  if (_loadPromise) return _loadPromise;

  console.log(`[Kokoro] Loading model (dtype=${DTYPE}) …`);

  _loadPromise = importKokoro().then(({ KokoroTTS }) => KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-ONNX', {
    dtype:  DTYPE,
    device: DEVICE,
  })).then(model => {
    _model       = model;
    _loadPromise = null;
    console.log('[Kokoro] Model ready.');
    return _model;
  }).catch(err => {
    _loadPromise = null;
    throw err;
  });

  return _loadPromise;
}

/**
 * Generate speech and return a complete WAV file as a Node.js Buffer.
 * @param {string} text
 * @param {string} [voice]
 * @param {number} [speed] speech-rate multiplier (default 1)
 * @returns {Promise<Buffer>}
 */
export async function generateWav(text, voice = DEFAULT_VOICE, speed = 1) {
  const tts    = await loadKokoro();
  const result = await tts.generate(text, { voice, speed });

  // kokoro-js returns { audio: Float32Array, sampling_rate: number }
  const samples    = result?.audio ?? result;
  const sampleRate = result?.sampling_rate ?? result?.samplingRate ?? 24000;

  return encodePcmWav(samples, sampleRate);
}

/**
 * Encode a mono Float32Array as a standard 16-bit PCM WAV file.
 * @param {Float32Array} samples
 * @param {number} sampleRate
 * @returns {Buffer}
 */
function encodePcmWav(samples, sampleRate) {
  const numSamples = samples.length;
  const blockAlign = 2;                     // 1 channel × 2 bytes (16-bit)
  const byteRate   = sampleRate * blockAlign;
  const dataSize   = numSamples * blockAlign;
  const buf        = Buffer.allocUnsafe(44 + dataSize);

  // RIFF chunk descriptor
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');

  // fmt sub-chunk
  buf.write('fmt ',  12, 'ascii');
  buf.writeUInt32LE(16,         16);  // chunk size (PCM = 16)
  buf.writeUInt16LE(1,          20);  // audio format: PCM
  buf.writeUInt16LE(1,          22);  // num channels: mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate,   28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(16,         34);  // bits per sample

  // data sub-chunk
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  // Convert float32 → int16 PCM
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7FFF), offset);
    offset += 2;
  }

  return buf;
}
