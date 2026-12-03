# Voice Assistant

**[▶ Live demo](https://yuriyo.github.io/tz-voice-chat/)** · **[tz-voice-chat on npm](https://www.npmjs.com/package/tz-voice-chat)** (`npx tz-voice-chat`) · [package README](packages/tz-voice-chat/README.md)

This repository holds the `tz-voice-chat` npm package (`packages/tz-voice-chat`) and a small demo app that uses it.

Containerized Node + React voice assistant prototype.

## What this includes

- React frontend running in a container
- Node Express backend proxy for Hugging Face / OpenRouter inference
- Browser-side model loader for Whisper-style STT and Kokoro-style TTS via CDN
- VAD-driven speech capture and a streaming pipeline
- Dev environment configured with Docker and VS Code devcontainer

## Run in container

1. Build and start the container. Do not run any local `npm install` or `npm run build` on your host machine:

```bash
docker compose up --build
```

2. Open `http://localhost:3000` in your browser.

> The container builds the React app internally and serves only the built static artifacts from the image. Local `node_modules` and local builds are not used.

## API key setup

The backend can use either provider:

- `OPENAI_PROVIDER=openrouter`
- `OPENROUTER_API_KEY=<your key>`

or

- `OPENAI_PROVIDER=huggingface`
- `HUGGINGFACE_API_KEY=<your token>`

### OpenRouter

1. Sign up at https://openrouter.ai
2. Create an API key from the dashboard
3. Set `OPENROUTER_API_KEY` in the container environment

For free testing with OpenRouter, use the `gpt-4o-mini` model. It is a lightweight, low-cost model suitable for API exploration and basic conversational testing.

### Hugging Face

1. Sign up at https://huggingface.co
2. Go to Settings → Access Tokens
3. Create a token with `read` scope
4. Set `HUGGINGFACE_API_KEY` in the container environment

## Notes

- The app uses browser CDN imports for model loading inside the client.
- The container environment is the only supported runtime; no local `npm start` is required.
- The backend exposes `/api/chat` to keep API credentials off the browser.
