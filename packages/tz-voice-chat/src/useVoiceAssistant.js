import { useCallback, useEffect, useRef, useState } from 'react';
import { TZVoiceChat } from './TZVoiceChat.js';
import { sendChatRequest } from './api/serverChat.js';
import { createLocalChatStream } from './api/localChat.js';

// ── Crash-loop guard ────────────────────────────────────────────────────────
// On phones the browser may kill the tab when loading the models uses too much memory, then reload
// it — which starts the same load again, forever. We count page starts that never finished loading;
// after SAFE_MODE_AFTER of them within 10 minutes the heavy local models are switched off.
const BOOT_KEY = 'tz-voice-chat:boot';
const SAFE_MODE_AFTER = 3;
function readBoot() { try { return JSON.parse(localStorage.getItem(BOOT_KEY) || 'null'); } catch (_) { return null; } }
function writeBoot(v) { try { localStorage.setItem(BOOT_KEY, JSON.stringify(v)); } catch (_) {} }
function registerBoot() {
  const now = Date.now();
  const prev = readBoot();
  // Once in safe mode, stay there until the user chooses "Retry full load".
  if (prev?.safe) { writeBoot({ ...prev, at: now, done: false }); return SAFE_MODE_AFTER; }
  const attempts = prev && !prev.done && now - prev.at < 10 * 60 * 1000 ? prev.attempts + 1 : 1;
  writeBoot({ attempts, at: now, done: false });
  return attempts;
}
// Phones load the models one after another (lower peak memory). `?stagedLoad=1` forces this on any device
// (handy for testing); `?stagedLoad=0` turns it off.
const stagedLoading = () => {
  if (typeof navigator === 'undefined') return false;
  const forced = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('stagedLoad') : null;
  if (forced === '1') return true;
  if (forced === '0') return false;
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
};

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
 * On phones the speech models load first and the in-browser chat model after them (lower peak memory),
 * and a page that keeps restarting while loading falls back to light settings (`safeMode`).
 * Also reports `warnings` (not a secure context, no WebGPU) and falls back to CPU Whisper and the
 * browser voice when WebGPU is missing, so the app still works on phones and plain-http pages.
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
  const [warnings, setWarnings] = useState([]);
  const [appliedConfig, setAppliedConfig] = useState(null);
  const [llmPhase, setLlmPhase] = useState('idle'); // idle | waiting | loading | ready | error
  const processInputRef = useRef(null);
  const llmWorkerRef = useRef(null);
  const startLlmRef = useRef(null);
  const bootRef = useRef(null);
  if (bootRef.current === null) bootRef.current = registerBoot();
  const bootAttempts = bootRef.current;
  const safeMode = bootAttempts >= SAFE_MODE_AFTER;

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

      // Environment checks: these features only exist on secure pages (https:// or localhost).
      const warn = [];
      const insecure = typeof window !== 'undefined' && window.isSecureContext === false;
      const noGpu = typeof navigator !== 'undefined' && !navigator.gpu;
      if (insecure) {
        warn.push('This page is not served over HTTPS (or localhost), so the browser blocks the microphone and WebGPU. ' +
          'Typed chat still works; for voice open it over https:// (see "Use it from a phone" in the README).');
      }
      const noMic = typeof navigator === 'undefined' || !navigator.mediaDevices;
      if (noMic) {
        // No microphone on this page: speech recognition cannot be used, so it is not loaded at all.
        cfg = { ...cfg, sttProvider: 'none' };
        warn.push('Speech recognition is not loaded because this page has no microphone. Typed messages and spoken replies still work.');
      }
      if (noGpu) {
        const fallbacks = [];
        if (!noMic && cfg.whisperDevice === 'webgpu') {
          // fp32/fp16 models are too heavy for the CPU path: use the quantised one.
          cfg = { ...cfg, whisperDevice: 'wasm', whisperDtype: 'q8' };
          fallbacks.push('speech recognition runs on the CPU (Whisper, q8)');
        }
        if (cfg.ttsProvider === 'kokoro' && cfg.kokoroBrowserDevice === 'webgpu') {
          cfg = { ...cfg, ttsProvider: 'webspeech', ttsVoice: '' };
          fallbacks.push("replies are spoken with the browser's built-in voice instead of Kokoro");
        }
        if (fallbacks.length) warn.push(`WebGPU is not available here, so ${fallbacks.join(' and ')}.`);
      }
      if (safeMode) {
        if (cfg.sttProvider === 'whisper') cfg = { ...cfg, whisperModel: 'onnx-community/whisper-tiny.en', whisperDtype: 'q8', whisperDevice: 'wasm' };
        if (cfg.ttsProvider === 'kokoro') cfg = { ...cfg, ttsProvider: 'webspeech', ttsVoice: '' };
        warn.push(`This page restarted ${bootAttempts} times before it finished loading — usually the device ran out of memory. ` +
          'Heavy models are switched off for now: the smallest speech model and the browser voice are used, and the in-browser chat model is not loaded. ' +
          'Pick a cloud chat provider in Settings, or retry the full load.');
      }
      setWarnings(warn);

      if (json?.chatProvider === 'local' && safeMode) {
        processInputRef.current = async function* () {
          throw new Error('The in-browser chat model is switched off because this page kept restarting while loading. ' +
            'Choose a cloud chat provider in Settings, or use "Retry full load".');
        };
        setConfig(cfg);
        setAppLoading(false);
        return;
      }

      if (json?.chatProvider === 'local') {
        // In-browser SmolLM2 as the AI backend (no API key needed).
        setAppLoading(true);
        setNote('Using SmolLM2-360M-Instruct locally in your browser — slow and simple; pick a cloud model in Settings for better answers.');
        const startLlm = () => {
          setLlmPhase('loading');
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
              setLlmPhase('ready');
              setAppLoading(false);
            } else if (e.data.type === 'error') {
              setLlmPhase('error');
              setAppLoading(false);
            }
          };
          worker.onerror = () => { setLlmPhase('error'); setAppLoading(false); };
          worker.postMessage({ type: 'init', modelProxyUrl: `${apiBase}/models/` });
        };
        // Start the speech models now. On desktop the chat model downloads in parallel; on phones it
        // waits until the speech models are ready, so both are never being set up at the same time
        // (the peak is what gets a tab killed for using too much memory).
        setConfig(cfg);
        if (stagedLoading()) { setLlmPhase('waiting'); startLlmRef.current = startLlm; } else startLlm();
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
      startLlmRef.current = null;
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

  // Phones: start the in-browser chat model once the speech models have finished loading.
  //
  // `appliedConfig` is set by an effect that runs AFTER the speech pipeline has started initialising for the
  // new config, so the render that follows already reflects whether it is still loading. (Watching `loading`
  // alone fails when there is nothing slow to load — plain-http page, browser voice — because it never changes.)
  useEffect(() => { setAppliedConfig(config); }, [config]);
  useEffect(() => {
    if (startLlmRef.current && appliedConfig === config && !chat.loading) {
      const go = startLlmRef.current;
      startLlmRef.current = null;
      go();
    }
  }, [appliedConfig, config, chat.loading]);

  // Loading finished: this start counts as healthy, so the crash-loop counter resets.
  const loadingAll = chat.loading || appLoading;
  useEffect(() => {
    if (info && !loadingAll) writeBoot({ attempts: safeMode ? SAFE_MODE_AFTER : 0, at: Date.now(), done: true, safe: safeMode });
  }, [info, loadingAll, safeMode]);

  const retryFullLoad = useCallback(() => {
    writeBoot({ attempts: 0, at: Date.now(), done: true, safe: false });
    window.location.reload();
  }, []);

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
    loading: loadingAll,
    missing: info?.missing ?? [],
    warnings,
    llmPhase,
    safeMode,
    retryFullLoad,
    reload,
  };
}
