import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadKokoro, generateWav } from './tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
app.use(express.json());

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const HUGGINGFACE_API_KEY = process.env.HUGGINGFACE_API_KEY;
const PROVIDER = process.env.OPENAI_PROVIDER || 'openrouter';
const KOKORO_DTYPE          = process.env.KOKORO_DTYPE          || 'q8';
const KOKORO_DEVICE         = process.env.KOKORO_DEVICE         || 'cpu';   // server-side (onnxruntime-node)
const KOKORO_BROWSER_DEVICE = process.env.KOKORO_BROWSER_DEVICE || 'wasm'; // browser-side (TTS_PROVIDER=kokoro)
const WHISPER_MODEL = process.env.WHISPER_MODEL || 'onnx-community/whisper-tiny.en';
const WHISPER_DTYPE = process.env.WHISPER_DTYPE || 'q8';
const WHISPER_DEVICE = process.env.WHISPER_DEVICE || 'cpu';
const TTS_PROVIDER    = process.env.TTS_PROVIDER    || 'server-kokoro';  // server-kokoro | openai | kokoro | webspeech
const KOKORO_VOICE    = process.env.KOKORO_VOICE    || 'af_bella';
const OPENAI_API_KEY  = process.env.OPENAI_API_KEY  || '';         // for TTS_PROVIDER=openai
const OPENAI_TTS_MODEL = process.env.OPENAI_TTS_MODEL || 'tts-1';
const OPENAI_TTS_VOICE = process.env.OPENAI_TTS_VOICE || 'alloy';
const WEBSPEECH_VOICE = process.env.WEBSPEECH_VOICE || '';
const WEBSPEECH_RATE  = parseFloat(process.env.WEBSPEECH_RATE  ?? '1');
const WEBSPEECH_PITCH = parseFloat(process.env.WEBSPEECH_PITCH ?? '1');

// Lets the frontend know whether a server-side API key is available so it can
// decide whether to use the server proxy or fall back to a local in-browser LLM.
app.get('/api/config', (req, res) => {
  res.json({
    hasApiKey: Boolean(OPENROUTER_API_KEY) || Boolean(HUGGINGFACE_API_KEY),
    chatProvider: PROVIDER,
    chatModel: PROVIDER === 'huggingface' ? 'gpt2' : (process.env.OPENROUTER_MODEL || 'gpt-4o-mini'),
    kokoroDevice: KOKORO_DEVICE,
    kokoroDtype: KOKORO_DTYPE,
    kokoroBrowserDevice: KOKORO_BROWSER_DEVICE,
    whisperModel: WHISPER_MODEL,
    whisperDtype: WHISPER_DTYPE,
    whisperDevice: WHISPER_DEVICE,
    ttsProvider: TTS_PROVIDER,
    kokoroVoice: KOKORO_VOICE,
    openaiTtsModel: OPENAI_TTS_MODEL,
    openaiTtsVoice: OPENAI_TTS_VOICE,
    webSpeechVoice: WEBSPEECH_VOICE,
    webSpeechRate: WEBSPEECH_RATE,
    webSpeechPitch: WEBSPEECH_PITCH,
  });
});

// Server process memory, shown in the UI info card.
app.get('/api/stats', (req, res) => {
  const { rss, heapUsed } = process.memoryUsage();
  res.json({ rss, heapUsed });
});

app.post('/api/chat', async (req, res) => {
  const { messages } = req.body;
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).send('Invalid request payload');
  }

  try {
    if (PROVIDER === 'huggingface') {
      if (!HUGGINGFACE_API_KEY) {
        return res.status(500).send('Hugging Face API key is missing');
      }
      const prompt = messages.map(m => `${m.role}: ${m.content}`).join('\n') + '\nassistant:';
      const response = await fetch('https://api-inference.huggingface.co/models/gpt2', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${HUGGINGFACE_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ inputs: prompt, parameters: { max_new_tokens: 200, return_full_text: false } })
      });
      const data = await response.json();
      if (data.error) {
        return res.status(500).send(data.error);
      }
      const text = Array.isArray(data) ? data[0]?.generated_text || '' : data.generated_text || '';
      res.setHeader('Content-Type', 'text/plain;charset=UTF-8');
      res.write(text);
      res.end();
      return;
    }

    if (!OPENROUTER_API_KEY) {
      return res.status(500).send('OpenRouter API key is missing');
    }

    const body = {
      model: process.env.OPENROUTER_MODEL || 'gpt-4o-mini',
      messages,
      stream: true,
      max_tokens: 1250,
      temperature: 0.7
    };

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).send(errorText);
    }

    res.setHeader('Content-Type', 'text/plain;charset=UTF-8');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      res.write(chunk);
    }

    res.end();
  } catch (err) {
    console.error(err);
    res.status(500).send(err.message || 'Unexpected proxy error');
  }
});

