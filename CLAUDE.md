# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A browser voice assistant (mic → VAD → Whisper STT → LLM → TTS) in one repo, split by design so the **package holds all the logic and the app is a minimal demo wrapper**:

- **`packages/tz-voice-chat/`**: the library, published to npm as `tz-voice-chat`. Client: `VoiceAssistant` (full UI), `useVoiceAssistant` (config fetch, LLM backend selection, memory polling, Esc), `TZVoiceChat` (pipeline hook), `AIAssistantButton`. Server: `tz-voice-chat/server` exports `createVoiceAssistantRouter()` (Express router: `/config`, `/stats`, `/chat`, `/tts`, `/models/*`).
- **Root app** (`src/App.jsx`, `server/index.js`): renders `<VoiceAssistant />` and mounts the router at `/api`, then serves `dist/`. New features belong in the package, not here.

No test or lint tooling is configured.

## Commands

Root app:
- `npm run dev` — Vite dev server on :5173, proxies `/api` to :3000. Requires the Express server running (`npm run server`) for `/api/*`.
- `npm run server` — Express backend on :3000 (also serves `dist/` in production).
- `npm run build` — Vite production build to `dist/`. Run `node scripts/copy-vendor.mjs` first (populates `public/vendor/`).
- Container flow (README's supported path): `docker compose up --build`, then open http://localhost:3000. Changed `.env` values are only picked up after `docker compose up -d --force-recreate`.

Library (`packages/tz-voice-chat`):
- `npm run build` (in that directory) — builds the client bundle to `dist/` (`index.js`, `index.cjs`, `style.css`, worker assets). `dist/` is gitignored; the Dockerfile builds it. The server half (`server/`) is plain ESM shipped as source, no build. Bump `version` for publishes (`prepublishOnly` runs the build).
- The root app depends on it as `file:packages/tz-voice-chat` (symlink in `node_modules`), so Docker and dev both use the in-repo copy, never the registry one.

Release: `.github/workflows/release.yml` publishes the library to npm and creates a GitHub Release when a `v<version>` tag is pushed (the tag must equal `packages/tz-voice-chat/package.json` version; pre-release versions like `1.2.0-beta.1` publish under the `next` dist-tag). Needs the repo secret `NPM_TOKEN`. To release: bump the version, commit, `git tag v<version> && git push origin v<version>`. `ci.yml` builds the library and app and runs `npm publish --dry-run` on PRs and pushes to `main`.

Config is via `.env` (see `.env.example`): `OPENAI_PROVIDER` (`openrouter`|`huggingface`) with matching API key, `TTS_PROVIDER` (`server-kokoro`|`openai`|`kokoro`|`webspeech`), plus Whisper/Kokoro model, dtype, and device settings. `createVoiceAssistantRouter(options)` reads these env vars by default; options override.

## Architecture

**Client pipeline** (`packages/tz-voice-chat/src/`): `TZVoiceChat.js` is a state machine (`idle → listening → transcribing → thinking → speaking`) composing `modules/`: `modelLoader` (Kokoro), `vad` (mic + speech boundaries, barge-in), `chunker` (streaming LLM output → sentences), and one of three TTS queues (`ttsQueue` browser Kokoro, `serverTtsQueue`, `webSpeechTts`). Whisper runs in `workers/whisperWorker.js`. The caller supplies `processInput`, an async generator `(text, history, signal)` yielding response tokens, so the pipeline is LLM-agnostic. Transcript entries carry `timings` (`transcribeMs`, `thinkMs`, `ttsMs`).

**Batteries-included layer**: `useVoiceAssistant` fetches `<apiBase>/config`, maps it to TZVoiceChat options, and picks the LLM backend: server proxy (`api/serverChat.js` → `<apiBase>/chat`) if the server has an API key, otherwise an in-browser SmolLM2 (`api/localChat.js` + `workers/llmWorker.js`). `VoiceAssistant` renders the UI around it; styles are in `VoiceAssistant.scss`, namespaced `.tz-va`.

**Server** (`packages/tz-voice-chat/server/`): `index.js` is the router; `tts.js` runs Kokoro in Node via kokoro-js (`/tts` with `server-kokoro`).

**Vendored runtime assets**: the client never loads from a CDN. `scripts/copy-vendor.mjs` copies onnxruntime-web, VAD, transformers, and kokoro bundles from `node_modules` to `public/vendor/`, and code loads them via `/vendor/...` dynamic imports. Both Vite configs mark `/vendor/*` as external (including the separate `worker.rollupOptions` pass) — keep this when touching them.

## Gotchas

- Dev vs prod resolution: in the root `vite.config.js`, dev aliases `tz-voice-chat` (and `tz-voice-chat/style.css` → `VoiceAssistant.scss`) to `packages/tz-voice-chat/src`, so library edits hot-reload. Production/Docker builds use the library's built `dist/`; the Dockerfile builds it first.
- The Docker runner stage copies only `packages/tz-voice-chat/server` (plus its `package.json`) for the router; the client bundle is already inside the app's `dist/`.
- The library's `vite.config.js` has a `fixWorkerUrls` plugin that rewrites absolute `"/assets/` worker URLs to `"./assets/` so consumers can resolve workers from `node_modules`. Don't remove it.
- `voice-assistant-implementation-plan.md` is the original design doc (fully in-browser design); the code is the source of truth.
