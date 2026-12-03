/**
 * tz-voice-chat/server — Express router that backs the voice-assistant client.
 *
 *   import express from 'express';
 *   import { createVoiceAssistantRouter } from 'tz-voice-chat/server';
 *
 *   const app = express();
 *   const { router, ready } = createVoiceAssistantRouter();
 *   app.use('/api', router);
 *   await ready();                                  // pre-load server-side Kokoro, if selected
 *
 * Routes (relative to the mount point):
 *   GET  /config           public configuration + which required settings are missing
 *   GET  /settings         editable settings (secrets are never returned, only whether they are set)
 *   PUT  /settings         save a partial update (persisted to the settings file, applied immediately)
 *   GET  /settings/export  full settings INCLUDING secrets, as a downloadable JSON file
 *   GET  /stats            server process memory
 *   POST /chat   POST /stt   POST /tts   GET /models/*  (Hugging Face model proxy)
 *
 * Configuration precedence: defaults < environment variables (see shared/settingsSchema.js)
 * < `options` < the saved settings file (written by the Settings page).
 * Nothing is required up front: with no chat provider configured the app starts, uses the
 * pre-configured speech models, and asks the user to finish setup in Settings.
 */

import express from 'express';
import { Readable } from 'node:stream';
import { configureKokoro, loadKokoro, generateWav, resetKokoro } from './tts.js';
import { createSettingsStore } from './settings.js';
import { streamOpenAI, streamAnthropic, streamOpenAICompatible } from './chat.js';
import { transcribeElevenLabs, synthesizeElevenLabs } from './elevenlabs.js';
import { transcribeOpenAI } from './openai-stt.js';
import { synthesizeOpenAICompatible, parseBaseUrl } from './openai-tts.js';

/**
 * @param {object} [options]
 * @param {string} [options.settingsFile]  Where saved settings live. Default: $TZ_VOICE_CHAT_SETTINGS or ~/.tz-voice-chat/settings.json
 * @param {object} [options.defaults]      Initial values for any setting (keys from shared/settingsSchema.js);
 *                                         the saved settings file takes precedence over these.
 * @returns {{ router: import('express').Router, ready: () => Promise<void>, settings: object }}
 */