app.post('/api/tts', async (req, res) => {
  const { text, voice, model } = req.body;
  if (!text) return res.status(400).send('text is required');

  try {
    // ── Server-side Kokoro ──────────────────────────────────────────────────────
    if (TTS_PROVIDER === 'server-kokoro') {
      const wavBuf = await generateWav(text, voice || KOKORO_VOICE);
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuf.length));
      return res.end(wavBuf);
    }

    // ── OpenAI TTS ───────────────────────────────────────────────────────────
    if (TTS_PROVIDER === 'openai') {
      if (!OPENAI_API_KEY) return res.status(500).send('OPENAI_API_KEY is not configured');
      const response = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: model || OPENAI_TTS_MODEL,
          voice: voice || OPENAI_TTS_VOICE,
          input: text,
        }),
      });
      if (!response.ok) {
        const errText = await response.text();
        return res.status(response.status).send(errText);
      }
      res.setHeader('Content-Type', 'audio/mpeg');
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(value);
      }
      return res.end();
    }

    // ── webspeech — no server-side audio, client handles it natively ─────────
    return res.status(400).send(`TTS_PROVIDER "${TTS_PROVIDER}" does not use a server-side audio endpoint`);
  } catch (err) {
    console.error('[/api/tts]', err);
    res.status(500).send(err.message || 'TTS error');
  }
});

// ── HuggingFace model proxy ───────────────────────────────────────────────────
// Keeps all AI model traffic on our own origin. The browser (via transformers.js
// with env.remoteHost = '/api/models/') requests:
//   GET /api/models/org/repo/resolve/revision/path/to/file
// and we proxy it to:
//   https://huggingface.co/org/repo/resolve/revision/path/to/file
// HF LFS redirects are followed server-side; the response is streamed back so
// large weight files (hundreds of MB) are never buffered in memory.
app.get('/api/models/*', async (req, res) => {
  const hfPath = req.params[0];

  // Allow only safe path characters — prevent open-redirect / SSRF abuse.
  if (!/^[\w][\w.\-/]*$/.test(hfPath)) {
    return res.status(400).json({ error: 'Invalid model path' });
  }

  const hfUrl = `https://huggingface.co/${hfPath}`;
  try {
    const upstream = await fetch(hfUrl, {
      headers: {
        'User-Agent': 'voice-assistant/1.0',
        // Forward Range header so large files can be resumed.
        ...(req.headers.range ? { Range: req.headers.range } : {}),
      },
      redirect: 'follow',
    });

    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'etag']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }

    // Stream body without buffering (important for multi-hundred-MB weight files).
    const { Readable } = await import('node:stream');
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (err) {
    console.error('[/api/models proxy]', err.message);
    if (!res.headersSent) res.status(502).json({ error: 'Model proxy failed' });
  }
});

app.use(express.static(path.resolve(__dirname, '../dist')));
app.get('*', (req, res) => {
  res.sendFile(path.resolve(__dirname, '../dist/index.html'));
});

const port = process.env.PORT || 3000;

async function start() {
  // Load the Kokoro model fully before the HTTP server starts accepting
  // connections. This way the first TTS request has no cold-start latency.
  // The model is cached in ~/.cache/huggingface/hub/ across restarts when a
  // Docker volume is mounted at that path.
  if (TTS_PROVIDER === 'server-kokoro') {
    await loadKokoro();
  }

  app.listen(port, () => {
    console.log(`Voice assistant server listening on http://0.0.0.0:${port}`);
  });
}

start().catch(err => {
  console.error('[startup]', err.message);
  process.exit(1);
});
