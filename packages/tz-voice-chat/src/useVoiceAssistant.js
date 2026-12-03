import { useCallback, useEffect, useRef, useState } from 'react';
import { TZVoiceChat } from './TZVoiceChat.js';
import { sendChatRequest } from './api/serverChat.js';
import { createLocalChatStream } from './api/localChat.js';
import { getVendorBase, setVendorBase } from './modules/assets.js';
import { schemaDefaults } from '../shared/settingsSchema.js';

// ── Phones, crash-loop guard, breadcrumbs ───────────────────────────────────
// On phones the browser may kill the tab when loading the models uses too much memory, then reload
// it — which starts the same load again, forever. We count page starts that never finished loading;
// after a few of them (2 on a phone, 3 elsewhere) within 10 minutes the heavy local models are
// switched off ("safe mode") until the user chooses to retry. A breadcrumb records the stage the page
// reached, so after a restart we can tell the user WHERE it died (a crash leaves no error to read).
const BOOT_KEY = 'tz-voice-chat:boot';
const STAGE_KEY = 'tz-voice-chat:stage';
const ALLOW_LOCAL_KEY = 'tz-voice-chat:allowLocalLlm';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
};
const stage = (s) => store.set(STAGE_KEY, { s, at: Date.now() });

/** Phone-class device. `?phone=1` / `?phone=0` overrides it (handy for testing on a desktop). */
const isPhone = () => {
  if (typeof navigator === 'undefined') return false;
  const forced = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('phone') : null;
  if (forced === '1') return true;
  if (forced === '0') return false;
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
};
const safeAfter = () => (isPhone() ? 2 : 3);

function registerBoot() {
  const now = Date.now();
  const prev = store.get(BOOT_KEY);
  const unfinished = prev && !prev.done && now - prev.at < 10 * 60 * 1000;
  const lastStage = unfinished ? store.get(STAGE_KEY)?.s ?? null : null;
  const attempts = unfinished ? prev.attempts + 1 : 1;
  // Once in safe mode, stay there until the user chooses "Retry full load".
  const safe = Boolean(prev?.safe) || attempts >= safeAfter();
  store.set(BOOT_KEY, { attempts: prev?.safe ? prev.attempts : attempts, at: now, done: false, safe });
  stage('page started');
  return { attempts, lastStage, safe };
}

