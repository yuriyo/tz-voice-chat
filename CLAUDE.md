# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A browser voice assistant (mic → VAD → Whisper STT → LLM → TTS) in one repo, split by design so the **package holds all the logic and the app is a minimal demo wrapper**:

- **`packages/tz-voice-chat/`**: the library, published to npm as `tz-voice-chat`. It is also a runnable product: `npx tz-voice-chat` (`bin/tz-voice-chat.js` → `server/run.js`) serves the API router, `/vendor/*` assets (bundled in the package's `vendor/`, `server/vendor.js`) and a prebuilt client page (`dist-app/`, built from `app/`). Client: `VoiceAssistant` (full UI incl. Settings page), `SettingsPanel`, `useVoiceAssistant`, `TZVoiceChat` (pipeline hook), `AIAssistantButton`. Server: `tz-voice-chat/server` exports `createVoiceAssistantRouter()` and `createVendorRouter()`.
- **Root app** (`src/App.jsx`, `server/index.js`): renders `<VoiceAssistant />` and mounts the router at `/api`, then serves `dist/`. New features belong in the package, not here.

No test or lint tooling is configured.

## Secure context

The microphone and WebGPU exist only on https:// pages and localhost. On plain http (e.g. a phone opening `http://<lan-ip>`) `navigator.mediaDevices`/`navigator.gpu` are undefined: the library guards every use, `useVoiceAssistant` reports `warnings` and falls back to CPU Whisper + Web Speech TTS, and `VoiceAssistant` has an error boundary so a render error shows a message, never a blank page. The CLI serves HTTPS with `--cert/--key`.

## Model loading robustness

Phones (`isPhone()`, override `?phone=1|0`): the in-browser LLM is opt-in (localStorage `tz-voice-chat:allowLocalLlm`, "Load it anyway"), models load staged, and safe mode trips after 2 unfinished starts (3 elsewhere). Breadcrumbs in localStorage `tz-voice-chat:stage` record how far a load got (crashes leave no error), shown in the notice after a restart.

Staged loading (phones load the in-browser LLM only after the speech models): the start trigger must NOT watch `chat.loading` alone — when nothing slow loads (plain http, browser voice) it never changes and the LLM never starts (the iPhone "Finishing up…" hang). `useVoiceAssistant` uses an `appliedConfig` effect that runs after the speech pipeline started initialising. Test it on desktop with `?stagedLoad=1` (`?stagedLoad=0` disables it).

When the page has no `navigator.mediaDevices` (plain http), `TZVoiceChat` does not start Whisper at all (`noMic`), and `useVoiceAssistant` sets `sttProvider: 'none'`; the UI shows `STT off`.

transformers.js reports progress per file; `modules/progress.js` combines it into one monotonic fraction (weight files only) for all three gauges (Whisper, Kokoro, local LLM). Plain-http pages have no Cache API, so `modules/idbCache.js` provides a chunked IndexedDB `customCache` (installed by the Whisper/LLM workers and the Kokoro loader via `installModelCache`). `useVoiceAssistant` loads the in-browser LLM after the speech models on phones and has a crash-loop guard (localStorage key `tz-voice-chat:boot`): 3 starts that never reached "loaded" within 10 minutes → persistent safe mode until `retryFullLoad()`.

## Static demo (GitHub Pages)

`<VoiceAssistant serverless vendorBase=…>` (and `useVoiceAssistant({ serverless, vendorBase })`) runs with no server: config comes from `schemaDefaults()`, models come from huggingface.co directly, the Settings page and `/stats` are skipped. Runtime files are never hard-coded to `/vendor/`: main-thread code uses `modules/assets.js` (`getVendorBase()`), workers get `vendorBase` in their init message. `demo/` + `vite.demo.config.js` + `scripts/build-demo.mjs` (`npm run build:demo` → `dist-demo/`, base `./`, vendor copied next to the page) are deployed by `.github/workflows/pages.yml`. Test under a sub-path (Pages serves `/<repo>/`), not at the root.

## Settings model

`packages/tz-voice-chat/shared/settingsSchema.js` is the single source of truth (keys, labels, env var names, defaults, secret flags, `showWhen`, "missing parameter" rules); the server and the Settings form both import it. Effective settings = defaults < env vars < router `defaults` option < saved settings file (`~/.tz-voice-chat/settings.json`, mode 0600, `server/settings.js`). Saving via `PUT /api/settings` applies immediately (server Kokoro reloads when its params change; the client calls `reload()` from `useVoiceAssistant`). Secrets never go to the page (`GET /settings` returns only `secretsSet`); only `GET /settings/export` includes them. Defaults are Whisper small.en fp32/webgpu, browser Kokoro af_bella fp32/webgpu, and the in-browser SmolLM2 chat (provider `local`); if a chosen provider lacks a required value (e.g. an API key) the app still starts and shows a setup notice. Add a setting by adding a field to the schema (plus wiring where it is consumed).

## Commands

Root app:
- `npm run dev` — Vite dev server on :5173, proxies `/api` to :3000. Requires the Express server running (`npm run server`) for `/api/*`.
- `npm run server` — Express backend on :3000 (also serves `dist/` in production).
- `npm run build` — Vite production build to `dist/`. Run `node scripts/copy-vendor.mjs` first (populates `public/vendor/`).
- Container flow (README's supported path): `docker compose up --build`, then open http://localhost:3000. Changed `.env` values are only picked up after `docker compose up -d --force-recreate`.

Library (`packages/tz-voice-chat`):
- `npm run build` (in that directory) — builds the library bundle to `dist/` and the standalone page to `dist-app/` (both gitignored; the Dockerfile builds `dist/`). `npm start` runs the CLI (`--port`, `--host`, `--settings`). The server half (`server/`) is plain ESM shipped as source, no build. Bump `version` for publishes (`prepublishOnly` runs the build).
- The root app depends on it as `file:packages/tz-voice-chat` (symlink in `node_modules`), so Docker and dev both use the in-repo copy, never the registry one.

Release: `.github/workflows/release.yml` publishes the library to npm and creates a GitHub Release when a `v<version>` tag is pushed (the tag must equal `packages/tz-voice-chat/package.json` version; pre-release versions like `1.2.0-beta.1` publish under the `next` dist-tag). Needs the repo secret `NPM_TOKEN`. To release: bump the version, commit, `git tag v<version> && git push origin v<version>`. `ci.yml` builds the library and app, runs `npm publish --dry-run`, and an `install-smoke` job that installs the packed tarball into an empty project (with install scripts) and starts the CLI.

The demo app is configured via `.env` (see `.env.example`) as initial values — the same env var names the schema maps — and the Settings page can override them at runtime (saved file inside the container is lost on recreate unless `~/.tz-voice-chat` is a volume). The Whisper `device` is `wasm`|`webgpu` (`cpu` is accepted as an alias for `wasm`).

## Architecture

**Client pipeline** (`packages/tz-voice-chat/src/`): `TZVoiceChat.js` is a state machine (`idle → listening → transcribing → thinking → speaking`) composing `modules/`: `modelLoader` (Kokoro), `vad` (mic + speech boundaries, barge-in), `chunker` (streaming LLM output → sentences), and one of three TTS queues (`ttsQueue` browser Kokoro, `serverTtsQueue`, `webSpeechTts`). Whisper runs in `workers/whisperWorker.js`. The caller supplies `processInput`, an async generator `(text, history, signal)` yielding response tokens, so the pipeline is LLM-agnostic. Transcript entries carry `timings` (`transcribeMs`, `thinkMs`, `ttsMs`).

**Batteries-included layer**: `useVoiceAssistant` fetches `<apiBase>/config`, maps it to TZVoiceChat options, and picks the LLM backend: server proxy (`api/serverChat.js` → `<apiBase>/chat`) if the server has an API key, otherwise an in-browser SmolLM2 (`api/localChat.js` + `workers/llmWorker.js`). `VoiceAssistant` renders the UI around it; styles are in `VoiceAssistant.scss`, namespaced `.tz-va`.

**Server** (`packages/tz-voice-chat/server/`): `index.js` is the router; `tts.js` runs Kokoro in Node via kokoro-js (`/tts` with `server-kokoro`). `openai-tts.js` is the OpenAI-compatible `/audio/speech` adapter (provider `openai-compatible`; Piper is meant to run behind such a server — it is GPL, so never bundle it or espeak-ng into this MIT package).

**Install footprint (important):** the published package has ONE runtime dependency (`express`). The browser runtime files (onnxruntime-web, VAD, transformers.js bundle, browser Kokoro) are copied into `packages/tz-voice-chat/vendor/` at build time by `scripts/bundle-vendor.mjs` from devDependencies, so consumers never install `@huggingface/transformers`/`kokoro-js`. This is deliberate: their `onnxruntime-node@1.21.0` install script downloads binaries from GitHub Releases, which broke Linux x64 installs when Microsoft made the `microsoft/onnxruntime` repo private (Nov 2026). `transformers` 4.x was tried and is NOT a drop-in (Whisper pipeline fails; see branch `experiment/transformers-4`). Server-side Kokoro (`kokoro-js`) is an optional peer, imported lazily in `server/tts.js`. The `install-smoke` CI job guards all this.

**Vendored runtime assets**: the client never loads from a CDN. `scripts/copy-vendor.mjs` copies onnxruntime-web, VAD, transformers, and kokoro bundles from `node_modules` to `public/vendor/`, and code loads them via `/vendor/...` dynamic imports. Both Vite configs mark `/vendor/*` as external (including the separate `worker.rollupOptions` pass) — keep this when touching them.

## Gotchas

- Dev vs prod resolution: in the root `vite.config.js`, dev aliases `tz-voice-chat` (and `tz-voice-chat/style.css` → `VoiceAssistant.scss`) to `packages/tz-voice-chat/src`, so library edits hot-reload. Production/Docker builds use the library's built `dist/`; the Dockerfile builds it first.
- The Docker runner stage copies only `packages/tz-voice-chat/server` (plus its `package.json`) for the router; the client bundle is already inside the app's `dist/`.
- The library's `vite.config.js` has a `fixWorkerUrls` plugin that rewrites absolute `"/assets/` worker URLs to `"./assets/` so consumers can resolve workers from `node_modules`. Don't remove it.
- `voice-assistant-implementation-plan.md` is the original design doc (fully in-browser design); the code is the source of truth.
