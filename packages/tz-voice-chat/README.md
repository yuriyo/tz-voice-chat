# tz-voice-chat

**[▶ Live demo](https://yuriyo.github.io/tz-voice-chat/)** · [npm](https://www.npmjs.com/package/tz-voice-chat) · [GitHub](https://github.com/yuriyo/tz-voice-chat) · [Releases](https://github.com/yuriyo/tz-voice-chat/releases)

[![npm](https://img.shields.io/npm/v/tz-voice-chat)](https://www.npmjs.com/package/tz-voice-chat) [![CI](https://github.com/yuriyo/tz-voice-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/yuriyo/tz-voice-chat/actions/workflows/ci.yml) [![license](https://img.shields.io/npm/l/tz-voice-chat)](https://github.com/yuriyo/tz-voice-chat/blob/main/LICENSE)

A complete **voice assistant** you can run in one command, and the building blocks to make your own:

```
Microphone → VAD → speech-to-text → your chat logic (or an LLM) → text-to-speech → speaker
```

- **Run it now:** `npx tz-voice-chat` — a ready web app with a Settings page. No `.env`, no code.
- **Make it yours:** React hooks and components for the browser, plus an Express router for the server. Replace any stage — in particular the "chat logic" — with your own.
- **Pick your providers:** every stage works locally for free *or* in the cloud, switchable at runtime.

| Stage | Local · free | Cloud |
|---|---|---|
| Speech-to-text | Whisper in the browser | OpenAI transcription, ElevenLabs Scribe |
| Chat | In-browser SmolLM2 (slow and simple), any OpenAI-compatible server (Ollama, LM Studio, vLLM, on-premise) | OpenRouter, OpenAI, Anthropic (Claude), Hugging Face |
| Text-to-speech | Kokoro (browser or server), Web Speech API, any OpenAI-compatible TTS server (e.g. Piper) | OpenAI, ElevenLabs |

## Contents

1. [Quick start](#quick-start)
2. [Use it from a phone or another computer](#use-it-from-a-phone-or-another-computer) — the microphone needs HTTPS
3. [Architecture overview](#architecture-overview) — the big picture, **why a server is needed**, one conversation turn, the state machine
4. [Components](#components) — what each piece does and where it lives
5. [Build your own chat](#build-your-own-chat) — a complete, tested project, step by step
6. [Reference](#reference) — hooks, components, server API, settings
7. [Troubleshooting](#troubleshooting)

---

## Quick start

```bash
npx tz-voice-chat            # then open http://127.0.0.1:3000
```

Requires Node 18+ and a modern browser. The install is light: one runtime dependency (`express`), no native code and no install scripts. Defaults work without any keys: Whisper `small.en` for speech-to-text, Kokoro (`af_bella`) for text-to-speech — both on WebGPU — and the in-browser SmolLM2 model for chat. The first load downloads the models (hundreds of MB).

Open the **Settings** page (gear icon) to choose a better chat model (OpenAI, Claude, Ollama…), cloud speech, voices and so on. Changes are saved and applied immediately — no restart. If something required is missing (say an API key for the provider you picked), a notice tells you what.

```
-p, --port <n>         Port (default $PORT or 3000)
    --host <addr>      Address to bind (default 127.0.0.1)
    --settings <file>  Settings file (default ~/.tz-voice-chat/settings.json, or $TZ_VOICE_CHAT_SETTINGS)
    --cert <file> --key <file>   Serve HTTPS (needed for the microphone on other devices — see below)
```

- **Export / Import** on the Settings page saves/loads every setting as a JSON file. The export **includes your API keys** — keep it private.
- The page never receives saved keys: a saved key shows as "Saved" and is replaced only when you type a new one.
- Environment variables (listed in the [settings reference](#settings-reference)) pre-seed the initial values; whatever you save in Settings wins.
- The server binds to loopback by default because the Settings endpoints can read and write API keys. Use `--host 0.0.0.0` only on a network you trust.

---

## Try it without installing

A static demo runs entirely in your browser: **https://yuriyo.github.io/tz-voice-chat/**. It uses the in-browser defaults (Whisper for speech recognition, a small SmolLM2 chat model, Kokoro for speech) and downloads about 500 MB of models from Hugging Face on the first visit; nothing is sent to any server of ours. It needs a recent desktop browser (WebGPU) and has no Settings page, cloud providers or Piper — for those run `npx tz-voice-chat`.

The demo is the package's own `<VoiceAssistant serverless vendorBase="…" />` mode, built by `npm run build:demo` (in `packages/tz-voice-chat`) and published by `.github/workflows/pages.yml`. You can host the same files on any static site: `serverless` skips the `/api` server, `vendorBase` says where the `vendor/` runtime files are (default `/vendor/`; call `setVendorBase()` if you use the lower-level `TZVoiceChat` hook).

## Use it from a phone or another computer

Browsers only expose the **microphone** (and **WebGPU**) to pages served over **`https://`** or from **`localhost`**. So:

| You open it as… | Page loads | Typed chat | Microphone / WebGPU |
|---|---|---|---|
| `http://localhost:4007` on the same computer | ✅ | ✅ | ✅ |
| `http://192.168.x.x:4007` from a phone or another computer | ✅ (needs `--host 0.0.0.0`) | ✅ | ❌ blocked by the browser |
| `https://…` with a trusted certificate | ✅ | ✅ | ✅ |

On a plain-`http` address the app still works: it shows a notice, **does not load speech recognition at all** (without a microphone Whisper could never be used, so nothing is downloaded for it), speaks replies with the browser's own voice, and typed chat runs. To talk to it from a phone you need HTTPS. Pick one:

**A. A local certificate (stays on your network).** [mkcert](https://github.com/FiloSottile/mkcert) makes certificates your devices can trust:

```bash
brew install mkcert                     # macOS; see the mkcert README for other systems
mkcert -install
mkcert 192.168.1.50 localhost           # use your computer's LAN IP; writes 192.168.1.50+1.pem and ...-key.pem
npx tz-voice-chat --host 0.0.0.0 --port 4007 \
  --cert 192.168.1.50+1.pem --key 192.168.1.50+1-key.pem
```

Then open `https://192.168.1.50:4007` on the phone. The phone must trust mkcert's root certificate: copy `rootCA.pem` (folder shown by `mkcert -CAROOT`) to it, install the profile, and on iPhone enable it under *Settings → General → About → Certificate Trust Settings* (see the mkcert README).

**B. A private network with HTTPS** such as Tailscale, or a tunnel (Cloudflare Tunnel, ngrok) pointing at `localhost:4007`. Tunnels are reachable from the internet: anyone with the URL could use your chat model and read or change the saved API keys, so protect them with the tunnel's access controls.

**C. For development only:** desktop Chrome has `chrome://flags/#unsafely-treat-insecure-origin-as-secure`. Safari on iPhone has no equivalent.

**Models are cached even without HTTPS.** Browsers provide the Cache API only on secure pages, so on a plain-`http` address the models used to be downloaded again on every page load. They are now kept in IndexedDB instead, in small chunks. (Over HTTPS or on `localhost` the normal browser cache is used.)

**The in-browser chat model is opt-in on phones.** It needs far more memory than most phone browsers allow and is a common cause of the page restarting, so on a phone it is not loaded automatically: the page offers *Load it anyway* and recommends a cloud chat provider. A good phone setup is a cloud model, or a model on your own computer: pick *OpenAI-compatible server* in Settings and point it at Ollama or LM Studio on your computer. The request is made by the tz-voice-chat server, so nothing heavy runs on the phone. If a page restarts while loading, it remembers the stage it had reached and, after two restarts on a phone, switches to a light *safe mode* and tells you where it stopped.

**Tips for phones:** models such as Whisper and Kokoro are hundreds of MB. On a phone it is usually nicer to use cloud speech and chat in Settings (OpenAI or ElevenLabs for speech, any chat provider), or the browser's built-in voice. WebGPU only exists in recent browsers and only over HTTPS; the app falls back when it is missing.

---

## Architecture overview

### The big picture

```
┌─ BROWSER  (your page) ───────────────────────────────────────────────────────────┐
│ UI            VoiceAssistant · SettingsPanel · AIAssistantButton                 │
│                      │  useVoiceAssistant (config, backends, Settings)           │
│ Pipeline      TZVoiceChat:   mic → VAD → STT → processInput() → TTS → speaker    │
│                                                                                  │
│ Runs locally  Whisper (Web Worker) · Kokoro (WebGPU) · SmolLM2 · Web Speech API  │
└──────────────────────────────────────────────────────────────────────────────────┘
        │ same-origin HTTP:  /api/*   and   /vendor/*
┌─ YOUR SERVER  (tz-voice-chat/server, Express) ───────────────────────────────────┐
│ GET /config   PUT /settings    settings.json: API keys live HERE, not in the page│
│ POST /chat  /stt  /tts         adapters: one request shape in, provider's out    │
│ GET /models/*  Hugging Face    GET /vendor/*  ONNX · VAD · transformers runtime  │
└──────────────────────────────────────────────────────────────────────────────────┘
        │ server-to-server — the keys are attached here
┌─ PROVIDERS ──────────────────────────────────────────────────────────────────────┐
│ Chat    OpenAI · Anthropic · OpenRouter · Hugging Face · Ollama/LM Studio/vLLM   │
│ STT     OpenAI · ElevenLabs          TTS   OpenAI · ElevenLabs · Kokoro (server) · OpenAI-compatible │
│ Models  huggingface.co  (reached only through /models/*)                         │
└──────────────────────────────────────────────────────────────────────────────────┘
```

Everything in the top box runs in the page. Anything that needs a secret, a vendor API, or a large file goes through the server in the middle.

### Why a server is required

The browser can do speech recognition, speech synthesis and even a small LLM by itself. A server is needed for everything else — and it is intentionally thin:

```
 WITHOUT a server                                   WITH tz-voice-chat/server
 ────────────────                                   ─────────────────────────
 Browser ──(API key inside your JS)──▶ OpenAI       Browser ──▶ /api/chat ──(key stays here)──▶ OpenAI
    ✗ anyone can read the key in DevTools                ✓ the key never reaches the page
    ✗ many providers block or discourage direct          ✓ same origin: no CORS problems
      browser calls (CORS, keys in client code)          ✓ one stream format for every provider
    ✗ every provider streams in a different format       ✓ settings survive reloads and restarts
```

| Reason | What the server does |
|---|---|
| **Secrets** | API keys (OpenAI, Anthropic, ElevenLabs, OpenRouter, Hugging Face) are stored in `settings.json` on the server. `GET /settings` never returns them — only whether each one is set. |
| **CORS and browser limits** | Calls to provider APIs are made server-to-server, so they work regardless of what the vendor allows from a web page. This is also how a local model (Ollama, LM Studio) on the server's network becomes reachable. |
| **One streaming format** | Anthropic streams differently from OpenAI. The server converts every chat provider to the same OpenAI-style event stream, so the client has a single parser. |
| **Model files** | `GET /models/*` proxies Hugging Face downloads through your origin (cacheable, mirrorable, works behind a firewall). The browser never talks to huggingface.co directly. |
| **Runtime assets** | ONNX Runtime WASM files, the VAD model and the transformers/Kokoro bundles are loaded **by URL** at runtime, and must be same-origin. They ship inside the package (`vendor/`, about 62 MB — a ~16 MB download), and `createVendorRouter()` serves them at `/vendor/*`. Nothing is fetched from a CDN, and nothing native is installed. |
| **Server-side speech** | `server-kokoro` runs Kokoro in Node, so browsers without WebGPU still get good TTS. OpenAI/ElevenLabs STT and TTS are proxied here too, as is any OpenAI-compatible TTS server (Piper, LocalAI, Kokoro-FastAPI…). |
| **Persistent settings** | The Settings page saves to a file; the server applies changes live (and reloads server-side Kokoro when its parameters change). |

**When you don't need it:** if everything runs in the browser (Whisper + Web Speech or Kokoro on WebGPU + a `processInput` that calls your own backend) you only have to serve `/vendor/*` and the model downloads yourself. The moment you use any cloud provider, the server is what keeps the key safe.

### One conversation turn

```
 you speak
   │   VAD (voice-activity detection) finds the end of the utterance → 16 kHz audio
   ▼
 SPEECH-TO-TEXT ── Whisper in a Web Worker ───────────────── or ── POST /api/stt ──▶ OpenAI / ElevenLabs
   │   text                                                        (audio sent as a WAV file)
   │   → timing "transcribe"
   ▼
 processInput(text, history, signal)  ◀── YOUR CODE, or POST /api/chat ──▶ the configured provider
   │   an async generator: yields text chunks as they are produced
   │   → timing "think" = time to the first chunk
   ▼
 SENTENCE CHUNKER  small first chunk (fast first audio), then whole sentences (natural prosody)
   ▼
 TEXT-TO-SPEECH queue ── Kokoro (browser) ─ Web Speech ─ or ── POST /api/tts ──▶ server Kokoro / OpenAI / ElevenLabs / compatible
   │   audio clips are trimmed of silence and played back to back
   │   → timing "tts" = first sentence queued → audio starts
   ▼
 speaker

 BARGE-IN: if you start talking while it is speaking, playback stops and `signal` aborts the
 in-flight request, so your processInput can cancel its LLM call.
```

### Status state machine

`status` (from `TZVoiceChat`) tells your UI what to show:

```
 idle ──startListening()──▶ listening ──speech ends──▶ transcribing ──text──▶ thinking ──first chunk──▶ speaking
   ▲                           ▲                                                                          │
   └────stopListening()────────┴───── playback finished (back to listening while the mic is on) ◀────────┘
```

Typed messages (`submitText`) skip the first two steps and enter at `thinking`.

### Where settings come from

```
   built-in defaults  <  environment variables  <  router `defaults` option  <  saved settings file
   (shared/settingsSchema.js)                                                  (~/.tz-voice-chat/settings.json,
                                                                                 written by the Settings page)
```

One schema file, `shared/settingsSchema.js`, defines every setting (key, label, env variable, default, whether it is secret, when it is shown) and the "what is still missing" rules. The server validates with it and the Settings form is generated from it — so adding a setting means adding one entry.

---

## Components

```
tz-voice-chat
├── Client (import from 'tz-voice-chat')
│   ├── VoiceAssistant        full UI: status, setup notice, info card, mic button, input, transcript, Settings
│   │   ├── SettingsPanel         Settings page (form from the schema, save, import / export)
│   │   └── AIAssistantButton     animated mic button with waveform and microphone picker
│   ├── useVoiceAssistant     "batteries included" hook: loads /config, picks the chat backend, tracks what's missing
│   │   └── TZVoiceChat           the pipeline hook:  VAD → STT → processInput → TTS  (+ transcript, status, timings)
│   │        └── modules/         vad · whisperWorker · chunker · ttsQueue · serverTtsQueue · webSpeechTts · wav
│   └── sendChatRequest / createLocalChatStream   the two ready-made `processInput` backends
│
├── Server (import from 'tz-voice-chat/server')
│   ├── createVoiceAssistantRouter()   Express router: /config /settings /stats /chat /stt /tts /models/*
│   │   ├── settings store      defaults < env < options < saved file; secrets stay server-side
│   │   └── adapters            chat (OpenAI-compatible · Anthropic) · stt (OpenAI · ElevenLabs) · tts (Kokoro · OpenAI · OpenAI-compatible · ElevenLabs)
│   └── createVendorRouter()           /vendor/* — ONNX runtime, VAD, transformers, Kokoro (from node_modules)
│
└── CLI  `tz-voice-chat`   server + vendor assets + prebuilt web page, in one command
```

| Component | You'd use it to… |
|---|---|
| `VoiceAssistant` | drop in a finished UI (one line) |
| `useVoiceAssistant` | build your own UI but keep config, backends and Settings handled for you |
| `TZVoiceChat` | build your own UI **and** your own chat logic, with full control over every option |
| `AIAssistantButton` | reuse just the animated mic button |
| `SettingsPanel` | reuse just the Settings page |
| `createVoiceAssistantRouter` | get `/stt` `/tts` `/chat` `/models` `/settings` without writing them |
| `createVendorRouter` | serve the browser runtime assets without copying files |

### Choose your level

```
 Level 1  CLI                  npx tz-voice-chat                                     no code
 Level 2  Drop-in UI           <VoiceAssistant /> + router                           ~10 lines
 Level 3  Your UI              useVoiceAssistant + your JSX (+ SettingsPanel)        your layout, our plumbing
 Level 4  Your UI + your brain TZVoiceChat({ processInput })  + router for speech     full control   ◀── the tutorial below
```

---

## Build your own chat

This tutorial builds **Level 4**: your own React UI and your own chat logic (the "brain"), with tz-voice-chat doing the hard parts — microphone, voice detection, speech-to-text, sentence chunking, text-to-speech and interruptions. The brain here is a tiny echo so it runs without keys; in the last step you swap it for a real LLM, RAG, tools — anything that can produce text.

The project in steps 1–6, and the Level 3 shortcut after it, was built and run exactly as written (Node 20, Express 5, Vite). The Ollama snippet in step 7 is illustrative.

### 1. Project setup

```bash
mkdir my-voice-chat && cd my-voice-chat
npm init -y && npm pkg set type=module
npm install tz-voice-chat express react react-dom
npm install -D vite @vitejs/plugin-react
mkdir src
npm pkg set scripts.dev="vite" scripts.build="vite build" scripts.start="node server.js"
```

### 2. The server — `server.js`

The server does what the browser must not: model downloads, runtime files, keys and cloud calls. You mount the package router, then add **your** endpoint beside it.

```js
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVoiceAssistantRouter, createVendorRouter } from 'tz-voice-chat/server';

const app = express();

// Everything the browser must not do itself: model downloads, API keys, cloud STT/TTS, settings.
const { router, ready } = createVoiceAssistantRouter();
app.use('/api', router);                  // /api/config /api/stt /api/tts /api/models/* ...
app.use('/vendor', createVendorRouter()); // ONNX / VAD / transformers runtime files

// YOUR chat logic. Swap this echo for an LLM call, RAG, tool use, a database lookup...
app.post('/api/ask', express.json(), async (req, res) => {
  const { messages } = req.body;
  const last = messages.at(-1)?.content ?? '';
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  for (const word of `You said: ${last}`.split(' ')) {
    res.write(word + ' ');                       // stream as you generate
    await new Promise((r) => setTimeout(r, 60));
  }
  res.end();
});

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'dist');
app.use(express.static(dist));
app.use((req, res) => res.sendFile(path.join(dist, 'index.html'))); // SPA fallback (works in Express 4 and 5)

const port = process.env.PORT || 3000;
ready().then(() => app.listen(port, () => console.log(`http://localhost:${port}`)));
```

- `createVoiceAssistantRouter()` gives you `/api/config`, `/api/stt`, `/api/tts`, `/api/models/*`, `/api/chat`, `/api/settings` …
- `createVendorRouter()` serves the browser runtime files at `/vendor/*`.
- `/api/ask` is your brain. It receives the whole conversation and streams plain text back. (Express 4 or 5 both work.)

### 3. The page — `index.html`

Two things must exist before your app starts: an import map (Kokoro imports `@huggingface/transformers` by bare name) and the VAD scripts (a classic bundle that defines `window.vad`).

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My voice chat</title>
    <style>body { margin: 0; background: #0f172a; }</style>
    <!-- kokoro-js imports @huggingface/transformers as a bare specifier at runtime. -->
    <script type="importmap">
      { "imports": { "@huggingface/transformers": "/vendor/transformers/transformers.min.js" } }
    </script>
    <!-- The VAD bundle is a classic script that defines window.vad (and needs onnxruntime-web first). -->
    <script src="/vendor/ort/ort.wasm.min.js"></script>
    <script src="/vendor/vad/bundle.min.js"></script>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

### 4. Vite — `vite.config.js`

```js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// /vendor/* files are served by the Express server at runtime, never bundled.
const isVendor = (id) => id.startsWith('/vendor/');

export default defineConfig({
  plugins: [
    react(),
    { name: 'vendor-external', enforce: 'pre', resolveId: (id) => (isVendor(id) ? { id, external: true } : null) },
  ],
  // Serve the package as-is in dev: pre-bundling would break its relative Web Worker URLs.
  optimizeDeps: { exclude: ['tz-voice-chat'] },
  server: { proxy: { '/api': 'http://localhost:3000', '/vendor': 'http://localhost:3000' } },
  build: { rollupOptions: { external: isVendor } },
  worker: { rollupOptions: { external: isVendor } },
});
```

- `/vendor/*` is never bundled — Express serves it at runtime.
- `optimizeDeps.exclude` is needed in dev because Vite's dependency pre-bundling breaks the package's Web Worker URLs.
- In dev the proxy sends `/api` and `/vendor` to Express, so run `npm start` (after one `npm run build`) in one terminal and `npm run dev` in another. Vite prints a harmless warning that the classic `<script>` tags "can't be bundled without type=module" — they are meant to stay as they are.

### 5. The app — `src/main.jsx` and `src/App.jsx`

```jsx
import { createRoot } from 'react-dom/client';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(<App />);
```

This is the heart of it:

```jsx
import { useState } from 'react';
import { TZVoiceChat, AIAssistantButton } from 'tz-voice-chat';
import 'tz-voice-chat/style.css';

// Your "brain": an async generator. It receives what the user said, the whole conversation
// and an AbortSignal (fired when the user interrupts), and yields text as it is produced.
async function* ask(text, history, signal) {
  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: history }),
    signal,
  });
  if (!res.ok) throw new Error(await res.text());
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    yield decoder.decode(value, { stream: true });
  }
}

export default function App() {
  const chat = TZVoiceChat({
    processInput: ask,
    systemPrompt: 'You are a concise voice assistant.',
    // STT: Whisper runs in a Web Worker in the browser (downloaded once, ~40 MB for tiny).
    whisperModel: 'onnx-community/whisper-tiny.en', whisperDtype: 'q8', whisperDevice: 'wasm',
    // TTS: start with the browser's built-in voices — no download, works everywhere.
    // Upgrade later: 'kokoro' (needs WebGPU), 'server-kokoro', 'openai' or 'elevenlabs'.
    ttsProvider: 'webspeech',
    modelProxyUrl: '/api/models/',
  });
  const [draft, setDraft] = useState('');

  return (
    <main style={{ maxWidth: 640, margin: '2rem auto', fontFamily: 'system-ui', color: '#e2e8f0' }}>
      <h1>My voice chat <small>({chat.status})</small></h1>

      <AIAssistantButton
        status={chat.status}
        active={chat.micEnabled}
        loading={chat.loading}
        analyser={chat.liveAnalyser}
        onToggle={chat.micEnabled ? chat.stopListening : chat.startListening}
        devices={chat.devices}
        selectedMicId={chat.selectedMicId}
        onDeviceChange={chat.setSelectedMicId}
      />
      {chat.loading && <p>Loading models… whisper {Math.round(chat.progress.whisper * 100)}%, tts {Math.round(chat.progress.kokoro * 100)}%</p>}

      <form onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { chat.submitText(draft); setDraft(''); } }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="…or type a message" disabled={chat.loading} />
      </form>

      {chat.transcript.map((m) => (
        <p key={m.id}>
          <b>{m.role}:</b> {m.content}{' '}
          {m.timings && <small>{Object.entries(m.timings).map(([k, v]) => `${k.replace('Ms', '')} ${v} ms`).join(' · ')}</small>}
        </p>
      ))}
      {chat.streamingMessage !== null && <p><b>assistant:</b> {chat.streamingMessage}…</p>}
      {chat.error && <p style={{ color: '#fca5a5' }}>Error: {chat.error}</p>}
    </main>
  );
}
```

What to notice:

- **`processInput` is the only thing you must supply.** It is an async generator `(text, history, signal)`. `history` is the full `[{ role, content }]` array (system prompt first). Yield text as you get it — the pipeline speaks sentence by sentence while you are still generating. Throw an error and it appears in `chat.error`.
- **`signal`** aborts when the user interrupts (barge-in) or stops listening. Pass it to `fetch` (or your LLM SDK) so the request is cancelled.
- **`chat.status`** drives your UI (`idle` → `listening` → `transcribing` → `thinking` → `speaking`).
- **`chat.transcript`** entries have `id`, `role`, `content` and `timings` (`transcribeMs` on your messages; `thinkMs` and `ttsMs` on the assistant's).
- **`submitText(text)`** feeds typed text through the same pipeline as speech.
- **Speech options:** this example uses Whisper (in a Web Worker, downloaded once) and the browser's built-in voices, so it needs no big download. The comment shows the upgrade path; the table in [TZVoiceChat options](#tzvoicechatoptions) lists everything.

### 6. Run it

```bash
npm run build
npm start                 # http://localhost:3000   (PORT=3001 npm start to change the port)
```

Open the page, wait for the models to load, then type a message or click the mic and talk. You should see your words, the streamed reply, and per-message timings. Click the mic button again to stop.

### 7. Swap in a real brain

Only `/api/ask` changes. Keep the same contract — receive `messages`, stream text back — and the browser code stays as is. For example, with any OpenAI-compatible server (Ollama shown):

```js
app.post('/api/ask', express.json(), async (req, res) => {
  const upstream = await fetch('http://localhost:11434/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'llama3.2', messages: req.body.messages, stream: true }),
  });
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of upstream.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
      const token = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content;
      if (token) res.write(token);
    }
  }
  res.end();
});
```

This is the place for retrieval over your documents, tool calls, a database lookup, or business rules — `history` has everything the user said so far. Or skip writing a brain at all and let the package do it:

### Shortcut: keep our chat backends, build only the UI (Level 3)

If you don't need custom logic, `useVoiceAssistant` loads the settings from the server, wires STT/TTS/chat accordingly, tracks what is missing, and handles `Esc`. You write only the layout:

```jsx
import { useState } from 'react';
import { useVoiceAssistant, AIAssistantButton, SettingsPanel } from 'tz-voice-chat';
import 'tz-voice-chat/style.css';

export default function App() {
  // Reads /api/config, wires STT/TTS from the saved settings, picks the chat backend
  // (server proxy or in-browser model), exposes what is still missing, and handles Esc.
  const { chat, info, loading, missing, reload } = useVoiceAssistant();
  const [showSettings, setShowSettings] = useState(false);

  if (showSettings) {
    return (
      <div className="tz-va"> {/* the package's style scope */}
        <SettingsPanel onSaved={reload} onClose={() => setShowSettings(false)} />
      </div>
    );
  }

  return (
    <main style={{ maxWidth: 640, margin: '2rem auto', fontFamily: 'system-ui', color: '#e2e8f0' }}>
      <h1>
        My assistant <small>({chat.status})</small>{' '}
        <button onClick={() => setShowSettings(true)}>Settings</button>
      </h1>

      {missing.length > 0 && <p style={{ color: '#fde68a' }}>Setup incomplete: {missing.map((m) => m.message).join(' ')}</p>}
      {info && <p><small>Chat: {info.chatReady ? `${info.chatProvider} · ${info.chatModel}` : 'not configured'}</small></p>}

      <AIAssistantButton
        status={chat.status}
        active={chat.micEnabled}
        loading={loading}
        analyser={chat.liveAnalyser}
        onToggle={chat.micEnabled ? chat.stopListening : chat.startListening}
        devices={chat.devices}
        selectedMicId={chat.selectedMicId}
        onDeviceChange={chat.setSelectedMicId}
      />

      {chat.transcript.map((m) => <p key={m.id}><b>{m.role}:</b> {m.content}</p>)}
      {chat.streamingMessage !== null && <p><b>assistant:</b> {chat.streamingMessage}…</p>}
      {chat.error && <p style={{ color: '#fca5a5' }}>Error: {chat.error}</p>}
    </main>
  );
}
```

With this, the chat model (OpenAI, Claude, Ollama, in-browser…) and the speech providers are whatever the user picks on the Settings page. Wrapping `SettingsPanel` in `<div className="tz-va">` gives it the package's styles.

### Upgrading speech quality

Change only the speech options in `TZVoiceChat({...})` (or pick them in Settings when using `useVoiceAssistant`):

| Want | Use | Needs |
|---|---|---|
| Natural local voice | `ttsProvider: 'kokoro'`, `kokoroBrowserDevice: 'webgpu'`, `kokoroDtype: 'fp32'` | WebGPU browser; first load downloads 80–330 MB |
| Local voice, any browser | `ttsProvider: 'server-kokoro'` | runs in Node on your server (CPU) |
| Cloud voices | `ttsProvider: 'openai'` or `'elevenlabs'` | the key saved in Settings; `ttsServerUrl: '/api/tts'` |
| Cloud transcription | `sttProvider: 'server'` | `/api/stt` with OpenAI or ElevenLabs configured in Settings |
| More accurate local STT | `whisperModel: 'onnx-community/whisper-base.en'` or `small.en` | larger one-time download |

---

## Reference

### `TZVoiceChat(options)`

The pipeline hook. Returns the state and controls below. Option changes re-initialise the speech models.

#### TZVoiceChat options

| Option | Default | Description |
|---|---|---|
| `processInput` | — (**required**) | `async function*(text, history, signal)` yielding text chunks |
| `systemPrompt` | short spoken-style prompt | First message of every conversation |
| `sttProvider` | `'whisper'` | `'whisper'` (in the browser), `'server'` (POST a WAV to `sttServerUrl`, expects `{ text }`) or `'none'`. Speech recognition is never loaded when the page has no microphone API |
| `sttServerUrl` | `'/api/stt'` | Endpoint for `sttProvider: 'server'` |
| `whisperModel` | `'onnx-community/whisper-tiny.en'` | Hugging Face model id |
| `whisperDtype` | `'q8'` | `'q4'` · `'q8'` · `'fp16'` · `'fp32'` (q4/q8 are promoted to fp32 on WebGPU) |
| `whisperDevice` | `'wasm'` | `'wasm'` (CPU) or `'webgpu'` (`'cpu'` is accepted as an alias for `'wasm'`) |
| `ttsProvider` | `'server-kokoro'` | `'kokoro'` (browser) · `'server-kokoro'` · `'openai'` · `'openai-compatible'` · `'elevenlabs'` · `'webspeech'`; every value except `kokoro` and `webspeech` posts to `ttsServerUrl` |
| `ttsVoice` | `'af_bella'` | Voice name / id for the provider |
| `ttsSpeed` | `1` | Kokoro speech-rate multiplier |
| `ttsServerUrl` | `'/api/tts'` | POST `{ text, voice }` → audio |
| `ttsSpeechRate` / `ttsSpeechPitch` | `1` / `1` | Web Speech |
| `kokoroDtype` | `'q8'` | Browser Kokoro precision |
| `kokoroBrowserDevice` | `'wasm'` | `'wasm'` or `'webgpu'` (see [Troubleshooting](#troubleshooting)) |
| `modelProxyUrl` | `'/api/models/'` | Base URL for model downloads |

#### Return value

| Field | Type | Description |
|---|---|---|
| `status` | `string` | `idle` · `listening` · `transcribing` · `thinking` · `speaking` |
| `loading` | `boolean` | Speech models still loading |
| `progress` | `{ whisper, kokoro }` | Load progress, 0–1 |
| `error` | `string \| null` | Last error (cleared by `startListening`) |
| `transcript` | `Array<{ id, role, content, time, timings? }>` | Completed turns. `timings`: `transcribeMs` (user), `thinkMs` and `ttsMs` (assistant) |
| `streamingMessage` | `string \| null` | The assistant reply while it streams |
| `micEnabled` | `boolean` | Microphone open |
| `startListening()` / `stopListening()` | `() => Promise \| void` | Open / close the mic and pipeline |
| `submitText(text)` | `(string) => void` | Send typed text through the pipeline |
| `speak(text)` | `(string) => void` | Speak text directly |
| `liveAnalyser` | `AnalyserNode \| null` | For waveform displays |
| `devices` · `selectedMicId` · `setSelectedMicId` | | Microphone list and selection |

### `useVoiceAssistant({ apiBase = '/api', systemPrompt })`

Returns `{ chat, info, config, memory, llmProgress, note, loading, missing, reload }`: `chat` is the full `TZVoiceChat` result; `info` the server's `/config`; `missing` the list of unmet required settings (`{ key, message, scope }`); `reload()` re-reads the config after settings change; `memory` is `{ browser, server }` bytes. It also stops listening on `Esc`.

### `<VoiceAssistant />`

Props: `apiBase` (`'/api'`), `title`, `showInfo` (`true`), `systemPrompt`, `className`.

### `<AIAssistantButton />`

Props: `status`, `active`, `loading`, `analyser`, `onToggle`, `devices`, `selectedMicId`, `onDeviceChange`, `inputData` / `sendData` (a send state for typed text), and theming: `accentColor`, `uiColor`, `size`, `barHue`, `barHueRange`, `barSat`, `barLit`, `barLitRange`.

### `<SettingsPanel apiBase onSaved onClose />`

The Settings page. `onSaved` receives the saved result (call `reload()` there); `onClose` shows a "Back" button.

### Server exports (`tz-voice-chat/server`)

| Export | Description |
|---|---|
| `createVoiceAssistantRouter({ settingsFile?, defaults? })` | Returns `{ router, ready, settings }`. `defaults` are initial setting values (the saved file still wins). `await ready()` pre-loads server Kokoro if selected. |
| `createVendorRouter()` | Express router for `/vendor/*` runtime assets (bundled in the package) |
| `loadKokoro()` / `generateWav(text, voice, speed)` | Server-side Kokoro |

#### HTTP endpoints (relative to where you mount the router)

| Endpoint | Description |
|---|---|
| `GET /config` | Public configuration for the client, plus `missing`, `chatReady` |
| `GET /settings` | Editable values; secrets are **never** returned — only `secretsSet` |
| `PUT /settings` | Save a partial update (or `{ settings: {...} }` from an export). Unknown or invalid keys are reported in `ignored`. `null` clears a saved value. |
| `GET /settings/export` | Every setting **including secrets**, as a download |
| `POST /chat` | Body `{ messages }` → OpenAI-style SSE stream for any configured chat provider |
| `POST /stt` | Body: a WAV file → `{ text }` (OpenAI or ElevenLabs) |
| `POST /tts` | Body `{ text, voice? }` → audio (Kokoro WAV, or MP3/WAV from OpenAI, ElevenLabs or a compatible server) |
| `GET /models/*` | Hugging Face model-file proxy |
| `GET /stats` | Server memory (`rss`, `heapUsed`) |

Also: `OPENAI_BASE_URL`, `ANTHROPIC_BASE_URL`, `ELEVENLABS_BASE_URL` override the vendor endpoints (proxies, gateways, test doubles).

### Text-to-speech from your own server (Piper and others)

Choose **OpenAI-compatible server** under Text-to-speech and point it at any server that implements the OpenAI `POST /v1/audio/speech` protocol: the app sends `{ model, input, voice, response_format }` and plays back the audio that comes back. LocalAI and Kokoro-FastAPI speak this protocol, and so can an on-premise gateway (openedai-speech did too, but its README says it is obsolete and no longer updated). Set the base URL (for example `http://localhost:8000/v1`), the model name and the voice exactly as that server names them.

[Piper](https://github.com/OHF-Voice/piper1-gpl) has its own `/synthesize` API rather than the OpenAI one, so it cannot be used directly. The repository ships a ready-made adapter in [`examples/piper`](https://github.com/yuriyo/tz-voice-chat/tree/main/examples/piper): a `Dockerfile`, a `docker-compose.yml` and one Python file that serves `POST /v1/audio/speech` and downloads each voice the first time it is used.

```sh
docker compose -f examples/piper/docker-compose.yml up -d --build
```

(or without Compose: `docker build -t piper-openai examples/piper && docker run -d --name piper-openai -p 8000:8000 -v piper-voices:/voices piper-openai`.)

Nothing is downloaded at start: the first request for a voice downloads it (60–140 MB, a few seconds) into the volume and uses it, and every later request or restart is instant. Any [Piper voice](https://rhasspy.github.io/piper-samples) name works, and `GET /v1/models` lists them all. Then choose the "OpenAI-compatible server" provider with base URL `http://localhost:8000/v1` and a voice name from `GET /v1/models` as both model and voice, for example `en_US-lessac-high`. Piper and its espeak-ng phonemizer are GPL-licensed: they are installed when you build that image and run as a separate service, and nothing from them ships in this package. The example is not part of the npm package. From inside Docker use `host.docker.internal` instead of `localhost`.

### Settings reference

Every setting can be set as an environment variable (initial value) or on the Settings page (saved to the settings file). Secrets are never sent to the browser.

**Chat model**

| Setting | Env variable | Default | Notes |
|---|---|---|---|
| `chatProvider` | `OPENAI_PROVIDER` | `local` | `(none)`, `local`, `openai-compatible`, `openrouter`, `openai`, `anthropic`, `huggingface` |
| `openrouterApiKey` | `OPENROUTER_API_KEY` | — | Secret. Get one at https://openrouter.ai/keys |
| `openrouterModel` | `OPENROUTER_MODEL` | `gpt-4o-mini` | e.g. openai/gpt-4o-mini, or a ":free" model |
| `openaiApiKey` | `OPENAI_API_KEY` | — | Secret. Used for OpenAI chat, transcription and/or TTS. Get one at https://platform.openai.com/api-keys |
| `openaiChatModel` | `OPENAI_CHAT_MODEL` | `gpt-4o-mini` |  |
| `anthropicApiKey` | `ANTHROPIC_API_KEY` | — | Secret. Get one at https://console.anthropic.com/settings/keys |
| `anthropicModel` | `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Haiku is the fastest — best for voice |
| `huggingfaceApiKey` | `HUGGINGFACE_API_KEY` | — | Secret. A token with read scope |
| `compatBaseUrl` | `OPENAI_COMPAT_BASE_URL` | `http://localhost:11434/v1` | Must serve /chat/completions. Ollama :11434, LM Studio :1234, vLLM :8000. From inside Docker use host.docker.internal instead of localhost. |
| `compatModel` | `OPENAI_COMPAT_MODEL` | — | Exactly as the server names it, e.g. llama3.2 or qwen2.5:7b-instruct |
| `compatApiKey` | `OPENAI_COMPAT_API_KEY` | — | Secret. Leave empty if the server needs no key (most local servers). |
| `systemPrompt` | — | — | Leave blank for the built-in short, spoken-style prompt. |

**Speech-to-text**

| Setting | Env variable | Default | Notes |
|---|---|---|---|
| `sttProvider` | `STT_PROVIDER` | `whisper` | `whisper`, `openai`, `elevenlabs` |
| `openaiSttModel` | `OPENAI_STT_MODEL` | `whisper-1` | Uses the OpenAI API key below |
| `openaiSttLanguage` | `OPENAI_STT_LANGUAGE` | — | ISO-639-1 code such as en; blank = detect automatically |
| `elevenlabsApiKey` | `ELEVENLABS_API_KEY` | — | Secret. Used for ElevenLabs speech-to-text and/or text-to-speech. Get one at https://elevenlabs.io/app/settings/api-keys |
| `elevenlabsSttModel` | `ELEVENLABS_STT_MODEL` | `scribe_v2` |  |
| `elevenlabsLanguage` | `ELEVENLABS_STT_LANGUAGE` | — | ISO code such as en or de; blank = detect automatically |
| `whisperModel` | `WHISPER_MODEL` | `onnx-community/whisper-small.en` | `onnx-community/whisper-tiny.en`, `onnx-community/whisper-base.en`, `onnx-community/whisper-small.en` |
| `whisperDtype` | `WHISPER_DTYPE` | `fp32` | `q8`, `q4`, `fp16`, `fp32` |
| `whisperDevice` | `WHISPER_DEVICE` | `webgpu` | `wasm`, `webgpu` |

**Text-to-speech**

| Setting | Env variable | Default | Notes |
|---|---|---|---|
| `ttsProvider` | `TTS_PROVIDER` | `kokoro` | `kokoro`, `server-kokoro`, `webspeech`, `openai`, `elevenlabs` |
| `kokoroVoice` | `KOKORO_VOICE` | `af_bella` | e.g. af_bella, af_sarah, am_adam |
| `kokoroSpeed` | `KOKORO_SPEED` | `1` | 1 = normal; 1.1–1.2 often sounds more natural |
| `kokoroDtype` | `KOKORO_DTYPE` | `fp32` | `q8`, `q4`, `q4f16`, `fp16`, `fp32`. q4/q8 are promoted to fp32 on WebGPU |
| `kokoroBrowserDevice` | `KOKORO_BROWSER_DEVICE` | `webgpu` | `wasm`, `webgpu` |
| `kokoroDevice` | `KOKORO_DEVICE` | `cpu` | `cpu` |
| `openaiTtsModel` | `OPENAI_TTS_MODEL` | `tts-1` |  |
| `openaiTtsVoice` | `OPENAI_TTS_VOICE` | `alloy` |  |
| `ttsCompatBaseUrl` | `TTS_COMPAT_BASE_URL` | `http://localhost:8000/v1` | Used when `ttsProvider` is `openai-compatible`. Must serve `POST /audio/speech`. |
| `ttsCompatModel` | `TTS_COMPAT_MODEL` | `tts-1` | Model name exactly as the server calls it (for Piper-style servers often the voice name). |
| `ttsCompatVoice` | `TTS_COMPAT_VOICE` | `alloy` |  |
| `ttsCompatFormat` | `TTS_COMPAT_FORMAT` | — | `mp3`, `wav` or blank for the server default. |
| `ttsCompatApiKey` | `TTS_COMPAT_API_KEY` | — | Secret. Leave empty if the server needs no key. |
| `elevenlabsVoiceId` | `ELEVENLABS_VOICE_ID` | `21m00Tcm4TlvDq8ikWAM` | Default is the premade "Rachel" voice. Copy another voice's ID from your ElevenLabs voice library. |
| `elevenlabsTtsModel` | `ELEVENLABS_TTS_MODEL` | `eleven_flash_v2_5` | Flash is the lowest latency — best for voice chat |
| `webSpeechVoice` | `WEBSPEECH_VOICE` | — | Exact voice name; blank = browser default |
| `webSpeechRate` | `WEBSPEECH_RATE` | `1` | 0.1 – 10 |
| `webSpeechPitch` | `WEBSPEECH_PITCH` | `1` | 0 – 2 |

---

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| **Blank or black page on a phone / another computer** | The page was opened over plain `http://` on a network address. Older versions crashed there (no `navigator.mediaDevices`); current versions load and explain. For the microphone use HTTPS — see [Use it from a phone](#use-it-from-a-phone-or-another-computer). |
| **The page restarts and downloads again and again on a phone** | Two causes. (1) On plain `http` there was no cache, so every reload re-downloaded the models — fixed, they are now kept in IndexedDB. (2) The tab may run out of memory while loading and the browser reloads it. On phones the in-browser chat model now loads only after the speech models are ready, and after 3 starts that never finished loading the app enters **safe mode** (smallest Whisper model, browser voice, no in-browser chat model) until you press *Retry full load*. For a lasting fix on a phone use cloud chat and speech in Settings. |
| **Stuck on "Finishing up…"** | Fixed in recent versions: the in-browser chat model never started on pages with nothing slow to load. Update the package; the status line now says "Starting the in-browser chat model…" with its own progress gauge. |
| **Microphone never starts**, `window.vad` is undefined | Your page is missing the `ort` / VAD `<script>` tags or the import map ([step 3](#3-the-page--indexhtml)). Microphone access also needs `https://` or `localhost`. |
| **`Unsupported device: "cpu"`** | The browser build accepts only `wasm` or `webgpu`. Use `whisperDevice: 'wasm'` (`'cpu'` is auto-mapped by this package). |
| **Kokoro never finishes loading / is very slow** | The model is 80–330 MB depending on precision, and it downloads through your server — a slow link means a long first load. Browser Kokoro on `wasm` runs on the main thread and can be very slow; prefer `webgpu`, `server-kokoro`, or the Web Speech API. |
| **Chat says "not configured"** | Open Settings and pick a provider. If the provider needs a key, the notice names it. |
| **OpenAI-compatible server unreachable** | The *tz-voice-chat server* makes the request, so the URL must be reachable from there. Inside Docker, use `host.docker.internal` instead of `localhost`. |
| **`app.get('*')` throws in your own server** | You are on Express 5, which dropped bare `*` routes. Use a final `app.use(...)` fallback as in [step 2](#2-the-server--serverjs). The package's own router works with either version. |
| **Vite dev: "Model load failed"** | Add `optimizeDeps: { exclude: ['tz-voice-chat'] }` ([step 4](#4-vite--viteconfigjs)). In dev, a package linked with a symlink from outside the project root is also blocked by Vite — install a real copy (`npm pack` + install the tarball) to test. |
| **`ttsProvider: 'server-kokoro'` says it needs `kokoro-js`** | Server-side Kokoro is an optional extra, so installing tz-voice-chat stays light and free of native code: run `npm install kokoro-js`. Its dependency `onnxruntime-node` downloads binaries at install time; on Linux x64 use `ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm install kokoro-js` (CPU inference is unaffected). Or use Kokoro in the browser, OpenAI, ElevenLabs or Web Speech. |
| **Settings file is lost in Docker** | It lives in the container's home directory. Mount a volume at `~/.tz-voice-chat`, or pass `settingsFile`. |
| **Port already in use** | `--port` (CLI) or `PORT` (your server). |

## Security notes

- Keep the server on loopback (the CLI default) or behind your own authentication: `/settings` can read and replace API keys, `/chat` spends your provider credits, and the OpenAI-compatible provider makes requests to a URL set in Settings.
- The settings file is written with owner-only permissions (`0600`).
- Exported settings contain secrets. Treat them like a password file.

## License

MIT