export function createVoiceAssistantRouter({ settingsFile, defaults = {} } = {}) {
  const settings = createSettingsStore({ file: settingsFile, options: defaults });

  const applyKokoro = (o) => configureKokoro({ dtype: o.kokoroDtype, device: o.kokoroDevice, voice: o.kokoroVoice });
  applyKokoro(settings.get());

  // Server-side Kokoro must be reloaded when its parameters (or the provider) change.
  settings.onChange((now, before) => {
    const changed = ['kokoroDtype', 'kokoroDevice', 'kokoroVoice', 'ttsProvider'].some(k => now[k] !== before[k]);
    if (!changed) return;
    applyKokoro(now);
    resetKokoro();
    if (now.ttsProvider === 'server-kokoro') loadKokoro().catch(err => console.error('[Kokoro]', err.message));
  });

  const router = express.Router();
  router.use(express.json());

  const chatModel = (o) => ({
    huggingface: 'gpt2',
    openrouter: o.openrouterModel,
    openai: o.openaiChatModel,
    'openai-compatible': o.compatModel,
    anthropic: o.anthropicModel,
    local: 'SmolLM2-360M-Instruct',
  }[o.chatProvider] ?? '');

  // Public configuration: tells the client how to wire STT/TTS/LLM, and what is still missing.
  router.get('/config', (req, res) => {
    const o = settings.get();
    const { missing } = settings.getPublic();
    const chatReady = !missing.some(m => m.scope === 'chat');
    res.json({
      chatProvider: o.chatProvider,
      chatModel: chatModel(o),
      chatReady,
      hasApiKey: chatReady && o.chatProvider !== 'local', // true = chat goes through the server proxy
      missing,
      systemPrompt: o.systemPrompt,
      sttProvider: o.sttProvider,
      openaiSttModel: o.openaiSttModel,
      elevenlabsSttModel: o.elevenlabsSttModel,
      elevenlabsVoiceId: o.elevenlabsVoiceId,
      elevenlabsTtsModel: o.elevenlabsTtsModel,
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
      ttsCompatModel: o.ttsCompatModel,
      ttsCompatVoice: o.ttsCompatVoice,
      webSpeechVoice: o.webSpeechVoice,
      webSpeechRate: o.webSpeechRate,
      webSpeechPitch: o.webSpeechPitch,
    });
  });

  // ── Settings ────────────────────────────────────────────────────────────────
  router.get('/settings', (req, res) => {
    res.json({ ...settings.getPublic(), file: settings.file });
  });

  router.put('/settings', (req, res) => {
    // Accept either a bare object or the export format ({ settings: {...} }).
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const patch = body.settings && typeof body.settings === 'object' ? body.settings : body;
    try {
      const { ignored } = settings.update(patch);
      res.json({ ...settings.getPublic(), file: settings.file, ignored });
    } catch (err) {
      console.error('[/settings]', err);
      res.status(500).send(`Could not save settings: ${err.message}`);
    }
  });

  router.get('/settings/export', (req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="tz-voice-chat-settings.json"');
    res.json({ format: 'tz-voice-chat-settings', version: 1, settings: settings.exportAll() });
  });

  // Server process memory, shown in the client's info card.
  router.get('/stats', (req, res) => {
    const { rss, heapUsed } = process.memoryUsage();
    res.json({ rss, heapUsed });
  });

  router.post('/chat', async (req, res) => {
    const o = settings.get();
    const { messages } = req.body;
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).send('Invalid request payload');
    }

    try {
      if (o.chatProvider === 'huggingface') {
        if (!o.huggingfaceApiKey) {
          return res.status(500).send('Hugging Face token is missing — set it in Settings');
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

      if (o.chatProvider === 'openai') {
        if (!o.openaiApiKey) return res.status(500).send('OpenAI API key is missing — set it in Settings');
        return await streamOpenAI(res, { apiKey: o.openaiApiKey, model: o.openaiChatModel, messages });
      }

      if (o.chatProvider === 'openai-compatible') {
        let base;
        try {
          base = new URL(o.compatBaseUrl);
          if (!/^https?:$/.test(base.protocol)) throw new Error('not http(s)');
        } catch (_) {
          return res.status(400).send('The OpenAI-compatible server URL is invalid — fix it in Settings');
        }
        if (!o.compatModel) return res.status(400).send('The OpenAI-compatible model name is missing — set it in Settings');
        try {
          return await streamOpenAICompatible(res, {
            url: `${base.href.replace(/\/$/, '')}/chat/completions`,
            apiKey: o.compatApiKey,
            body: { model: o.compatModel, messages, max_tokens: 1250, temperature: 0.7 },
          });
        } catch (err) {
          return res.status(502).send(`Could not reach the OpenAI-compatible server at ${base.origin}: ${err.cause?.code || err.message}`);
        }
      }

      if (o.chatProvider === 'anthropic') {
        if (!o.anthropicApiKey) return res.status(500).send('Anthropic API key is missing — set it in Settings');
        return await streamAnthropic(res, { apiKey: o.anthropicApiKey, model: o.anthropicModel, messages });
      }

      if (o.chatProvider !== 'openrouter') {
        return res.status(400).send('No server-side chat provider is configured — choose one in Settings');
      }
      if (!o.openrouterApiKey) {
        return res.status(500).send('OpenRouter API key is missing — set it in Settings');
      }
      await streamOpenAICompatible(res, {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: o.openrouterApiKey,
        body: { model: o.openrouterModel, messages, max_tokens: 1250, temperature: 0.7 },
      });
    } catch (err) {
      console.error(err);
      res.status(500).send(err.message || 'Unexpected proxy error');
    }
  });

  // Speech-to-text for providers that run on the server (OpenAI, ElevenLabs). Body: a WAV file.
  router.post('/stt', express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '25mb' }), async (req, res) => {
    const o = settings.get();
    const providers = {
      elevenlabs: { name: 'ElevenLabs', key: o.elevenlabsApiKey, run: transcribeElevenLabs, model: o.elevenlabsSttModel, language: o.elevenlabsLanguage },
      openai: { name: 'OpenAI', key: o.openaiApiKey, run: transcribeOpenAI, model: o.openaiSttModel, language: o.openaiSttLanguage },
    };
    const sp = providers[o.sttProvider];
    if (!sp) {
      return res.status(400).send('Server-side speech-to-text is not enabled — choose a provider in Settings');
    }
    if (!sp.key) return res.status(500).send(`${sp.name} API key is missing — set it in Settings`);
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).send('Send the audio as the request body (audio/wav)');
    try {
      const out = await sp.run({
        apiKey: sp.key,
        model: sp.model,
        language: sp.language,
        audio: req.body,
        contentType: req.headers['content-type'] || 'audio/wav',
      });
      if (!out.ok) return res.status(out.status).send(out.body);
      res.json({ text: out.text });
    } catch (err) {
      console.error('[/stt]', err);
      res.status(500).send(err.message || 'STT error');
    }
  });

  router.post('/tts', async (req, res) => {
    const o = settings.get();
    const { text, voice, model, speed } = req.body;
    if (!text) return res.status(400).send('text is required');

    try {
      if (o.ttsProvider === 'server-kokoro') {
        const wavBuf = await generateWav(text, voice || o.kokoroVoice, Number(speed) > 0 ? Number(speed) : o.kokoroSpeed || 1);
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Content-Length', String(wavBuf.length));
        return res.end(wavBuf);
      }

      if (o.ttsProvider === 'openai') {
        if (!o.openaiApiKey) return res.status(500).send('OpenAI API key is missing — set it in Settings');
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

      if (o.ttsProvider === 'openai-compatible') {
        const base = parseBaseUrl(o.ttsCompatBaseUrl);
        if (!base) return res.status(400).send('The OpenAI-compatible TTS server URL is missing or invalid — fix it in Settings');
        let out;
        try {
          out = await synthesizeOpenAICompatible({
            baseUrl: base.href,
            apiKey: o.ttsCompatApiKey,
            model: o.ttsCompatModel || 'tts-1',
            voice: voice || o.ttsCompatVoice || 'alloy',
            format: o.ttsCompatFormat,
            text,
          });
        } catch (err) {
          return res.status(502).send(`Could not reach the OpenAI-compatible TTS server at ${base.origin}: ${err.cause?.code || err.message}`);
        }
        if (!out.ok) return res.status(out.status).send(out.body);
        res.setHeader('Content-Type', out.contentType);
        res.setHeader('Content-Length', String(out.audio.length));
        return res.end(out.audio);
      }

      if (o.ttsProvider === 'elevenlabs') {
        if (!o.elevenlabsApiKey) return res.status(500).send('ElevenLabs API key is missing — set it in Settings');
        const out = await synthesizeElevenLabs({
          apiKey: o.elevenlabsApiKey,
          voiceId: voice || o.elevenlabsVoiceId,
          model: model || o.elevenlabsTtsModel,
          text,
        });
        if (!out.ok) return res.status(out.status).send(out.body);
        res.setHeader('Content-Type', out.contentType);
        res.setHeader('Content-Length', String(out.audio.length));
        return res.end(out.audio);
      }

      // 'kokoro' (browser) / 'webspeech' — the client synthesises audio itself.
      return res.status(400).send(`TTS provider "${o.ttsProvider}" does not use a server-side audio endpoint`);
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
    if (settings.get().ttsProvider === 'server-kokoro') {
      try { await loadKokoro(); } catch (err) { console.warn('[tz-voice-chat]', err.message); }
    }
  }

  return { router, ready, settings };
}

export { createVendorRouter } from './vendor.js';
export { loadKokoro, generateWav };
