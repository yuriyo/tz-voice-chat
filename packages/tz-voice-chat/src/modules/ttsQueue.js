import { trimSilence } from './audioUtils.js';

export function createTtsQueue(kokoro, { voice = 'af_bella', speed = 1, onPlayStart } = {}) {
  const context = new AudioContext();
  const queue = [];
  let playing = false;
  let currentSource = null;
  let playStartFired = false;

  async function decodeAudio(result) {
    if (result instanceof AudioBuffer) return trimSilence(context, result);
    const raw = result?.audio ?? result;
    if (raw instanceof ArrayBuffer) return trimSilence(context, await context.decodeAudioData(raw.slice(0)));
    if (raw instanceof Float32Array) {
      const sampleRate = result?.samplingRate ?? 24000;
      const buffer = context.createBuffer(1, raw.length, sampleRate);
      buffer.copyToChannel(raw, 0);
      return trimSilence(context, buffer);
    }
    throw new Error('Unsupported TTS payload');
  }

  async function playAudioBuffer(audioBuffer) {
    await context.resume();
    const source = context.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(context.destination);
    return new Promise(resolve => {
      source.onended = () => { if (currentSource === source) currentSource = null; resolve(); };
      currentSource = source;
      source.start();
      if (!playStartFired) { playStartFired = true; onPlayStart?.(); }
    });
  }

  async function pumpQueue() {
    if (playing) return;
    playing = true;
    while (queue.length > 0) {
      const item = queue.shift();
      try { const buf = await item; if (buf) await playAudioBuffer(buf); }
      catch (err) { console.error('[TtsQueue]', err); }
    }
    playing = false;
  }

  return {
    enqueue(text) {
      queue.push(kokoro.generate(text, { voice, speed }).then(decodeAudio));
      pumpQueue();
    },
    cancel() {
      queue.length = 0;
      playStartFired = false;
      if (currentSource) { try { currentSource.stop(); } catch (_) {} currentSource = null; }
    },
    async finished() {
      while (playing || queue.length > 0) await new Promise(r => setTimeout(r, 200));
    },
  };
}
