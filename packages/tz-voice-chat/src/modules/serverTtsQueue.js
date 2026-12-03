import { trimSilence } from './audioUtils.js';

export function createServerTtsQueue({ voice = '', speed = 1, onPlayStart, onError, url = '/api/tts' } = {}) {
  const ctx = new AudioContext();
  const queue = [];
  let playing = false;
  let currentSource = null;
  let playStartFired = false;

  async function fetchAndDecode(text) {
    const body = { text };
    if (voice) body.voice = voice;
    if (speed !== 1) body.speed = speed;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`TTS ${res.status}: ${await res.text()}`);
    return trimSilence(ctx, await ctx.decodeAudioData(await res.arrayBuffer()));
  }

  async function playBuffer(buf) {
    await ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    return new Promise(resolve => {
      src.onended = () => { if (currentSource === src) currentSource = null; resolve(); };
      currentSource = src;
      src.start();
      if (!playStartFired) { playStartFired = true; onPlayStart?.(); }
    });
  }

  async function pump() {
    if (playing) return;
    playing = true;
    while (queue.length > 0) {
      const item = queue.shift();
      try { await playBuffer(await item); } catch (err) { console.error('[ServerTTS]', err); onError?.(err?.message || 'Text-to-speech failed.'); }
    }
    playing = false;
  }

  return {
    enqueue(text) {
      if (!text?.trim()) return;
      queue.push(fetchAndDecode(text));
      pump();
    },
    cancel() {
      queue.length = 0;
      if (currentSource) { try { currentSource.stop(); } catch (_) {} currentSource = null; }
      playStartFired = false;
    },
    async finished() {
      while (playing || queue.length > 0) await new Promise(r => setTimeout(r, 100));
    },
  };
}
