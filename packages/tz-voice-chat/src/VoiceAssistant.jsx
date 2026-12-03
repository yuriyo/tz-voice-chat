import { Component, useEffect, useRef, useState } from 'react';
import './VoiceAssistant.scss';
import { AIAssistantButton } from './AIAssistantButton.jsx';
import { useVoiceAssistant } from './useVoiceAssistant.js';
import { SettingsPanel } from './SettingsPanel.jsx';

// Mirrors the library's fallback: q4/q8 are unsupported on WebGPU, so fp32 is used.
const effectiveDtype = (device, dtype) =>
  device === 'webgpu' && (dtype === 'q4' || dtype === 'q8') ? 'fp32' : dtype;

const fmtMs = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);
const fmtMB = (bytes) => `${(bytes / 1048576).toFixed(0)} MB`;

function describeTts(c) {
  switch (c.ttsProvider) {
    case 'openai':
      return `OpenAI · ${c.openaiTtsModel} · ${c.ttsVoice}`;
    case 'openai-compatible':
      return `OpenAI-compatible server · ${c.ttsCompatModel} · ${c.ttsVoice}`;
    case 'elevenlabs':
      return `ElevenLabs · ${c.elevenlabsTtsModel} · ${c.ttsVoice}`;
    case 'webspeech':
      return `Web Speech API · rate ${c.ttsSpeechRate} · pitch ${c.ttsSpeechPitch}`;
    case 'server-kokoro':
      return `Kokoro (server) · ${c.ttsVoice} · ${c.kokoroDtype}/${c.kokoroDevice}`;
    default:
      return `Kokoro (browser) · ${c.ttsVoice} · ${effectiveDtype(c.kokoroBrowserDevice, c.kokoroDtype)}/${c.kokoroBrowserDevice}`;
  }
}

const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * VoiceAssistant — complete voice-chat UI: header with live status, info card
 * (STT / TTS / chat model / memory), mic button with device picker, typed-message
 * input, transcript with per-message timings, and error display.
 *
 * A gear button opens the Settings page (chat provider/keys, STT, TTS; import/export). When
 * required settings are missing a notice explains what is needed.
 *
 * Needs the `tz-voice-chat/server` router mounted at `apiBase`.
 *
 * Props:
 *   apiBase      — where the server router is mounted. Default '/api'.
 *   serverless   — no server (static hosting, e.g. GitHub Pages): in-browser Whisper, Kokoro and SmolLM2 only,
 *                  models fetched from Hugging Face, no Settings page. Default false.
 *   vendorBase   — where the browser runtime files are served from. Default '/vendor/'.
 *   title        — header text. Default 'Voice Assistant'.
 *   showInfo     — show the info card. Default true.
 *   systemPrompt — forwarded to TZVoiceChat.
 *   className    — extra class on the root element.
 */
