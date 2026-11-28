# tz-voice-chat

A self-contained React hook and UI component that wire together a full voice-chat pipeline:

```
Microphone → VAD → Whisper STT → your AI function → Kokoro / OpenAI / WebSpeech TTS
```

You provide the AI logic. The hook handles everything else.

---

## Install

```bash
npm install tz-voice-chat
```

Peer dependencies (install separately):

```bash
npm install react @huggingface/transformers @ricky0123/vad-web
# Optional — only for ttsProvider: 'kokoro' (browser-side synthesis):
npm install kokoro-js
```

---

## Quick start

```jsx
import { TZVoiceChat, AIAssistantButton } from 'tz-voice-chat';
import 'tz-voice-chat/style.css';

function MyApp() {
  const {
    status,          // 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'
    loading,         // true while Whisper + TTS models are loading
    progress,        // { whisper: 0–1, kokoro: 0–1 }
    error,
    transcript,      // [{ role, content, time }]
    streamingMessage,// partial assistant response, or null
    micEnabled,
    startListening,
    stopListening,
    speak,           // speak(text) — directly synthesise any text
    liveAnalyser,    // AnalyserNode for waveform UI, or null
    devices,         // MediaDeviceInfo[] — audio inputs
    selectedMicId,
    setSelectedMicId,
  } = TZVoiceChat({
    // ── Required ─────────────────────────────────────────────────────────
    // Async generator that receives the user utterance, full conversation
    // history, and an AbortSignal. Yield response tokens/chunks.
    processInput: async function* (text, history, signal) {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history }),
        signal,
      });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          const data = line.replace(/^data:\s*/, '');
          if (data === '[DONE]') return;
          try { const token = JSON.parse(data).choices?.[0]?.delta?.content; if (token) yield token; }
          catch (_) {}
        }
      }
    },

    // ── Optional ─────────────────────────────────────────────────────────
    ttsProvider: 'server-kokoro',   // 'server-kokoro' | 'kokoro' | 'openai' | 'webspeech'
    ttsVoice: 'af_bella',
    ttsServerUrl: '/api/tts',       // POST endpoint for server-side TTS
    whisperModel: 'onnx-community/whisper-tiny.en',
    whisperDtype: 'q8',
    whisperDevice: 'cpu',           // 'cpu' | 'webgpu'
    modelProxyUrl: '/api/models/',  // proxies HuggingFace model downloads
  });

  return (
    <div>
      <p>Status: {status}</p>
      <button onClick={micEnabled ? stopListening : startListening} disabled={loading}>
        {micEnabled ? 'Stop' : 'Start'}
      </button>
      <button onClick={() => speak('Hello! How can I help you?')}>Say hello</button>
      {transcript.map((msg, i) => (
        <p key={i}><b>{msg.role}</b>: {msg.content}</p>
      ))}
    </div>
  );
}
```

---

## API

### `TZVoiceChat(options)`

#### Required option

| Option | Type | Description |
|---|---|---|
| `processInput` | `async function*(text, history, signal)` | Your AI processor. Called after each user utterance. `history` is the full `[{role,content}]` array. Yield response tokens. |

#### Optional options

| Option | Default | Description |
|---|---|---|
| `systemPrompt` | friendly voice assistant prompt | System message prepended to all conversations |
| `ttsProvider` | `'server-kokoro'` | `'server-kokoro'` \| `'kokoro'` \| `'openai'` \| `'webspeech'` |
| `ttsVoice` | `'af_bella'` | Voice name for Kokoro / OpenAI TTS |
| `ttsServerUrl` | `'/api/tts'` | POST endpoint for server-side TTS (receives `{text, voice}`, returns audio) |
| `ttsSpeechRate` | `1` | WebSpeech rate |
| `ttsSpeechPitch` | `1` | WebSpeech pitch |
| `whisperModel` | `'onnx-community/whisper-tiny.en'` | HuggingFace model ID |
| `whisperDtype` | `'q8'` | `'q4'` \| `'q8'` \| `'fp32'` |
| `whisperDevice` | `'cpu'` | `'cpu'` \| `'webgpu'` |
| `kokoroDtype` | `'q8'` | Browser Kokoro dtype (when `ttsProvider: 'kokoro'`) |
| `kokoroBrowserDevice` | `'wasm'` | `'wasm'` \| `'webgpu'` |
| `modelProxyUrl` | `'/api/models/'` | Base URL for model downloads (proxies HuggingFace) |