// Models load one after another (lower peak memory) on phones. `?stagedLoad=1|0` overrides.
const stagedLoading = () => {
  const forced = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('stagedLoad') : null;
  if (forced === '1') return true;
  if (forced === '0') return false;
  return isPhone();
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
 * @param {boolean} [options.serverless=false] No server at all (e.g. GitHub Pages): use the in-browser defaults
 *                                             (Whisper, Kokoro, SmolLM2) and fetch models from Hugging Face directly.
 * @param {string} [options.vendorBase='/vendor/'] Where the browser runtime files are served from.
 */
export function useVoiceAssistant({ apiBase = '/api', systemPrompt, serverless = false, vendorBase } = {}) {
  // Where model files come from: the server's proxy, or Hugging Face directly when there is no server.
  const modelsUrl = serverless ? 'https://huggingface.co/' : `${apiBase}/models/`;
  if (vendorBase) setVendorBase(vendorBase);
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
  const boot = bootRef.current;
  const bootAttempts = boot.attempts;
  const safeMode = boot.safe;
  const [localLlmBlocked, setLocalLlmBlocked] = useState(false);

  const reload = useCallback(() => setVersion(v => v + 1), []);
  const loadLocalModelAnyway = useCallback(() => { store.set(ALLOW_LOCAL_KEY, true); setVersion(v => v + 1); }, []);

  // Fetch server config, then set up the AI backend and TTS/STT config.
  useEffect(() => {
    let cancelled = false;
    setNote('');
    setLlmProgress(0);

    async function init() {
      let json = null;
      let cfg = {};
      try {
        if (serverless) {
          json = { ...schemaDefaults(), chatProvider: 'local', chatModel: 'SmolLM2-360M-Instruct', chatReady: true, hasApiKey: false, missing: [] };
        } else {
          const res = await fetch(`${apiBase}/config`);
          json = await res.json();
        }
        setInfo(json);
        cfg = {
          ttsProvider:         json.ttsProvider         || 'kokoro',
          ttsVoice:            json.ttsProvider === 'openai' ? (json.openaiTtsVoice || 'alloy')
                                : json.ttsProvider === 'openai-compatible' ? (json.ttsCompatVoice || 'alloy')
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
          modelProxyUrl:       modelsUrl,
          ...(json.systemPrompt ? { systemPrompt: json.systemPrompt } : {}),
        };
      } catch (_) {
        cfg = { ttsProvider: 'kokoro', ttsServerUrl: `${apiBase}/tts`, modelProxyUrl: modelsUrl };
      }
      if (cancelled) return;
      stage('config loaded');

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
          (boot.lastStage ? `It had reached: ${boot.lastStage}. ` : '') +
          'Heavy models are switched off for now: the smallest speech model and the browser voice are used, and the in-browser chat model is not loaded. ' +
          'Pick a cloud chat provider in Settings, or retry the full load.');
      } else if (boot.attempts >= 2 && boot.lastStage) {
        warn.push(`The page restarted before it finished loading (attempt ${boot.attempts}); it had reached: ${boot.lastStage}.`);
      }

      // Phones: the in-browser chat model (SmolLM2) needs far more memory than most phone browsers allow, so it is
      // not loaded automatically; the user can opt in.
      const localBlocked = json?.chatProvider === 'local' && isPhone() && !safeMode && !store.get(ALLOW_LOCAL_KEY);
      setLocalLlmBlocked(localBlocked);
      if (localBlocked) {
        warn.push('The in-browser chat model needs a lot of memory and often makes phone browsers restart the page, so it is not loaded ' +
          'automatically here. Pick a cloud chat provider in Settings (recommended), or load it anyway.');
      }
      setWarnings(warn);

      if (localBlocked) {
        processInputRef.current = async function* () {
          throw new Error('The in-browser chat model is not loaded on phones by default. Choose a cloud chat provider in Settings, or press "Load it anyway".');
        };
        setConfig(cfg);
        setLlmPhase('off');
        setAppLoading(false);
        return;
      }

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
        setNote(serverless
          ? 'Using SmolLM2-360M-Instruct locally in your browser — slow and simple. This demo runs entirely on your device; install tz-voice-chat to use cloud models.'
          : 'Using SmolLM2-360M-Instruct locally in your browser — slow and simple; pick a cloud model in Settings for better answers.');
        const startLlm = () => {
          setLlmPhase('loading');
          stage('chat model: downloading');
          let bucket = -1;
          const worker = new Worker(new URL('./workers/llmWorker.js', import.meta.url), { type: 'module' });
          llmWorkerRef.current = worker;
          worker.onmessage = (e) => {
            if (e.data.type === 'progress') {
              const p = e.data.progress ?? 0;
              setLlmProgress(p);
              if (p >= 0.98) stage('chat model: downloaded, creating the model session (the memory peak)');
              else if (Math.floor(p * 4) !== bucket) { bucket = Math.floor(p * 4); stage(`chat model: downloading (${bucket * 25}%+)`); }
            } else if (e.data.type === 'ready') {
              stage('chat model: ready');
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
          worker.postMessage({ type: 'init', modelProxyUrl: modelsUrl, vendorBase: getVendorBase() });
        };
        // Start the speech models now. On desktop the chat model downloads in parallel; on phones it
        // waits until the speech models are ready, so both are never being set up at the same time
        // (the peak is what gets a tab killed for using too much memory).
        setConfig(cfg);
        if (stagedLoading()) { setLlmPhase('waiting'); stage('waiting for the speech models'); startLlmRef.current = startLlm; } else startLlm();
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
  }, [apiBase, version, serverless]);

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
    if (info && !loadingAll) {
      stage('ready');
      store.set(BOOT_KEY, { attempts: safeMode ? boot.attempts : 0, at: Date.now(), done: true, safe: safeMode });
    }
  }, [info, loadingAll, safeMode, boot.attempts]);

  const retryFullLoad = useCallback(() => {
    store.set(BOOT_KEY, { attempts: 0, at: Date.now(), done: true, safe: false });
    window.location.reload();
  }, []);

  // Poll memory: browser JS heap (Chromium only; excludes WASM/GPU buffers) and server RSS.
  useEffect(() => {
    let stop = false;
    async function poll() {
      const next = {};
      if (typeof performance !== 'undefined' && performance.memory) next.browser = performance.memory.usedJSHeapSize;
      if (!serverless) {
        try {
          const r = await fetch(`${apiBase}/stats`);
          if (r.ok) next.server = (await r.json()).rss;
        } catch (_) {}
      }
      if (!stop) setMemory(next);
    }
    poll();
    const id = setInterval(poll, 3000);
    return () => { stop = true; clearInterval(id); };
  }, [apiBase, serverless]);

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
    localLlmBlocked,
    loadLocalModelAnyway,
    safeMode,
    retryFullLoad,
    reload,
  };
}
