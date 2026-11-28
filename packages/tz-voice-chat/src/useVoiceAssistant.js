import { useEffect, useRef, useState } from 'react';
import { TZVoiceChat } from './TZVoiceChat.js';
import { sendChatRequest } from './api/serverChat.js';
import { createLocalChatStream } from './api/localChat.js';

/**
 * useVoiceAssistant — batteries-included wrapper around TZVoiceChat that talks to the
 * `tz-voice-chat/server` router:
 *
 *   1. fetches `<apiBase>/config` and maps it into TZVoiceChat options,
 *   2. uses the server chat proxy (`<apiBase>/chat`) when the server has an API key,
 *      otherwise loads SmolLM2-360M in the browser as the LLM,
 *   3. polls memory usage (browser JS heap + server RSS),
 *   4. stops listening when Esc is pressed.
 *
 * @param {object} [options]
 * @param {string} [options.apiBase='/api']   Where the server router is mounted.
 * @param {string} [options.systemPrompt]     Forwarded to TZVoiceChat.
 * @returns {{
 *   chat: ReturnType<typeof TZVoiceChat>,  // the full TZVoiceChat API
 *   info: object|null,                     // raw /config response
 *   config: object,                        // effective TZVoiceChat options derived from it
 *   memory: {browser?: number, server?: number},  // bytes
 *   llmProgress: number,                   // 0–1 local-LLM download progress
 *   note: string,                          // e.g. "No API key — using SmolLM2…"
 *   loading: boolean,                      // models and/or LLM still loading
 * }}
 */
export function useVoiceAssistant({ apiBase = '/api', systemPrompt } = {}) {
  const [appLoading, setAppLoading] = useState(true);
  const [llmProgress, setLlmProgress] = useState(0);
  const [note, setNote] = useState('');
  const [config, setConfig] = useState({});
  const [info, setInfo] = useState(null);
  const [memory, setMemory] = useState({});
  const processInputRef = useRef(null);
  const llmWorkerRef = useRef(null);

  // Fetch server config once, then set up the AI backend and TTS/STT config.
  useEffect(() => {
    let cancelled = false;
    async function init() {
      let hasApiKey = true;
      let cfg = {};
      try {
        const res = await fetch(`${apiBase}/config`);
        const json = await res.json();
        hasApiKey = json.hasApiKey;
        setInfo(json);
        cfg = {
          ttsProvider:         json.ttsProvider         || 'server-kokoro',
          ttsVoice:            json.ttsProvider === 'openai' ? (json.openaiTtsVoice || 'alloy') : (json.kokoroVoice || 'af_bella'),
          ttsServerUrl:        `${apiBase}/tts`,
          ttsSpeed:            json.kokoroSpeed ?? 1,
          ttsSpeechRate:       json.webSpeechRate  ?? 1,
          ttsSpeechPitch:      json.webSpeechPitch ?? 1,
          whisperModel:        json.whisperModel        || 'onnx-community/whisper-tiny.en',
          whisperDtype:        json.whisperDtype        || 'q8',
          whisperDevice:       json.whisperDevice       || 'cpu',
          kokoroDtype:         json.kokoroDtype         || 'q8',
          kokoroBrowserDevice: json.kokoroBrowserDevice || 'wasm',
          modelProxyUrl:       `${apiBase}/models/`,
        };
      } catch (_) {
        cfg = { ttsProvider: 'server-kokoro', ttsServerUrl: `${apiBase}/tts`, modelProxyUrl: `${apiBase}/models/` };
      }
      if (cancelled) return;

      if (hasApiKey) {
        // Server-side LLM proxy — stream response tokens directly.
        processInputRef.current = async function* (text, history, signal) {
          const { stream } = await sendChatRequest(history, signal, `${apiBase}/chat`);
          yield* stream();
        };
        setConfig(cfg);
        setAppLoading(false);
      } else {
        // No API key — load SmolLM2 in-browser as the AI backend.
        setNote('No API key — using SmolLM2-360M-Instruct locally in your browser.');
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
        worker.postMessage({ type: 'init', modelProxyUrl: `${apiBase}/models/` });
      }
    }
    init();
    return () => {
      cancelled = true;
      llmWorkerRef.current?.terminate();
    };
  }, [apiBase]);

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
  };
}
