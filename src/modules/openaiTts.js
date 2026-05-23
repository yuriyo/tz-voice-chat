export function createOpenAiTtsQueue({ model = 'tts-1', voice = 'alloy', onPlayStart } = {}) {
  const context = new AudioContext();
  const queue = [];
  let playing = false;
  let currentSource = null;
  let playStartFired = false;

  async function fetchAndDecode(text) {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model, voice }),
    });
    if (!res.ok) throw new Error(`TTS API error ${res.status}: ${await res.text()}`);
    const arrayBuffer = await res.arrayBuffer();
    return await context.decodeAudioData(arrayBuffer);
  }

  async function playBuffer(audioBuffer) {
    await context.resume();
    const source = context.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(context.destination);
    return new Promise((resolve) => {
      source.onended = () => {
        if (currentSource === source) currentSource = null;
        resolve();
      };
      currentSource = source;
      source.start();
      if (!playStartFired) { playStartFired = true; onPlayStart?.(); }
    });
  }

  async function pump() {
    if (playing) return;
    playing = true;
    while (queue.length > 0) {
      const item = queue.shift();
      try {
        const buf = await item;
        if (!buf) continue;
        await playBuffer(buf);
      } catch (err) {
        console.error('[OpenAI TTS] playback error', err);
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
        await new Promise(r => setTimeout(r, 200));
      }
    }
  };
}
