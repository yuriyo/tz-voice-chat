import { useEffect, useRef, useState } from 'react';
import { createSentenceChunker } from './modules/chunker.js';
import { loadModels } from './modules/modelLoader.js';
import { createTtsQueue } from './modules/ttsQueue.js';
import { createServerTtsQueue } from './modules/serverTtsQueue.js';
import { createWebSpeechTtsQueue } from './modules/webSpeechTts.js';
import { createMicVAD } from './modules/vad.js';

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
 * @param {string}  [options.ttsServerUrl]      POST endpoint for server TTS. Default '/api/tts'.
 * @param {number}  [options.ttsSpeechRate]     WebSpeech rate. Default 1.
 * @param {number}  [options.ttsSpeechPitch]    WebSpeech pitch. Default 1.
 * @param {string}  [options.whisperModel]      HuggingFace model id. Default 'onnx-community/whisper-tiny.en'.
 * @param {string}  [options.whisperDtype]      'q4'|'q8'|'fp32'. Default 'q8'.
 * @param {string}  [options.whisperDevice]     'cpu'|'webgpu'. Default 'cpu'.
 * @param {string}  [options.kokoroDtype]       Browser Kokoro dtype. Default 'q8'.
 * @param {string}  [options.kokoroBrowserDevice] 'wasm'|'webgpu'. Default 'wasm'.
 * @param {string}  [options.modelProxyUrl]     Base URL for model downloads. Default '/api/models/'.
 *
 * @returns {{
 *   status: string,
 *   loading: boolean,
 *   progress: {whisper:number, kokoro:number},
 *   error: string|null,
 *   transcript: Array<{role:string,content:string,time:string}>,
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
  ttsServerUrl = '/api/tts',
  ttsSpeechRate = 1,
  ttsSpeechPitch = 1,
  whisperModel = 'onnx-community/whisper-tiny.en',
  whisperDtype = 'q8',
  whisperDevice = 'cpu',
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

  // Keep mutable refs in sync with latest values / callbacks.
  useEffect(() => { statusRef.current = status; }, [status]);
  useEffect(() => { micEnabledRef.current = micEnabled; }, [micEnabled]);
  useEffect(() => { processInputRef.current = processInput; }, [processInput]);

  // ── Device enumeration ───────────────────────────────────────────────────
  // Re-enumerate when micEnabled changes so labels appear after permission grant.
  useEffect(() => {
    async function enumerate() {
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        setDevices(all.filter(d => d.kind === 'audioinput'));
      } catch (_) {}
    }
    enumerate();
    navigator.mediaDevices.addEventListener('devicechange', enumerate);
    return () => navigator.mediaDevices.removeEventListener('devicechange', enumerate);
  }, [micEnabled]);

  // ── Model / worker initialisation ────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    async function init() {
      try {
        const onPlayStart = () => {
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
          ttsQueueRef.current = createTtsQueue(kokoro, { voice: ttsVoice, onPlayStart });
        } else {
          // 'server-kokoro' | 'openai' — server handles synthesis, client fetches audio.
          ttsQueueRef.current = createServerTtsQueue({ voice: ttsVoice, onPlayStart, url: ttsServerUrl });
          setProgress(p => ({ ...p, kokoro: 1 }));
        }

        if (cancelled) return;

        // Whisper STT runs in a Web Worker to keep the UI thread free.
        whisperWorkerRef.current = new Worker(
          new URL('./workers/whisperWorker.js', import.meta.url),
          { type: 'module' },
        );
        whisperWorkerRef.current.onmessage = (e) => {
          if (e.data.type === 'transcript') {
            onTranscript(e.data.text);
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
    };
    // Config options are treated as mount-time values; changing them re-mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ttsProvider, whisperModel, whisperDtype, whisperDevice, kokoroDtype, kokoroBrowserDevice]);

  // ── Internal helpers ─────────────────────────────────────────────────────
  function appendTranscript(role, content) {
    setTranscript(prev => [...prev, { role, content, time: new Date().toISOString() }]);
  }

  async function onTranscript(text) {
    if (!text?.trim()) {
      setStatus(micEnabledRef.current ? STATES.LISTENING : STATES.IDLE);
      return;
    }
    setStatus(STATES.THINKING);
    appendTranscript('user', text);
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
      setStreamingMessage('');

      for await (const delta of processInputRef.current(userText, history, abortControllerRef.current.signal)) {
        fullResponse += delta;
        setStreamingMessage(fullResponse);
        const sentences = chunker.write(delta);
        sentences.forEach(s => {
          if (!ttsStarted) { ttsStarted = true; setStatus(STATES.SPEAKING); }
          ttsQueueRef.current?.enqueue(s);
        });
      }

      const remainder = chunker.flush();
      if (remainder) {
        if (!ttsStarted) setStatus(STATES.SPEAKING);
        ttsQueueRef.current?.enqueue(remainder);
      }

      appendTranscript('assistant', fullResponse);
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
          whisperWorkerRef.current?.postMessage({ type: 'transcribe', audio }, [audio.buffer]);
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
    /** Completed conversation turns: [{ role, content, time }] */
    transcript,
    /** Partial assistant response being streamed, or null. */
    streamingMessage,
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
