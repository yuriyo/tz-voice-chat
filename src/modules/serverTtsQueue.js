/**
 * serverTtsQueue — generic client-side queue for server-backed TTS.
 *
 * Calls POST /api/tts { text, voice? } and plays the returned audio through
 * the Web Audio API.  The server decides which engine to use (Kokoro, OpenAI,
 * ElevenLabs, …) based on its TTS_PROVIDER env var, so this module never
 * needs to change when a new backend is added.
 *
 * Contract with the server:
 *   Request:  POST /api/tts   { text: string, voice?: string }
 *   Response: audio/wav | audio/mpeg  (anything AudioContext.decodeAudioData accepts)
 */
export function createServerTtsQueue({ voice = '', onPlayStart } = {}) {
  const ctx          = new AudioContext();
  const queue        = [];
  let   playing      = false;
  let   currentSource = null;
  let   playStartFired = false;

  async function fetchAndDecode(text) {
    const body = { text };
    if (voice) body.voice = voice;

    const res = await fetch('/api/tts', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`TTS ${res.status}: ${await res.text()}`);
    return ctx.decodeAudioData(await res.arrayBuffer());
  }

  async function playBuffer(buf) {
    await ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    return new Promise(resolve => {
      src.onended = () => {
        if (currentSource === src) currentSource = null;
        resolve();
      };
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
      try {
        await playBuffer(await item);
      } catch (err) {
        console.error('[ServerTTS] playback error:', err);
      }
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
      if (currentSource) {
        try { currentSource.stop(); } catch (_) {}
        currentSource = null;
      }
      playStartFired = false;
    },
    async finished() {
      while (playing || queue.length > 0) {
        await new Promise(r => setTimeout(r, 100));
      }
    },
  };
}
