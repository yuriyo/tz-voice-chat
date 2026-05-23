export function createTtsQueue(kokoro, { voice = 'af_bella', onPlayStart } = {}) {
  const context = new AudioContext();
  const queue = [];
  let playing = false;
  let currentSource = null;
  let playStartFired = false;

  async function decodeAudio(result) {
    if (result instanceof AudioBuffer) {
      return result;
    }

    const raw = result?.audio ?? result;
    if (raw instanceof ArrayBuffer) {
      return await context.decodeAudioData(raw.slice(0));
    }

    if (raw instanceof Float32Array) {
      const sampleRate = result?.samplingRate ?? 24000;
      const buffer = context.createBuffer(1, raw.length, sampleRate);
      buffer.copyToChannel(raw, 0);
      return buffer;
    }

    throw new Error('Unsupported TTS payload');
  }

  async function playAudioBuffer(audioBuffer) {
    await context.resume();
    const source = context.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(context.destination);
    return new Promise((resolve) => {
      source.onended = () => {
        if (currentSource === source) {
          currentSource = null;
        }
        resolve();
      };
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
      try {
        const audioBuffer = await item;
        if (!audioBuffer) continue;
        await playAudioBuffer(audioBuffer);
      } catch (err) {
        console.error('TTS playback error', err);
      }
    }
    playing = false;
  }

  return {
    enqueue: async (text) => {
      const payload = kokoro.generate(text, { voice });
      const audioPromise = payload.then(decodeAudio);
      queue.push(audioPromise);
      pumpQueue();
    },
    cancel: () => {
      queue.length = 0;
      if (currentSource) {
        try {
          currentSource.stop();
        } catch (ignored) {}
        currentSource = null;
      }
    },
    finished: async () => {
      while (playing || queue.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
  };
}