#### Return value

| Field | Type | Description |
|---|---|---|
| `status` | `string` | `'idle'` \| `'listening'` \| `'transcribing'` \| `'thinking'` \| `'speaking'` |
| `loading` | `boolean` | `true` while Whisper + TTS are loading |
| `progress` | `{whisper:number, kokoro:number}` | Per-model load progress (0–1) |
| `error` | `string\|null` | Last error message |
| `transcript` | `{role,content,time}[]` | Completed conversation turns |
| `streamingMessage` | `string\|null` | Partial assistant response being streamed |
| `micEnabled` | `boolean` | Whether microphone is open |
| `startListening()` | `() => Promise<void>` | Open microphone and start pipeline |
| `stopListening()` | `() => void` | Close microphone and cancel in-progress pipeline |
| `speak(text)` | `(text:string) => void` | Synthesise and play text immediately |
| `liveAnalyser` | `AnalyserNode\|null` | Real-time frequency data for waveform UI |
| `devices` | `MediaDeviceInfo[]` | Available audio input devices |
| `selectedMicId` | `string` | Selected device ID (`''` = system default) |
| `setSelectedMicId` | `(id:string) => void` | Select an audio input device |

---

## Server requirements

For `ttsProvider: 'server-kokoro'` or `'openai'`:

- `POST /api/tts` — accepts `{ text: string, voice?: string }`, returns audio (`audio/wav` or `audio/mpeg`)

For model downloads (Whisper STT, browser Kokoro TTS):

- `GET /api/models/*` — proxies HuggingFace Hub downloads (or set `modelProxyUrl` to a direct URL)

The included example app ([`src/App.jsx`](../../src/App.jsx)) demonstrates a complete Express server setup for all of the above.

---

## Infrastructure diagram

```
TZVoiceChat hook
├── VAD             (@ricky0123/vad-web, IIFE — loaded via <script> in index.html)
├── Whisper Worker  (Web Worker — @huggingface/transformers, auto-speech-recognition)
├── TTS Queue       (server-kokoro | kokoro | openai | webspeech)
└── processInput    ← YOU provide this (async generator)

AIAssistantButton component
└── 5-state animated button with waveform visualiser and mic selector
```

---

## Full assistant in two files (UI + server)

Besides the `TZVoiceChat` hook, the package ships a ready-made UI and the matching Express backend.

**Client**

```jsx
import { VoiceAssistant } from 'tz-voice-chat';
import 'tz-voice-chat/style.css';

export default () => <VoiceAssistant />;   // props: apiBase='/api', title, showInfo, systemPrompt, className
```

`VoiceAssistant` (built on the `useVoiceAssistant` hook) renders the status header, an info card (STT / TTS / chat model / memory), the mic button, a typed-message box, and a transcript with per-message timings (`transcribe`, `think`, `tts`). Esc stops listening. It uses the server chat proxy when the server has an API key, otherwise an in-browser SmolLM2 model.

**Server** (`express` and, for `TTS_PROVIDER=server-kokoro`, `kokoro-js` are peer dependencies)

```js
import express from 'express';
import { createVoiceAssistantRouter } from 'tz-voice-chat/server';

const app = express();
const { router, ready } = createVoiceAssistantRouter();   // options default to env vars
app.use('/api', router);                                  // /config /stats /chat /tts /models/*
ready().then(() => app.listen(3000));
```

Environment variables: `OPENAI_PROVIDER`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `HUGGINGFACE_API_KEY`, `TTS_PROVIDER`, `KOKORO_VOICE`, `KOKORO_DTYPE`, `KOKORO_DEVICE`, `KOKORO_SPEED`, `KOKORO_BROWSER_DEVICE`, `OPENAI_API_KEY`, `OPENAI_TTS_MODEL`, `OPENAI_TTS_VOICE`, `WHISPER_MODEL`, `WHISPER_DTYPE`, `WHISPER_DEVICE`, `WEBSPEECH_VOICE`, `WEBSPEECH_RATE`, `WEBSPEECH_PITCH`. Any of them can be overridden with the matching camelCase option.
