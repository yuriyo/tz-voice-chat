import { useEffect, useRef, useState } from 'react';
import { createSentenceChunker } from './modules/chunker.js';
import { loadModels } from './modules/modelLoader.js';
import { createTtsQueue } from './modules/ttsQueue.js';
import { createServerTtsQueue } from './modules/serverTtsQueue.js';
import { createWebSpeechTtsQueue } from './modules/webSpeechTts.js';
import { createMicVAD } from './modules/vad.js';
import { encodeWav } from './modules/wav.js';
import { getVendorBase } from './modules/assets.js';

export const STATES = {
  IDLE: 'idle',
  LISTENING: 'listening',
  TRANSCRIBING: 'transcribing',
  THINKING: 'thinking',
  SPEAKING: 'speaking',
};

const DEFAULT_SYSTEM_PROMPT =
  `You are a friendly assistant for quick voice interactions. ` +
  `Provide answers only in the form of a single concise sentence, without any introductory phrases. ` +
  `Don't use any formatting, markdown, emoji, or code blocks — just plain text. ` +
  `The answers will be spoken aloud, so keep them short and natural.`;

/**
 * TZVoiceChat — self-contained React hook for a full voice-chat pipeline.
 *
 * Pipeline: microphone → VAD → Whisper STT → processInput (AI) → TTS
 *
 * @param {object} options
 * @param {AsyncGeneratorFunction} options.processInput
 *   REQUIRED. Called with (text, history, signal) when the user finishes speaking.
 *   Must be an async generator that yields response text tokens/chunks.
 *   `history` is the full [{role,content}] array (system + prior turns + current user message).
 *   `signal` is an AbortSignal that fires when the user interrupts.
 *
 *   Example:
 *     processInput: async function*(text, history, signal) {
 *       const { stream } = await sendChatRequest(history, signal);
 *       yield* stream();
 *     }
 *
 * @param {string}  [options.systemPrompt]      System prompt prepended to every conversation.
 * @param {string}  [options.ttsProvider]       'server-kokoro'|'kokoro'|'openai'|'webspeech'. Default 'server-kokoro'.
 * @param {string}  [options.ttsVoice]          TTS voice name/id. Default 'af_bella'.
 * @param {number}  [options.ttsSpeed]          Kokoro speech-rate multiplier (browser + server Kokoro). Default 1.
 * @param {string}  [options.ttsServerUrl]      POST endpoint for server TTS. Default '/api/tts'.
 * @param {number}  [options.ttsSpeechRate]     WebSpeech rate. Default 1.
 * @param {number}  [options.ttsSpeechPitch]    WebSpeech pitch. Default 1.
 * @param {string}  [options.sttProvider]       'whisper' (in-browser, default) | 'server' (POSTs a WAV to sttServerUrl, which returns { text }) | 'none'.
 *                                         Speech recognition is never loaded when the page has no microphone API (not https:// / localhost).
 * @param {string}  [options.sttServerUrl]      Endpoint for sttProvider 'server'. Default '/api/stt'.
 * @param {string}  [options.whisperModel]      HuggingFace model id. Default 'onnx-community/whisper-tiny.en'.
 * @param {string}  [options.whisperDtype]      'q4'|'q8'|'fp32'. Default 'q8'.
 * @param {string}  [options.whisperDevice]     'wasm'|'webgpu'. Default 'wasm'.
 * @param {string}  [options.kokoroDtype]       Browser Kokoro dtype. Default 'q8'.
 * @param {string}  [options.kokoroBrowserDevice] 'wasm'|'webgpu'. Default 'wasm'.
 * @param {string}  [options.modelProxyUrl]     Base URL for model downloads. Default '/api/models/'.
 *
 * @returns {{
 *   status: string,
 *   loading: boolean,
 *   progress: {whisper:number, kokoro:number},
 *   error: string|null,
 *   transcript: Array<{id:number,role:string,content:string,time:string,timings?:{transcribeMs?:number,thinkMs?:number,ttsMs?:number}}>,
 *   streamingMessage: string|null,
 *   micEnabled: boolean,
 *   startListening: () => Promise<void>,
 *   stopListening: () => void,
 *   speak: (text:string) => void,
 *   submitText: (text:string) => void,
 *   liveAnalyser: AnalyserNode|null,
 *   devices: MediaDeviceInfo[],
 *   selectedMicId: string,
 *   setSelectedMicId: (id:string) => void,
 * }}
 */
