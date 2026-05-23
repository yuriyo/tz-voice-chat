export function createWebSpeechTtsQueue({ voice = '', rate = 1, pitch = 1, onPlayStart } = {}) {
  const queue = [];
  let speaking = false;
  let activeUtterance = null;
  let playStartFired = false;

  function resolveVoice() {
    if (!voice) return null;
    const voices = speechSynthesis.getVoices();
    return voices.find(v => v.name === voice || v.voiceURI === voice) ?? null;
  }

  function pump() {
    if (speaking || queue.length === 0) return;
    speaking = true;
    const text = queue.shift();
    const utterance = new SpeechSynthesisUtterance(text);
    const resolved = resolveVoice();
    if (resolved) utterance.voice = resolved;
    utterance.rate = rate;
    utterance.pitch = pitch;
    activeUtterance = utterance;
    utterance.onstart = () => {
      if (!playStartFired) { playStartFired = true; onPlayStart?.(); }
    };
    utterance.onend = () => {
      activeUtterance = null;
      speaking = false;
      pump();
    };
    utterance.onerror = (e) => {
      console.error('[WebSpeech TTS] error', e.error);
      activeUtterance = null;
      speaking = false;
      pump();
    };
    speechSynthesis.speak(utterance);
  }

  return {
    enqueue(text) {
      if (!text?.trim()) return;
      queue.push(text);
      pump();
    },
    cancel() {
      queue.length = 0;
      speechSynthesis.cancel();
      activeUtterance = null;
      speaking = false;
      playStartFired = false;
    },
    async finished() {
      while (speaking || queue.length > 0) {
        await new Promise(r => setTimeout(r, 100));
      }
    }
  };
}