function VoiceAssistantInner({
  apiBase = '/api',
  serverless = false,
  vendorBase,
  title = 'Voice Assistant',
  showInfo = true,
  systemPrompt,
  className = '',
} = {}) {
  const { chat, info, config, memory, llmProgress, llmPhase, localLlmBlocked, loadLocalModelAnyway, note, loading, missing, warnings, safeMode, retryFullLoad, reload } = useVoiceAssistant({ apiBase, systemPrompt, serverless, vendorBase });
  const [view, setView] = useState('chat');
  const {
    status, progress, error,
    transcript, streamingMessage,
    micEnabled, startListening, stopListening,
    submitText,
    liveAnalyser, devices, selectedMicId, setSelectedMicId,
  } = chat;

  const [manualInput, setManualInput] = useState('');
  const transcriptEndRef = useRef(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: streamingMessage !== null ? 'auto' : 'smooth' });
  }, [transcript, streamingMessage]);

  const infoRows = info && config.whisperDevice && [
    ['STT', config.sttProvider === 'none' || !chat.micAvailable ? 'off — no microphone on this page'
      : info.sttProvider === 'elevenlabs' ? `ElevenLabs · ${info.elevenlabsSttModel}`
      : info.sttProvider === 'openai' ? `OpenAI · ${info.openaiSttModel}`
      : `Whisper · ${(config.whisperModel || info.whisperModel).split('/').pop()} · ${effectiveDtype(config.whisperDevice, config.whisperDtype)}/${config.whisperDevice}`],
    ['TTS', describeTts({ ...info, ...config })],
    ['Chat', info.chatProvider === 'local' && localLlmBlocked ? 'in-browser model not loaded on phones'
      : info.chatProvider === 'local' && safeMode ? 'in-browser model switched off (safe mode)'
      : info.chatProvider === 'local' ? 'SmolLM2-360M-Instruct (in-browser) — slow and simple'
      : info.chatReady ? `${info.chatProvider} · ${info.chatModel}` : 'not configured'],
    ['Memory', [
      memory.browser != null ? `browser heap ${fmtMB(memory.browser)}` : 'browser heap n/a',
      memory.server != null ? `server ${fmtMB(memory.server)}` : null,
    ].filter(Boolean).join(' · ')],
  ];

  return (
    <div className={`tz-va ${className}`.trim()}>
      <section className="tz-va__card tz-va__header">
        <h1>{title}</h1>
        <span className="tz-va__header-right">
          <span className={`tz-va__chip tz-va__chip--${status}`}>{titleCase(status)}</span>
          {!serverless && (
            <button
              type="button"
              className={`tz-va__gear${view === 'settings' ? ' tz-va__gear--on' : ''}`}
              aria-label="Settings"
              title="Settings"
              onClick={() => setView(v => (v === 'settings' ? 'chat' : 'settings'))}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
          )}
        </span>
      </section>

      {warnings.length > 0 && view !== 'settings' && (
        <section className="tz-va__card tz-va__notice tz-va__notice--info" role="status">
          <div>{warnings.map((w, i) => <p key={i}>{w}</p>)}</div>
          {safeMode && <button type="button" onClick={retryFullLoad}>Retry full load</button>}
          {localLlmBlocked && <button type="button" onClick={loadLocalModelAnyway}>Load it anyway</button>}
        </section>
      )}

      {missing.length > 0 && view !== 'settings' && (
        <section className="tz-va__card tz-va__notice" role="alert">
          <div>
            <strong>Setup incomplete.</strong> {missing.map(m => m.message).join(' ')}
          </div>
          <button type="button" onClick={() => setView('settings')}>Open Settings</button>
        </section>
      )}

      {view === 'settings' ? (
        <SettingsPanel apiBase={apiBase} onSaved={reload} onClose={() => setView('chat')} />
      ) : (
      <>

      {showInfo && infoRows && (
        <section className="tz-va__card tz-va__info">
          {infoRows.map(([label, value]) => (
            <div key={label} className="tz-va__info-row">
              <span className="tz-va__info-label">{label}</span>
              <span className="tz-va__info-value">{value}</span>
            </div>
          ))}
        </section>
      )}

      <section className="tz-va__card">
        {loading && (
          <div className="tz-va__progress">
            {config.sttProvider === 'whisper' && chat.micAvailable && (
              <label>
                Whisper STT
                <div className="tz-va__bar"><span style={{ width: `${progress.whisper * 100}%` }} /></div>
              </label>
            )}
            <label>
              Kokoro TTS
              <div className="tz-va__bar"><span style={{ width: `${progress.kokoro * 100}%` }} /></div>
            </label>
            {(llmProgress > 0 || llmPhase === 'waiting' || llmPhase === 'loading') && (
              <label>
                Local LLM
                <div className="tz-va__bar"><span style={{ width: `${llmProgress * 100}%` }} /></div>
              </label>
            )}
          </div>
        )}
        <div className="tz-va__button">
          <AIAssistantButton
            status={status}
            active={micEnabled}
            loading={loading}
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
        <div className="tz-va__input-row">
          <input
            type="text"
            className="tz-va__input"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && manualInput.trim()) {
                setManualInput('');
                submitText(manualInput);
              }
            }}
            placeholder="Type a message…"
            disabled={loading}
          />
        </div>
        <p className="tz-va__note">{loading
          ? progress.kokoro < 1 ? 'Loading Kokoro TTS…'
          : progress.whisper < 1 ? 'Loading Whisper STT…'
          : llmProgress > 0 && llmProgress < 1 ? 'Loading local LLM (SmolLM2-360M, ~200 MB)…'
          : llmPhase === 'waiting' ? 'Speech is ready — starting the in-browser chat model next…'
          : llmPhase === 'loading' ? 'Starting the in-browser chat model…'
          : 'Finishing up…'
          : 'Ready.'
        }</p>
        {note && <p className="tz-va__note">{note}</p>}
      </section>

      <section className="tz-va__card tz-va__transcript">
        {transcript.map((item) => (
          <div key={item.id} className={`tz-va__message tz-va__message--${item.role}`}>
            <small>{item.role === 'user' ? 'You' : 'Assistant'}</small>
            <p>{item.content}</p>
            {item.timings && (
              <div className="tz-va__timings">
                {item.timings.transcribeMs != null && <span>transcribe {fmtMs(item.timings.transcribeMs)}</span>}
                {item.timings.thinkMs != null && <span>think {fmtMs(item.timings.thinkMs)}</span>}
                {item.timings.ttsMs != null && <span>tts {fmtMs(item.timings.ttsMs)}</span>}
              </div>
            )}
          </div>
        ))}
        {streamingMessage !== null && (
          <div className="tz-va__message tz-va__message--assistant tz-va__message--streaming">
            <small>Assistant</small>
            <p>{streamingMessage}<span className="tz-va__cursor" /></p>
          </div>
        )}
        <div ref={transcriptEndRef} />
      </section>

      {error ? (
        <section className="tz-va__card">
          <strong>Error:</strong>
          <p>{error}</p>
        </section>
      ) : null}
      </>
      )}
    </div>
  );
}

/** Shows what went wrong instead of a blank page if rendering ever throws. */
class VoiceAssistantBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('[tz-voice-chat]', error, info?.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className={`tz-va ${this.props.className || ''}`.trim()}>
        <section className="tz-va__card tz-va__notice" role="alert">
          <div>
            <strong>Something went wrong.</strong>{' '}
            {String(this.state.error?.message || this.state.error)}
          </div>
          <button type="button" onClick={() => window.location.reload()}>Reload</button>
        </section>
      </div>
    );
  }
}

export function VoiceAssistant(props) {
  return (
    <VoiceAssistantBoundary className={props?.className}>
      <VoiceAssistantInner {...props} />
    </VoiceAssistantBoundary>
  );
}
