# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A browser voice assistant (mic → VAD → Whisper STT → LLM → TTS) split into two parts in one repo:

- **Root app** (`src/`, `server/`): a demo React + Express app that consumes the library.
- **`packages/tz-voice-chat/`**: the reusable library (`TZVoiceChat` hook + `AIAssistantButton` component), published to npm as `tz-voice-chat`. The root app aliases to its source in dev; the Docker build builds it from this repo and links it in place of the npm-registry copy.

No test or lint tooling is configured.

## Commands

Root app:
- `npm run dev` — Vite dev server on :5173, proxies `/api` to :3000. Requires the Express server running (`npm run server`) for `/api/*`.
- `npm run server` — Express backend on :3000 (also serves `dist/` in production).
- `npm run build` — Vite production build to `dist/`. Run `node scripts/copy-vendor.mjs` first (populates `public/vendor/`).
- Container flow (README's supported path): `docker compose up --build`, then open http://localhost:3000. The Dockerfile builds `packages/tz-voice-chat`, symlinks it over `node_modules/tz-voice-chat`, then runs `copy-vendor.mjs` and `npm run build`. Changed `.env` values are only picked up after `docker compose up -d --force-recreate`.

Library (`packages/tz-voice-chat`):
- `npm run build` (in that directory) — builds `dist/index.js`, `dist/index.cjs`, `dist/style.css`. `dist/` is gitignored and not committed; the Dockerfile builds it, so no manual rebuild is needed for the container. Bump `version` in its `package.json` for publishes (`prepublishOnly` runs the build).

Config is via `.env` (see `.env.example`): `OPENAI_PROVIDER` (`openrouter`|`huggingface`) with matching API key, `TTS_PROVIDER` (`server-kokoro`|`openai`|`kokoro`|`webspeech`), plus Whisper/Kokoro model, dtype, and device settings.

## Architecture

**Library pipeline** (`packages/tz-voice-chat/src/`): `TZVoiceChat.js` is the hook that orchestrates a state machine (`idle → listening → transcribing → thinking → speaking`). It composes `modules/`: `modelLoader` (loads Whisper/Kokoro with progress), `vad` (mic + speech boundaries, barge-in), `chunker` (splits the streaming LLM output into sentences), and one of three TTS queues (`ttsQueue` browser Kokoro, `serverTtsQueue`, `webSpeechTts`). Whisper runs in `workers/whisperWorker.js`. The consumer supplies `processInput` — an async generator `(text, history, signal)` yielding response tokens; the library is LLM-agnostic. `AIAssistantButton.jsx/.scss` is the UI.

**Root app** (`src/App.jsx`): fetches `/api/config` from the server, maps it into library options (TTS provider, Whisper/Kokoro settings, `modelProxyUrl`), then picks an LLM backend: the server proxy (`src/api/openaiClient.js` → `/api/chat`) if the server has an API key, otherwise an in-browser model (`src/api/localClient.js` + `src/workers/llmWorker.js`).

**Server** (`server/index.js`, `server/tts.js`): `/api/config` (exposes env-derived settings to the client), `/api/chat` (proxies to OpenRouter/Hugging Face to keep keys off the browser), `/api/tts` (server-side Kokoro via onnxruntime-node, or OpenAI TTS), `/api/models/*` (proxy for model files).

**Vendored runtime assets**: the client never loads from a CDN. `scripts/copy-vendor.mjs` copies onnxruntime-web, VAD, transformers, and kokoro bundles from `node_modules` to `public/vendor/`, and code loads them via `/vendor/...` dynamic imports. Both Vite configs mark `/vendor/*` as external (including the separate `worker.rollupOptions` pass) so Rollup/import-analysis leaves them alone — keep this when touching those configs.

## Gotchas

- Dev vs prod resolution: in `vite.config.js`, dev aliases `tz-voice-chat` (and `tz-voice-chat/style.css` → the SCSS source) to `packages/tz-voice-chat/src`, so library edits hot-reload. Production (Docker) builds use the library built from `packages/` in the same build, so library source changes reach the container without publishing to npm.
- The library's `vite.config.js` has a `fixWorkerUrls` plugin that rewrites absolute `"/assets/` worker URLs to `"./assets/` so consumers can resolve the worker from `node_modules`. Don't remove it.
- `voice-assistant-implementation-plan.md` is the original design doc (fully in-browser design); the current implementation also has a server-side TTS/proxy path, so the code is the source of truth.