export function TZVoiceChat({
  processInput,
  systemPrompt = DEFAULT_SYSTEM_PROMPT,
  ttsProvider = 'server-kokoro',
  ttsVoice = 'af_bella',
  ttsSpeed = 1,
  ttsServerUrl = '/api/tts',
  ttsSpeechRate = 1,
  ttsSpeechPitch = 1,
  sttProvider = 'whisper',
  sttServerUrl = '/api/stt',
  whisperModel = 'onnx-community/whisper-tiny.en',
  whisperDtype = 'q8',
  whisperDevice = 'wasm',
  kokoroDtype = 'q8',
  kokoroBrowserDevice = 'wasm',
  modelProxyUrl = '/api/models/',
} = {}) {
  // ── State ────────────────────────────────────────────────────────────────
  const [status, setStatus] = useState(STATES.IDLE);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState({ whisper: 0, kokoro: 0 });
  const [error, setError] = useState(null);
  const [transcript, setTranscript] = useState([]);
  const [streamingMessage, setStreamingMessage] = useState(null);
  const [micEnabled, setMicEnabled] = useState(false);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [devices, setDevices] = useState([]);
  const [liveAnalyser, setLiveAnalyser] = useState(null);

  // ── Refs (stable across renders, no re-render on change) ─────────────────
  const statusRef = useRef(STATES.IDLE);
  const micEnabledRef = useRef(false);
  const ttsQueueRef = useRef(null);
  const vadRef = useRef(null);
  const abortControllerRef = useRef(null);
  const whisperWorkerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const micStreamRef = useRef(null);
  const conversationRef = useRef([{ role: 'system', content: systemPrompt }]);
  const processInputRef = useRef(processInput);
  // Timing bookkeeping (ms, via performance.now()).
  const transcribeStartRef = useRef(0);
  const ttsTimingRef = useRef({ id: null, enqueuedAt: null, ttsMs: null });
  const nextIdRef = useRef(1);
  const sttRef = useRef({ provider: sttProvider, url: sttServerUrl });
  sttRef.current = { provider: sttProvider, url: sttServerUrl };

  // Keep mutable refs in sync with latest values / callbacks.
  useEffect(() => {
    // Apply a changed system prompt to the running conversation.
    conversationRef.current = [{ role: 'system', content: systemPrompt }, ...conversationRef.current.slice(1)];
  }, [systemPrompt]);
  useEffect(() => { statusRef.current = status; }, [status]);
  useEffect(() => { micEnabledRef.current = micEnabled; }, [micEnabled]);
  useEffect(() => { processInputRef.current = processInput; }, [processInput]);

  // ── Device enumeration ───────────────────────────────────────────────────
  // Re-enumerate when micEnabled changes so labels appear after permission grant.
  useEffect(() => {
    // navigator.mediaDevices does not exist on pages that are not a secure context (plain http
    // on a network address): the microphone is simply unavailable, the rest must keep working.
    const md = navigator.mediaDevices;
    if (!md) return undefined;
    async function enumerate() {
      try {
        const all = await md.enumerateDevices();
        setDevices(all.filter(d => d.kind === 'audioinput'));
      } catch (_) {}
    }
    enumerate();
    md.addEventListener('devicechange', enumerate);
    return () => md.removeEventListener('devicechange', enumerate);
  }, [micEnabled]);

  // ── Model / worker initialisation ────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    // (Re-)initialising after a settings change: show loading state again.
    setLoading(true);
    setProgress({ whisper: 0, kokoro: 0 });

    async function init() {
      try {
        const onPlayStart = () => {
          // Time from first sentence handed to TTS until audio actually starts playing.
          const t = ttsTimingRef.current;
          if (t.enqueuedAt != null && t.ttsMs == null) {
            t.ttsMs = Math.round(performance.now() - t.enqueuedAt);
            if (t.id != null) updateTranscript(t.id, { timings: { ttsMs: t.ttsMs } });
          }
          if (ttsProvider === 'webspeech') vadRef.current?.pause();
        };

        if (ttsProvider === 'webspeech') {
          ttsQueueRef.current = createWebSpeechTtsQueue({
            voice: ttsVoice, rate: ttsSpeechRate, pitch: ttsSpeechPitch, onPlayStart,
          });
          setProgress(p => ({ ...p, kokoro: 1 }));
        } else if (ttsProvider === 'kokoro') {
          const { kokoro } = await loadModels(
            (model, prog) => setProgress(p => ({ ...p, [model]: prog })),
            { dtype: kokoroDtype, device: kokoroBrowserDevice, modelProxyUrl },
          );
          if (cancelled) return;
          ttsQueueRef.current = createTtsQueue(kokoro, { voice: ttsVoice, speed: ttsSpeed, onPlayStart });
        } else {
          // 'server-kokoro' | 'openai' — server handles synthesis, client fetches audio.
          ttsQueueRef.current = createServerTtsQueue({ voice: ttsVoice, speed: ttsSpeed, onPlayStart, url: ttsServerUrl, onError: (msg) => setError(msg) });
          setProgress(p => ({ ...p, kokoro: 1 }));
        }

        if (cancelled) return;

        // Without navigator.mediaDevices (plain-http pages) there is no microphone, so speech recognition could
        // never be used: skip downloading and starting Whisper (saves bandwidth and, on phones, memory).
        const noMic = typeof navigator === 'undefined' || !navigator.mediaDevices;
        if (sttProvider === 'server' || sttProvider === 'none' || noMic) {
          // Cloud STT: nothing to load here; audio is posted to the server on each utterance.
          whisperWorkerRef.current = null;
          setProgress(p => ({ ...p, whisper: 1 }));
          setLoading(false);
          return;
        }

        // Whisper STT runs in a Web Worker to keep the UI thread free.
        whisperWorkerRef.current = new Worker(
          new URL('./workers/whisperWorker.js', import.meta.url),
          { type: 'module' },
        );
        whisperWorkerRef.current.onmessage = (e) => {
          if (e.data.type === 'transcript') {
            onTranscript(e.data.text, {
              transcribeMs: Math.round(performance.now() - transcribeStartRef.current),
            });
          } else if (e.data.type === 'progress') {
            setProgress(p => ({ ...p, whisper: e.data.progress }));
          } else if (e.data.type === 'ready') {
            setProgress(p => ({ ...p, whisper: 1 }));
            setLoading(false);
          } else if (e.data.type === 'error') {
            setError(`Whisper: ${e.data.message}`);
            setLoading(false);
          }
        };
        whisperWorkerRef.current.onerror = () => {
          setError('Model load failed. Check WebGPU/WASM browser support.');
          setLoading(false);
        };
        whisperWorkerRef.current.postMessage({
          type: 'init',
          model: whisperModel,
          dtype: whisperDtype,
          device: whisperDevice,
          modelProxyUrl,
          vendorBase: getVendorBase(),
        });
      } catch (err) {
        if (!cancelled) {
          setError('Initialisation failed: ' + (err?.message ?? String(err)));
          setLoading(false);
        }
      }
    }

    init();
    return () => {
      cancelled = true;
      whisperWorkerRef.current?.terminate();
      ttsQueueRef.current?.cancel();
    };
    // Changing any speech option re-initialises the models/TTS queue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ttsProvider, ttsVoice, ttsSpeed, ttsSpeechRate, ttsSpeechPitch, ttsServerUrl, sttProvider, sttServerUrl,
      whisperModel, whisperDtype, whisperDevice, kokoroDtype, kokoroBrowserDevice]);

  // ── Internal helpers ─────────────────────────────────────────────────────
  function appendTranscript(role, content, timings) {
    const id = nextIdRef.current++;
    setTranscript(prev => [...prev, { id, role, content, timings, time: new Date().toISOString() }]);
    return id;
  }

  // Merge timings into an existing transcript entry (used for TTS latency, known after the message is added).
  function updateTranscript(id, { timings }) {
    setTranscript(prev => prev.map(m => (m.id === id ? { ...m, timings: { ...m.timings, ...timings } } : m)));
  }

  // Server-side STT (e.g. ElevenLabs): POST the utterance as WAV, get { text } back.
  async function transcribeOnServer(audio) {
    const startedAt = transcribeStartRef.current;
    try {
      const res = await fetch(sttRef.current.url, {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: encodeWav(audio, 16000),
      });
      if (!res.ok) throw new Error(`Speech-to-text failed: ${res.status} ${await res.text()}`);
      const { text } = await res.json();
      await onTranscript(text, { transcribeMs: Math.round(performance.now() - startedAt) });
    } catch (err) {
      setError(err.message || 'Speech-to-text failed.');
      setStatus(micEnabledRef.current ? STATES.LISTENING : STATES.IDLE);
    }
  }

  async function onTranscript(text, { transcribeMs } = {}) {
    if (!text?.trim()) {
      setStatus(micEnabledRef.current ? STATES.LISTENING : STATES.IDLE);
      return;
    }
    setStatus(STATES.THINKING);
    appendTranscript('user', text, transcribeMs != null ? { transcribeMs } : undefined);
    const history = [...conversationRef.current, { role: 'user', content: text }];
    conversationRef.current = history;
    await streamResponse(text, history);
  }

  async function streamResponse(userText, history) {
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    ttsQueueRef.current?.cancel();

    try {
      if (!processInputRef.current) throw new Error('processInput is not provided');

      const chunker = createSentenceChunker();
      let fullResponse = '';
      let ttsStarted = false;
      let thinkMs = null;
      const startedAt = performance.now();
      const ttsTiming = { id: null, enqueuedAt: null, ttsMs: null };
      ttsTimingRef.current = ttsTiming;
      const enqueue = (sentence) => {
        if (ttsTiming.enqueuedAt == null) ttsTiming.enqueuedAt = performance.now();
        ttsQueueRef.current?.enqueue(sentence);
      };
      setStreamingMessage('');

      for await (const delta of processInputRef.current(userText, history, abortControllerRef.current.signal)) {
        // "Think" time = request start until the first token arrives.
        if (thinkMs == null) thinkMs = Math.round(performance.now() - startedAt);
        fullResponse += delta;
        setStreamingMessage(fullResponse);
        const sentences = chunker.write(delta);
        sentences.forEach(s => {
          if (!ttsStarted) { ttsStarted = true; setStatus(STATES.SPEAKING); }
          enqueue(s);
        });
      }

      const remainder = chunker.flush();
      if (remainder) {
        if (!ttsStarted) setStatus(STATES.SPEAKING);
        enqueue(remainder);
      }

      ttsTiming.id = appendTranscript('assistant', fullResponse, {
        thinkMs,
        ...(ttsTiming.ttsMs != null ? { ttsMs: ttsTiming.ttsMs } : {}),
      });
      setStreamingMessage(null);
      conversationRef.current = [...conversationRef.current, { role: 'assistant', content: fullResponse }];
      await ttsQueueRef.current?.finished();
      if (ttsProvider === 'webspeech') vadRef.current?.start();
    } catch (err) {
      setStreamingMessage(null);
      if (err.name !== 'AbortError') setError(err.message || 'Processing failed.');
    } finally {
      setStatus(micEnabledRef.current ? STATES.LISTENING : STATES.IDLE);
    }
  }

  // ── Public API ───────────────────────────────────────────────────────────

  /**
   * Start listening — opens the microphone, starts VAD, and begins the pipeline.
   */
  async function startListening() {
    setError(null);
    if (!navigator.mediaDevices) {
      setError('The microphone is unavailable: browsers only allow it on https:// pages or on localhost. ' +
        'You can still type messages; for voice, open this page over HTTPS.');
      return;
    }
    if (statusRef.current === STATES.SPEAKING) {
      ttsQueueRef.current?.cancel();
      abortControllerRef.current?.abort();
    }

    try {
      setStatus(STATES.LISTENING);
      setMicEnabled(true);

      // Set up real-time analyser for waveform visualisation (cosmetic — non-blocking).
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: selectedMicId ? { deviceId: { exact: selectedMicId } } : true,
          video: false,
        });
        micStreamRef.current = stream;
        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        audioCtx.createMediaStreamSource(stream).connect(analyser);
        setLiveAnalyser(analyser);
      } catch (vizErr) {
        console.warn('[TZVoiceChat] waveform analyser unavailable:', vizErr);
      }

      vadRef.current = await createMicVAD({
        onSpeechStart: () => {
          if (ttsProvider === 'webspeech' && statusRef.current === STATES.SPEAKING) return;
          if (statusRef.current === STATES.SPEAKING) {
            ttsQueueRef.current?.cancel();
            abortControllerRef.current?.abort();
          }
          setStatus(STATES.LISTENING);
        },
        onSpeechEnd: (audio) => {
          if (ttsProvider === 'webspeech' && statusRef.current === STATES.SPEAKING) return;
          setStatus(STATES.TRANSCRIBING);
          transcribeStartRef.current = performance.now();
          if (sttRef.current.provider === 'server') transcribeOnServer(audio);
          else whisperWorkerRef.current?.postMessage({ type: 'transcribe', audio }, [audio.buffer]);
        },
        onError: (reason) => { setError(reason); setStatus(STATES.IDLE); },
        deviceId: selectedMicId || undefined,
      });
    } catch (err) {
      console.error('[TZVoiceChat] startListening failed:', err);
      setError('Microphone access failed. Allow audio permissions and refresh.');
      setStatus(STATES.IDLE);
      setMicEnabled(false);
    }
  }

  /**
   * Stop listening — tears down the microphone and VAD.
   */
  function stopListening() {
    setMicEnabled(false);
    vadRef.current?.destroy();
    vadRef.current = null;
    micStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current = null;
    audioCtxRef.current?.close();
    audioCtxRef.current = null;
    setLiveAnalyser(null);
    ttsQueueRef.current?.cancel();
    abortControllerRef.current?.abort();
    setStatus(STATES.IDLE);
  }

  /**
   * Speak arbitrary text through the TTS pipeline immediately.
   * @param {string} text
   */
  function speak(text) {
    if (!text?.trim()) return;
    setStatus(STATES.SPEAKING);
    const chunker = createSentenceChunker();
    const sentences = chunker.write(text);
    const remainder = chunker.flush();
    [...sentences, ...(remainder ? [remainder] : [])].forEach(s => ttsQueueRef.current?.enqueue(s));
    ttsQueueRef.current?.finished().then(() => {
      setStatus(micEnabledRef.current ? STATES.LISTENING : STATES.IDLE);
    });
  }

  return {
    /** Current pipeline state: 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' */
    status,
    /** True while models (Whisper + TTS) are still loading. */
    loading,
    /** Per-model load progress: { whisper: 0–1, kokoro: 0–1 } */
    progress,
    /** Last error string, or null. Cleared on startListening(). */
    error,
    /** Completed conversation turns: [{ id, role, content, time, timings }]. timings (ms): user → transcribeMs; assistant → thinkMs (time to first token), ttsMs (first sentence queued → audio starts). */
    transcript,
    /** Partial assistant response being streamed, or null. */
    streamingMessage,
    /** False when the browser exposes no microphone API (page is not https:// or localhost). */
    micAvailable: typeof navigator !== 'undefined' && !!navigator.mediaDevices,
    /** Whether the microphone is currently open. */
    micEnabled,
    /** Open the microphone and start the VAD → STT → AI → TTS pipeline. */
    startListening,
    /** Close the microphone and cancel any in-progress pipeline. */
    stopListening,
    /** Directly synthesise and play text via the configured TTS provider. */
    speak,
    /** Submit text as a user message, triggering the full AI → TTS pipeline (same as voice transcription). */
    submitText: onTranscript,
    /** AnalyserNode for real-time waveform rendering, or null when mic is off. */
    liveAnalyser,
    /** Available audio input devices (updated on permission grant). */
    devices,
    /** Currently selected device ID ('': system default). */
    selectedMicId,
    /** Select an audio input device by its deviceId. */
    setSelectedMicId,
  };
}
