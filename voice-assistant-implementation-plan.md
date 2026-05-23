# Voice Assistant Implementation Plan
**Stack: Whisper (STT) + OpenAI Chat API + Kokoro (TTS) + VAD + Barge-in — runs entirely in-browser**

---

## Architecture Overview

```
Mic Stream → VAD → Whisper (STT) → OpenAI Chat API (streaming)
                                           ↓
                              Sentence Chunker → Kokoro TTS Queue → AudioContext
                                           ↑
                              Barge-in: VAD interrupts playback
```

---

## Module Breakdown

### M1 — Model Loader
*Responsible for eager-loading all heavy models before first use.*

- Load Whisper via `pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', { dtype: 'q8' })`
- Load Kokoro via `KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-ONNX', { dtype: 'q8' })`
- Expose a `modelsReady: Promise` that the UI blocks on
- Show per-model download progress (both expose `progress_callback`)
- Device selection: try WebGPU first, fall back to WASM

### M2 — Mic & VAD
*Responsible for continuous mic capture and speech boundary detection.*

- Use `@ricky0123/vad-web` (`MicVAD`)
- Callbacks needed:
  - `onSpeechStart` → trigger barge-in if assistant is speaking
  - `onSpeechEnd(float32Array)` → pass audio to Whisper
- Config to tune: `positiveSpeechThreshold`, `negativeSpeechThreshold`, `minSpeechFrames`, `preSpeechPadFrames`
- VAD runs in a Worker via `workletURL` + `modelURL` (its own ONNX Silero model)
- Must request `getUserMedia` only after user gesture (browser policy)

### M3 — Whisper STT
*Responsible for transcribing a float32 audio chunk to text.*

- Input: `Float32Array` at 16kHz (VAD already provides this sample rate)
- Call: `whisper(audio, { language: 'english', task: 'transcribe' })`
- Output: `{ text: string }`
- Run in a **Web Worker** to avoid blocking the main thread during inference
- Queue incoming audio chunks; process serially (Whisper is not concurrent)

### M4 — OpenAI Chat (streaming)
*Responsible for maintaining conversation state and streaming LLM responses.*

- Maintain `messages[]` array (system prompt + history)
- On each new transcript, append `{ role: 'user', content }` and call `/v1/chat/completions` with `stream: true`
- Read the SSE stream via `ReadableStream` + `TextDecoder`
- Pass each delta chunk to M5 (sentence chunker)
- On completion, append full assistant message to `messages[]`
- API key provided by user at runtime (stored in memory only, never persisted)
- Add a `systemPrompt` config for assistant persona

### M5 — Sentence Chunker
*Responsible for splitting the streaming token flow into TTS-ready chunks.*

- Accumulate tokens in a string buffer
- Split on sentence boundaries: `.`, `!`, `?`, `...`, followed by space or end of stream
- Minimum chunk length (~20 chars) to avoid Kokoro being called for single words
- On stream end, flush remaining buffer regardless of punctuation
- Emit each sentence to M6 (TTS queue)

### M6 — Kokoro TTS Queue
*Responsible for generating audio from sentences and scheduling playback.*

- Maintain a FIFO queue of `Promise<AudioBuffer>`
- On each sentence from M5: immediately call `tts.generate(sentence)` (non-blocking, adds to queue)
- Playback worker picks from the front of the queue, waits if not ready yet
- Track current `AudioBufferSourceNode` so it can be stopped on barge-in
- On barge-in signal: `currentSource.stop()`, drain queue, cancel in-flight Kokoro calls if possible

### M7 — Barge-in Controller
*Responsible for coordinating interruption across modules.*

- State machine: `IDLE | LISTENING | TRANSCRIBING | SPEAKING`
- `onSpeechStart` from VAD while in `SPEAKING` state:
  1. Signal M6 to stop playback and drain queue
  2. Signal M4 to abort the current fetch (via `AbortController`)
  3. Transition to `LISTENING`
- `onSpeechStart` while in `TRANSCRIBING`: queue the interruption (finish current Whisper pass first)
- Emit state changes to UI

### M8 — UI
*Responsible for user-facing controls and status display.*

