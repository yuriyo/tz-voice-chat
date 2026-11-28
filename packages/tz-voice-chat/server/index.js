/**
 * tz-voice-chat/server — Express router that backs the voice-assistant client.
 *
 *   import express from 'express';
 *   import { createVoiceAssistantRouter } from 'tz-voice-chat/server';
 *
 *   const app = express();
 *   const { router, ready } = createVoiceAssistantRouter();   // configured from env
 *   app.use('/api', router);
 *   await ready();                                            // pre-load server-side Kokoro
 *
 * Routes (relative to the mount point): GET /config, GET /stats, POST /chat,
 * POST /tts, GET /models/*  (Hugging Face model proxy).
 *
 * Every option defaults to the matching environment variable, so
 * `createVoiceAssistantRouter()` with a populated .env is enough.
 * Requires the optional peer deps `express` and (for TTS_PROVIDER=server-kokoro) `kokoro-js`.
 */

import express from 'express';
import { Readable } from 'node:stream';
import { configureKokoro, loadKokoro, generateWav } from './tts.js';

/**
 * @param {object} [options] Any value overrides its environment variable default.
 * @param {'openrouter'|'huggingface'} [options.provider]  OPENAI_PROVIDER (default 'openrouter')
 * @param {string} [options.openrouterApiKey]  OPENROUTER_API_KEY
 * @param {string} [options.openrouterModel]   OPENROUTER_MODEL (default 'gpt-4o-mini')
 * @param {string} [options.huggingfaceApiKey] HUGGINGFACE_API_KEY
 * @param {string} [options.ttsProvider]       TTS_PROVIDER: server-kokoro | openai | kokoro | webspeech
 * @param {string} [options.kokoroVoice]       KOKORO_VOICE
 * @param {string} [options.kokoroDtype]       KOKORO_DTYPE
 * @param {number} [options.kokoroSpeed]       KOKORO_SPEED speech-rate multiplier (default 1)
 * @param {string} [options.kokoroDevice]      KOKORO_DEVICE (server-side)
 * @param {string} [options.kokoroBrowserDevice] KOKORO_BROWSER_DEVICE
 * @param {string} [options.openaiApiKey]      OPENAI_API_KEY (for ttsProvider 'openai')
 * @param {string} [options.openaiTtsModel]    OPENAI_TTS_MODEL
 * @param {string} [options.openaiTtsVoice]    OPENAI_TTS_VOICE
 * @param {string} [options.whisperModel]      WHISPER_MODEL
 * @param {string} [options.whisperDtype]      WHISPER_DTYPE
 * @param {string} [options.whisperDevice]     WHISPER_DEVICE
 * @param {string} [options.webSpeechVoice]    WEBSPEECH_VOICE
 * @param {number} [options.webSpeechRate]     WEBSPEECH_RATE
 * @param {number} [options.webSpeechPitch]    WEBSPEECH_PITCH
 * @returns {{ router: import('express').Router, ready: () => Promise<void> }}
 */
