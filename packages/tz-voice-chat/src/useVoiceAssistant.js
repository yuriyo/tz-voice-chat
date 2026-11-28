import { useCallback, useEffect, useRef, useState } from 'react';
import { TZVoiceChat } from './TZVoiceChat.js';
import { sendChatRequest } from './api/serverChat.js';
import { createLocalChatStream } from './api/localChat.js';

/**
 * useVoiceAssistant — batteries-included wrapper around TZVoiceChat that talks to the
 * `tz-voice-chat/server` router:
 *
 *   1. fetches `<apiBase>/config` and maps it into TZVoiceChat options,
 *   2. picks the chat backend from the configured provider: the server proxy
 *      (OpenRouter / Hugging Face), an in-browser SmolLM2 model ("local"), or none —
 *      in which case sending a message reports that setup is incomplete,
 *   3. exposes which required settings are still missing,
 *   4. polls memory usage (browser JS heap + server RSS),
 *   5. stops listening when Esc is pressed.
 *
 * Call `reload()` after settings change to re-read the config and re-initialise.
 *
 * @param {object} [options]
 * @param {string} [options.apiBase='/api']   Where the server router is mounted.
 * @param {string} [options.systemPrompt]     Fallback system prompt (the saved setting wins).
 */
export function useVoiceAssistant({ apiBase = '/api', systemPrompt } = {}) {
  const [appLoading, setAppLoading] = useState(true);
  const [llmProgress, setLlmProgress] = useState(0);
  const [note, setNote] = useState('');
  const [config, setConfig] = useState({});
  const [info, setInfo] = useState(null);
  const [memory, setMemory] = useState({});
  const [version, setVersion] = useState(0);
  const processInputRef = useRef(null);
  const llmWorkerRef = useRef(null);

  const reload = useCallback(() => setVersion(v => v + 1), []);

  // Fetch server config, then set up the AI backend and TTS/STT config.
  useEffect(() => {
    let cancelled = false;
    setNote('');
    setLlmProgress(0);

    async function init() {
      let json = null;
      let cfg = {};
      try {
        const res = await fetch(`${apiBase}/config`);
        json = await res.json();
        setInfo(json);
        cfg = {
          ttsProvider:         json.ttsProvider         || 'kokoro',
          ttsVoice:            json.ttsProvider === 'openai' ? (json.openaiTtsVoice || 'alloy')
                                : json.ttsProvider === 'elevenlabs' ? json.elevenlabsVoiceId
                                : json.ttsProvider === 'webspeech' ? (json.webSpeechVoice || '')
                                : (json.kokoroVoice || 'af_bella'),
          ttsSpeed:            json.kokoroSpeed ?? 1,
          ttsServerUrl:        `${apiBase}/tts`,
          ttsSpeechRate:       json.webSpeechRate  ?? 1,
          ttsSpeechPitch:      json.webSpeechPitch ?? 1,
          sttProvider:         json.sttProvider === 'elevenlabs' || json.sttProvider === 'openai' ? 'server' : 'whisper',
          sttServerUrl:        `${apiBase}/stt`,
          whisperModel:        json.whisperModel        || 'onnx-community/whisper-tiny.en',
          whisperDtype:        json.whisperDtype        || 'q8',
          whisperDevice:       json.whisperDevice       || 'wasm',
          kokoroDtype:         json.kokoroDtype         || 'q8',
          kokoroBrowserDevice: json.kokoroBrowserDevice || 'wasm',
          modelProxyUrl:       `${apiBase}/models/`,
          ...(json.systemPrompt ? { systemPrompt: json.systemPrompt } : {}),
        };
      } catch (_) {
        cfg = { ttsProvider: 'kokoro', ttsServerUrl: `${apiBase}/tts`, modelProxyUrl: `${apiBase}/models/` };
      }
      if (cancelled) return;

      if (json?.chatProvider === 'local') {
        // In-browser SmolLM2 as the AI backend (no API key needed).
        setAppLoading(true);
        setNote('Using SmolLM2-360M-Instruct locally in your browser — slow and simple; pick a cloud model in Settings for better answers.');
        const worker = new Worker(new URL('./workers/llmWorker.js', import.meta.url), { type: 'module' });
        llmWorkerRef.current = worker;
        worker.onmessage = (e) => {
          if (e.data.type === 'progress') setLlmProgress(e.data.progress ?? 0);
          else if (e.data.type === 'ready') {
            setLlmProgress(1);
            processInputRef.current = async function* (text, history, signal) {
              const { stream } = createLocalChatStream(worker, history, signal);
              yield* stream();
            };
            setConfig(cfg);
            setAppLoading(false);
          } else if (e.data.type === 'error') {
            setAppLoading(false);
          }
        };
        worker.onerror = () => setAppLoading(false);
        // Start the speech models now, in parallel with the LLM download.
        setConfig(cfg);
        worker.postMessage({ type: 'init', modelProxyUrl: `${apiBase}/models/` });
        return;
      }

      if (json?.hasApiKey) {
        // Server-side LLM proxy — stream response tokens directly.
        processInputRef.current = async function* (text, history, signal) {
          const { stream } = await sendChatRequest(history, signal, `${apiBase}/chat`);
          yield* stream();
        };
      } else {
        processInputRef.current = async function* () {
          throw new Error('The chat model is not configured yet — open Settings and choose a provider.');
        };
      }
      setConfig(cfg);
      setAppLoading(false);
    }
    init();
    return () => {
      cancelled = true;
      llmWorkerRef.current?.terminate();
      llmWorkerRef.current = null;
    };
  }, [apiBase, version]);

  const chat = TZVoiceChat({
    processInput: async function* (text, history, signal) {
      if (processInputRef.current) yield* processInputRef.current(text, history, signal);
    },
    ...(systemPrompt ? { systemPrompt } : {}),
    ...config,
  });

  // Poll memory: browser JS heap (Chromium only; excludes WASM/GPU buffers) and server RSS.
  useEffect(() => {
    let stop = false;
    async function poll() {
      const next = {};
      if (typeof performance !== 'undefined' && performance.memory) next.browser = performance.memory.usedJSHeapSize;
      try {
        const r = await fetch(`${apiBase}/stats`);
        if (r.ok) next.server = (await r.json()).rss;
      } catch (_) {}
      if (!stop) setMemory(next);
    }
    poll();
    const id = setInterval(poll, 3000);
    return () => { stop = true; clearInterval(id); };
  }, [apiBase]);

  // Esc stops listening (closes the mic, cancels any in-progress response).
  const { micEnabled, stopListening } = chat;
  useEffect(() => {
    if (!micEnabled) return;
    const onKeyDown = (e) => { if (e.key === 'Escape') stopListening(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [micEnabled, stopListening]);

  return {
    chat,
    info,
    config,
    memory,
    llmProgress,
    note,
    loading: chat.loading || appLoading,
    missing: info?.missing ?? [],
    reload,
  };
}