- Loading screen with per-model progress bars (M1)
- API key input field (memory-only)
- Waveform / VAD activity indicator (animates when speech detected)
- Chat transcript (user utterances + assistant responses rendered as they stream)
- State badge: Idle / Listening / Thinking / Speaking
- Mute button (pauses VAD)
- Single HTML file (no bundler) — import all modules from CDN

---

## State Machine

```
        ┌──────────────────────────────────────────────┐
        │                                              ▼
[IDLE] ──speechStart──► [LISTENING] ──speechEnd──► [TRANSCRIBING]
  ▲                          ▲                         │
  │                          │                         │ transcript ready
  │                    barge-in (from                  ▼
  │                    SPEAKING state)           [LLM_STREAMING]
  │                                                    │
  │                                                    │ first sentence ready
  │                                                    ▼
  └──────────────queue empty────────────────────── [SPEAKING]
```

---

## CDN Dependencies

```js
// Transformers.js (Whisper)
import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3/dist/transformers.min.js';

// Kokoro TTS
import { KokoroTTS } from 'https://cdn.jsdelivr.net/npm/kokoro-js@1/dist/kokoro.min.js';

// VAD
import { MicVAD } from 'https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@0.0.22/dist/bundle.min.js';
```

> Kokoro and VAD both ship their own ONNX model files. Configure their `modelURL` / `workletURL` to point to the same CDN paths.

---

## File Structure

Single HTML file with ES module `<script type="module">`. No bundler required.

```
index.html
  ├── <style>                   UI styles
  └── <script type="module">
        ├── modelLoader          M1 — eager model init
        ├── vadModule            M2 — mic + VAD
        ├── whisperModule        M3 — STT inference (Web Worker)
        ├── openaiModule         M4 — chat completions + streaming
        ├── chunker              M5 — sentence boundary splitting
        ├── ttsQueue             M6 — Kokoro queue + AudioContext playback
        ├── bargeIn              M7 — interruption state machine
        └── ui                   M8 — DOM, state badges, transcript
```

---

## Implementation Order

| Step | Modules | Goal |
|------|---------|------|
| 1 | M1 | Models loading and working in isolation |
| 2 | M2 + M3 | Mic → VAD → Whisper → `console.log(transcript)` |
| 3 | M4 | Transcript → OpenAI streaming → `console.log` token deltas |
| 4 | M5 + M6 | Sentence chunker + Kokoro playing audio in sequence |
| 5 | M7 | Barge-in: VAD `onSpeechStart` stops playback + aborts fetch |
| 6 | M8 | Full UI: state badges, transcript display, progress bars |

---

## Streaming Pipeline Detail

The main UX win is to **stream OpenAI output and feed sentence-chunks to Kokoro** rather than waiting for the full response. This gets first audio playing ~1–2s after the user speaks.

```js
// Rough shape of the streaming pipeline

const stream = await openai.chat.completions.create({
  model: 'gpt-4o',
  messages: [...history, { role: 'user', content: transcript }],
  stream: true,
});

let buffer = '';
for await (const chunk of stream) {
  buffer += chunk.choices[0]?.delta?.content ?? '';
  const { sentences, remainder } = extractCompleteSentences(buffer);
  buffer = remainder;
  for (const sentence of sentences) {
    audioQueue.push(tts.generate(sentence)); // non-blocking
  }
}
// flush remainder
if (buffer.trim()) audioQueue.push(tts.generate(buffer));
```

---

## Known Risks & Mitigations

| Risk | Mitigation |
|------|-----------|
| Kokoro WASM ~300MB first load | Show progress bar; browser caches after first visit |
| Whisper blocks main thread | Run in Web Worker |
| VAD false positives (music, background noise) | Tune thresholds; add noise gate |
| OpenAI API key exposed in client | Warn user; optionally proxy through a backend |
| Kokoro can't cancel mid-generation | Keep queue short; discard queued-but-not-started items on barge-in |
| Browser autoplay policy blocks audio | Gate `AudioContext.resume()` behind user gesture |
| WebGPU not available on all browsers | Graceful fallback to WASM with performance warning |
| `getUserMedia` denied | Show clear permission error with retry button |
