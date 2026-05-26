import { useEffect, useRef, useState } from 'react';
import { TZVoiceChat, AIAssistantButton } from 'tz-voice-chat';
import 'tz-voice-chat/style.css';
import { sendChatRequest } from './api/openaiClient.js';
import { createLocalChatStream } from './api/localClient.js';

function App() {
  const [appLoading, setAppLoading] = useState(true);
  const [llmProgress, setLlmProgress] = useState(0);
  const [apiKeyNote, setApiKeyNote] = useState('');
  const [voiceChatConfig, setVoiceChatConfig] = useState({});
  const [manualInput, setManualInput] = useState('');
  const processInputRef = useRef(null);
  const llmWorkerRef = useRef(null);
  const transcriptEndRef = useRef(null);

  // Fetch server config once on mount, then set up the AI backend and TTS/STT config.
  useEffect(() => {
    let cancelled = false;
    async function init() {
      let hasApiKey = true;
      let config = {};
      try {
        const res = await fetch('/api/config');
        const json = await res.json();
        hasApiKey = json.hasApiKey;
        config = {
          ttsProvider:         json.ttsProvider         || 'server-kokoro',
          ttsVoice:            json.ttsProvider === 'openai' ? (json.openaiTtsVoice || 'alloy') : (json.kokoroVoice || 'af_bella'),
          ttsServerUrl:        '/api/tts',
          ttsSpeechRate:       json.webSpeechRate  ?? 1,
          ttsSpeechPitch:      json.webSpeechPitch ?? 1,
          whisperModel:        json.whisperModel        || 'onnx-community/whisper-tiny.en',
          whisperDtype:        json.whisperDtype        || 'q8',
          whisperDevice:       json.whisperDevice       || 'cpu',
          kokoroDtype:         json.kokoroDtype         || 'q8',
          kokoroBrowserDevice: json.kokoroBrowserDevice || 'wasm',
          modelProxyUrl:       '/api/models/',
        };
      } catch (_) {
        config = { ttsProvider: 'server-kokoro', modelProxyUrl: '/api/models/' };
      }
      if (cancelled) return;

      if (hasApiKey) {
        // Server-side OpenAI-compatible API — stream response tokens directly.
        processInputRef.current = async function* (text, history, signal) {
          const { stream } = await sendChatRequest(history, signal);
          yield* stream();
        };
        setVoiceChatConfig(config);
        setAppLoading(false);
      } else {
        // No API key — load SmolLM2 in-browser as the AI backend.
        setApiKeyNote('No API key — using SmolLM2-360M-Instruct locally in your browser.');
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
            setVoiceChatConfig(config);
            setAppLoading(false);
          } else if (e.data.type === 'error') {
            setAppLoading(false);
          }
        };
        worker.onerror = () => setAppLoading(false);
        worker.postMessage({ type: 'init' });
      }
    }
    init();
    return () => {
      cancelled = true;
      llmWorkerRef.current?.terminate();
    };
  }, []);

  const chat = TZVoiceChat({
    processInput: async function* (text, history, signal) {
      if (processInputRef.current) yield* processInputRef.current(text, history, signal);
    },
    ...voiceChatConfig,
  });

  const {
    status, loading, progress, error,
    transcript, streamingMessage,
    micEnabled, startListening, stopListening,
    submitText,
    liveAnalyser, devices, selectedMicId, setSelectedMicId,
  } = chat;

  const combinedLoading = loading || appLoading;

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: streamingMessage !== null ? 'auto' : 'smooth' });
  }, [transcript, streamingMessage]);

  return (
    <div className="panel">
      <section className="card header">
        <h1>Voice Assistant</h1>
        <span className={`state-chip ${status}`}>{status.replace(/\b\w/g, (c) => c.toUpperCase())}</span>
      </section>

      <section className="card">
        {combinedLoading && (
          <div className="progress-row">
            <label>
              Whisper STT
              <div className="progress-bar"><span style={{ width: `${progress.whisper * 100}%` }} /></div>
            </label>
            <label>
              Kokoro TTS
              <div className="progress-bar"><span style={{ width: `${progress.kokoro * 100}%` }} /></div>
            </label>
            {llmProgress > 0 && (
              <label>
                Local LLM
                <div className="progress-bar"><span style={{ width: `${llmProgress * 100}%` }} /></div>
              </label>
            )}
          </div>
        )}
        <div className="ai-btn-wrap">
          <AIAssistantButton
            status={status}
            active={micEnabled}
            loading={combinedLoading}
            analyser={liveAnalyser}
            onToggle={micEnabled ? stopListening : startListening}
            devices={devices}
            selectedMicId={selectedMicId}
            onDeviceChange={setSelectedMicId}
            inputData={manualInput}
            sendData={(text) => {
              setManualInput('');
              submitText(text);
            }}
          />
        </div>
        <div className="manual-input-row">
          <input
            type="text"
            className="manual-input"
            value={manualInput}
            onChange={e => setManualInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && manualInput.trim()) {
                setManualInput('');
                submitText(manualInput);
              }
            }}
            placeholder="Type a message…"
            disabled={combinedLoading}
          />
        </div>
        <p className="note">{combinedLoading
          ? progress.kokoro < 1 ? 'Loading Kokoro TTS…'
          : progress.whisper < 1 ? 'Loading Whisper STT…'
          : llmProgress > 0 && llmProgress < 1 ? 'Loading local LLM (SmolLM2-360M, ~200 MB)…'
          : 'Finishing up…'
          : 'Ready.'
        }</p>
        {apiKeyNote && <p className="note">{apiKeyNote}</p>}
      </section>

      <section className="card transcript">
        {transcript.map((item, index) => (
          <div key={index} className={`message ${item.role}`}>
            <small>{item.role === 'user' ? 'You' : 'Assistant'}</small>
            <p>{item.content}</p>
          </div>
        ))}
        {streamingMessage !== null && (
          <div className="message assistant streaming">
            <small>Assistant</small>
            <p>{streamingMessage}<span className="cursor" /></p>
          </div>
        )}
        <div ref={transcriptEndRef} />
      </section>

      {error ? (
        <section className="card">
          <strong>Error:</strong>
          <p>{error}</p>
        </section>
      ) : null}
    </div>
  );
}

export default App;