export function createVoiceAssistantRouter(options = {}) {
  const env = process.env;
  const o = {
    provider:           env.OPENAI_PROVIDER        || 'openrouter',
    openrouterApiKey:   env.OPENROUTER_API_KEY,
    openrouterModel:    env.OPENROUTER_MODEL       || 'gpt-4o-mini',
    huggingfaceApiKey:  env.HUGGINGFACE_API_KEY,
    ttsProvider:        env.TTS_PROVIDER           || 'server-kokoro',
    kokoroVoice:        env.KOKORO_VOICE           || 'af_bella',
    kokoroDtype:        env.KOKORO_DTYPE           || 'q8',
    kokoroDevice:       env.KOKORO_DEVICE          || 'cpu',
    kokoroSpeed:        parseFloat(env.KOKORO_SPEED ?? '1') || 1,
    kokoroBrowserDevice: env.KOKORO_BROWSER_DEVICE || 'wasm',
    openaiApiKey:       env.OPENAI_API_KEY         || '',
    openaiTtsModel:     env.OPENAI_TTS_MODEL       || 'tts-1',
    openaiTtsVoice:     env.OPENAI_TTS_VOICE       || 'alloy',
    whisperModel:       env.WHISPER_MODEL          || 'onnx-community/whisper-tiny.en',
    whisperDtype:       env.WHISPER_DTYPE          || 'q8',
    whisperDevice:      env.WHISPER_DEVICE         || 'cpu',
    webSpeechVoice:     env.WEBSPEECH_VOICE        || '',
    webSpeechRate:      parseFloat(env.WEBSPEECH_RATE  ?? '1'),
    webSpeechPitch:     parseFloat(env.WEBSPEECH_PITCH ?? '1'),
    ...options,
  };

  configureKokoro({ dtype: o.kokoroDtype, device: o.kokoroDevice, voice: o.kokoroVoice });

  const router = express.Router();
  router.use(express.json());

  // Tells the client how it is configured so it can pick the server proxy or
  // fall back to an in-browser LLM, and which TTS/STT settings to use.
  router.get('/config', (req, res) => {
    res.json({
      hasApiKey: Boolean(o.openrouterApiKey) || Boolean(o.huggingfaceApiKey),
      chatProvider: o.provider,
      chatModel: o.provider === 'huggingface' ? 'gpt2' : o.openrouterModel,
      kokoroDevice: o.kokoroDevice,
      kokoroSpeed: o.kokoroSpeed,
      kokoroDtype: o.kokoroDtype,
      kokoroBrowserDevice: o.kokoroBrowserDevice,
      whisperModel: o.whisperModel,
      whisperDtype: o.whisperDtype,
      whisperDevice: o.whisperDevice,
      ttsProvider: o.ttsProvider,
      kokoroVoice: o.kokoroVoice,
      openaiTtsModel: o.openaiTtsModel,
      openaiTtsVoice: o.openaiTtsVoice,
      webSpeechVoice: o.webSpeechVoice,
      webSpeechRate: o.webSpeechRate,
      webSpeechPitch: o.webSpeechPitch,
    });
  });

  // Server process memory, shown in the client's info card.
  router.get('/stats', (req, res) => {
    const { rss, heapUsed } = process.memoryUsage();
    res.json({ rss, heapUsed });
  });

  router.post('/chat', async (req, res) => {
    const { messages } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).send('Invalid request payload');
    }

    try {
      if (o.provider === 'huggingface') {
        if (!o.huggingfaceApiKey) {
          return res.status(500).send('Hugging Face API key is missing');
        }
        const prompt = messages.map(m => `${m.role}: ${m.content}`).join('\n') + '\nassistant:';
        const response = await fetch('https://api-inference.huggingface.co/models/gpt2', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${o.huggingfaceApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ inputs: prompt, parameters: { max_new_tokens: 200, return_full_text: false } }),
        });
        const data = await response.json();
        if (data.error) return res.status(500).send(data.error);
        const text = Array.isArray(data) ? data[0]?.generated_text || '' : data.generated_text || '';
        res.setHeader('Content-Type', 'text/plain;charset=UTF-8');
        res.write(text);
        res.end();
        return;
      }

      if (!o.openrouterApiKey) {
        return res.status(500).send('OpenRouter API key is missing');
      }

      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${o.openrouterApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: o.openrouterModel,
          messages,
          stream: true,
          max_tokens: 1250,
          temperature: 0.7,
        }),
      });

      if (!response.ok) {
        return res.status(response.status).send(await response.text());
      }

      res.setHeader('Content-Type', 'text/plain;charset=UTF-8');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(decoder.decode(value, { stream: true }));
      }
      res.end();
    } catch (err) {
      console.error(err);
      res.status(500).send(err.message || 'Unexpected proxy error');
    }
  });

  router.post('/tts', async (req, res) => {
    const { text, voice, model, speed } = req.body;
    if (!text) return res.status(400).send('text is required');

    try {
      if (o.ttsProvider === 'server-kokoro') {
        const wavBuf = await generateWav(text, voice || o.kokoroVoice, Number(speed) > 0 ? Number(speed) : 1);
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Content-Length', String(wavBuf.length));
        return res.end(wavBuf);
      }

      if (o.ttsProvider === 'openai') {
        if (!o.openaiApiKey) return res.status(500).send('OPENAI_API_KEY is not configured');
        const response = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${o.openaiApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: model || o.openaiTtsModel,
            voice: voice || o.openaiTtsVoice,
            input: text,
          }),
        });
        if (!response.ok) {
          return res.status(response.status).send(await response.text());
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

      // 'kokoro' (browser) / 'webspeech' — the client synthesises audio itself.
      return res.status(400).send(`TTS_PROVIDER "${o.ttsProvider}" does not use a server-side audio endpoint`);
    } catch (err) {
      console.error('[/tts]', err);
      res.status(500).send(err.message || 'TTS error');
    }
  });

  // HuggingFace model proxy. Keeps all model traffic on our own origin: the browser
  // (transformers.js with env.remoteHost = '<mount>/models/') requests
  //   GET /models/org/repo/resolve/revision/path/to/file
  // which we proxy to https://huggingface.co/org/repo/resolve/revision/path/to/file.
  // LFS redirects are followed server-side and the body is streamed, never buffered.
  router.get('/models/*', async (req, res) => {
    const hfPath = req.params[0];

    // Allow only safe path characters — prevent open-redirect / SSRF abuse.
    if (!/^[\w][\w.\-/]*$/.test(hfPath)) {
      return res.status(400).json({ error: 'Invalid model path' });
    }

    try {
      const upstream = await fetch(`https://huggingface.co/${hfPath}`, {
        headers: {
          'User-Agent': 'tz-voice-chat/1.0',
          ...(req.headers.range ? { Range: req.headers.range } : {}),
        },
        redirect: 'follow',
      });

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'etag']) {
        const v = upstream.headers.get(h);
        if (v) res.setHeader(h, v);
      }
      Readable.fromWeb(upstream.body).pipe(res);
    } catch (err) {
      console.error('[/models proxy]', err.message);
      if (!res.headersSent) res.status(502).json({ error: 'Model proxy failed' });
    }
  });

  // Load server-side Kokoro eagerly so the first TTS request has no cold start.
  async function ready() {
    if (o.ttsProvider === 'server-kokoro') await loadKokoro();
  }

  return { router, ready };
}

export { loadKokoro, generateWav };
