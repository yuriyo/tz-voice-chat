/**
 * Single source of truth for every configurable parameter. Used by the server
 * (defaults, env mapping, validation, "missing" detection) and by the client
 * Settings page (form generation). Plain ESM with no dependencies.
 *
 * Field: { key, label, type, env?, default?, secret?, options?, hint?, showWhen? }
 *   type: 'select' | 'text' | 'password' | 'number' | 'textarea'
 *   options (select): [value, label, group?] — items sharing a group are shown under one heading
 *                     (the Settings page uses "Local · free" and "Cloud").
 *   showWhen: { otherKey: value | [values] } — field is relevant only then (all keys must match).
 *   showWhenAny: [showWhen, …] — relevant when any of the conditions matches.
 */

const kokoroDtypes = ['q8', 'q4', 'q4f16', 'fp16', 'fp32'];

// Option groups used by the provider dropdowns.
const LOCAL = 'Local · free';
const CLOUD = 'Cloud';

export const SETTINGS_SCHEMA = [
  {
    group: 'Chat model',
    fields: [
      {
        key: 'chatProvider', label: 'Provider', type: 'select', env: 'OPENAI_PROVIDER', default: 'local',
        options: [
          ['', 'Not configured'],
          ['local', 'In-browser model (SmolLM2, no key, ~200 MB) — slow and simple', LOCAL],
          ['openai-compatible', 'OpenAI-compatible server (Ollama, LM Studio, vLLM, on-premise…)', LOCAL],
          ['openrouter', 'OpenRouter', CLOUD],
          ['openai', 'OpenAI', CLOUD],
          ['anthropic', 'Anthropic (Claude)', CLOUD],
          ['huggingface', 'Hugging Face', CLOUD],
        ],
      },
      { key: 'openrouterApiKey', label: 'OpenRouter API key', type: 'password', secret: true, env: 'OPENROUTER_API_KEY',
        showWhen: { chatProvider: 'openrouter' }, hint: 'Get one at https://openrouter.ai/keys' },
      { key: 'openrouterModel', label: 'OpenRouter model', type: 'text', env: 'OPENROUTER_MODEL', default: 'gpt-4o-mini',
        showWhen: { chatProvider: 'openrouter' }, hint: 'e.g. openai/gpt-4o-mini, or a ":free" model' },
      { key: 'openaiApiKey', label: 'OpenAI API key', type: 'password', secret: true, env: 'OPENAI_API_KEY',
        showWhenAny: [{ chatProvider: 'openai' }, { sttProvider: 'openai' }, { ttsProvider: 'openai' }],
        hint: 'Used for OpenAI chat, transcription and/or TTS. Get one at https://platform.openai.com/api-keys' },
      { key: 'openaiChatModel', label: 'OpenAI model', type: 'text', env: 'OPENAI_CHAT_MODEL', default: 'gpt-4o-mini',
        showWhen: { chatProvider: 'openai' }, suggestions: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'] },
      { key: 'anthropicApiKey', label: 'Anthropic API key', type: 'password', secret: true, env: 'ANTHROPIC_API_KEY',
        showWhen: { chatProvider: 'anthropic' }, hint: 'Get one at https://console.anthropic.com/settings/keys' },
      { key: 'anthropicModel', label: 'Anthropic model', type: 'text', env: 'ANTHROPIC_MODEL', default: 'claude-haiku-5-5',
        showWhen: { chatProvider: 'anthropic' }, suggestions: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2'],
        hint: 'Haiku is the fastest — best for voice' },
      { key: 'huggingfaceApiKey', label: 'Hugging Face token', type: 'password', secret: true, env: 'HUGGINGFACE_API_KEY',
        showWhen: { chatProvider: 'huggingface' }, hint: 'A token with read scope' },
      { key: 'compatBaseUrl', label: 'Server base URL', type: 'text', env: 'OPENAI_COMPAT_BASE_URL', default: 'http://localhost:11434/v1',
        showWhen: { chatProvider: 'openai-compatible' }, suggestions: ['http://localhost:11434/v1', 'http://localhost:1234/v1', 'http://localhost:8000/v1'],
        hint: 'Must serve /chat/completions. Ollama :11434, LM Studio :1234, vLLM :8000. From inside Docker use host.docker.internal instead of localhost.' },
      { key: 'compatModel', label: 'Model name', type: 'text', env: 'OPENAI_COMPAT_MODEL', default: '',
        showWhen: { chatProvider: 'openai-compatible' }, hint: 'Exactly as the server names it, e.g. llama3.2 or qwen2.5:7b-instruct' },
      { key: 'compatApiKey', label: 'API key (optional)', type: 'password', secret: true, env: 'OPENAI_COMPAT_API_KEY',
        showWhen: { chatProvider: 'openai-compatible' }, hint: 'Leave empty if the server needs no key (most local servers).' },
      { key: 'systemPrompt', label: 'System prompt', type: 'textarea', default: '',
        hint: 'Leave blank for the built-in short, spoken-style prompt.' },
    ],
  },
  {
    group: 'Speech-to-text',
    fields: [
      {
        key: 'sttProvider', label: 'Provider', type: 'select', env: 'STT_PROVIDER', default: 'whisper',
        options: [
          ['whisper', 'Whisper in the browser', LOCAL],
          ['openai', 'OpenAI transcription', CLOUD],
          ['elevenlabs', 'ElevenLabs Scribe', CLOUD],
        ],
      },
      { key: 'openaiSttModel', label: 'OpenAI model', type: 'text', env: 'OPENAI_STT_MODEL', default: 'whisper-1',
        showWhen: { sttProvider: 'openai' }, suggestions: ['whisper-1', 'gpt-4o-mini-transcribe', 'gpt-4o-transcribe'],
        hint: 'Uses the OpenAI API key below' },
      { key: 'openaiSttLanguage', label: 'OpenAI language', type: 'text', env: 'OPENAI_STT_LANGUAGE', default: '',
        showWhen: { sttProvider: 'openai' }, hint: 'ISO-639-1 code such as en; blank = detect automatically' },
      { key: 'elevenlabsApiKey', label: 'ElevenLabs API key', type: 'password', secret: true, env: 'ELEVENLABS_API_KEY',
        showWhenAny: [{ sttProvider: 'elevenlabs' }, { ttsProvider: 'elevenlabs' }],
        hint: 'Used for ElevenLabs speech-to-text and/or text-to-speech. Get one at https://elevenlabs.io/app/settings/api-keys' },
      { key: 'elevenlabsSttModel', label: 'ElevenLabs model', type: 'text', env: 'ELEVENLABS_STT_MODEL', default: 'scribe_v2',
        showWhen: { sttProvider: 'elevenlabs' }, suggestions: ['scribe_v2', 'scribe_v3', 'scribe_v2_medical'] },
      { key: 'elevenlabsLanguage', label: 'ElevenLabs language', type: 'text', env: 'ELEVENLABS_STT_LANGUAGE', default: '',
        showWhen: { sttProvider: 'elevenlabs' }, hint: 'ISO code such as en or de; blank = detect automatically' },
      { key: 'whisperModel', label: 'Model', type: 'select', env: 'WHISPER_MODEL', default: 'onnx-community/whisper-small.en',
        showWhen: { sttProvider: 'whisper' }, allowCustom: true, // any other Hugging Face model id from an env var / imported file is kept
        options: [
          ['onnx-community/whisper-tiny.en', 'whisper-tiny.en — fastest, ~40 MB, more errors'],
          ['onnx-community/whisper-base.en', 'whisper-base.en — better, ~74 MB, recommended'],
          ['onnx-community/whisper-small.en', 'whisper-small.en — good, ~244 MB, significantly more accurate'],
        ] },
      { key: 'whisperDtype', label: 'Precision', type: 'select', env: 'WHISPER_DTYPE', default: 'fp32', showWhen: { sttProvider: 'whisper' },
        options: [['q8', 'q8'], ['q4', 'q4'], ['fp16', 'fp16 (WebGPU)'], ['fp32', 'fp32']] },
      { key: 'whisperDevice', label: 'Device', type: 'select', env: 'WHISPER_DEVICE', default: 'webgpu',
        showWhen: { sttProvider: 'whisper' }, aliases: { cpu: 'wasm' }, options: [['wasm', 'wasm (CPU)'], ['webgpu', 'webgpu']] },
    ],
  },
  {
    group: 'Text-to-speech',
    fields: [
      {
        key: 'ttsProvider', label: 'Provider', type: 'select', env: 'TTS_PROVIDER', default: 'kokoro',
        options: [
          ['kokoro', 'Kokoro in the browser', LOCAL],
          ['server-kokoro', 'Kokoro on the server (needs: npm install kokoro-js)', LOCAL],
          ['webspeech', 'Browser Web Speech API (built-in voices)', LOCAL],
          ['openai-compatible', 'OpenAI-compatible server (Piper, LocalAI, Kokoro-FastAPI… any /audio/speech)', LOCAL],
          ['openai', 'OpenAI TTS', CLOUD],
          ['elevenlabs', 'ElevenLabs', CLOUD],
        ],
      },
      { key: 'kokoroVoice', label: 'Kokoro voice', type: 'text', env: 'KOKORO_VOICE', default: 'af_bella',
        showWhen: { ttsProvider: ['kokoro', 'server-kokoro'] }, hint: 'e.g. af_bella, af_sarah, am_adam' },
      { key: 'kokoroSpeed', label: 'Kokoro speed', type: 'number', env: 'KOKORO_SPEED', default: 1,
        showWhen: { ttsProvider: ['kokoro', 'server-kokoro'] }, hint: '1 = normal; 1.1–1.2 often sounds more natural' },
      { key: 'kokoroDtype', label: 'Kokoro precision', type: 'select', env: 'KOKORO_DTYPE', default: 'fp32',
        showWhen: { ttsProvider: ['kokoro', 'server-kokoro'] }, options: kokoroDtypes.map(v => [v, v]),
        hint: 'q4/q8 are promoted to fp32 on WebGPU' },
      { key: 'kokoroBrowserDevice', label: 'Kokoro device (browser)', type: 'select', env: 'KOKORO_BROWSER_DEVICE', default: 'webgpu',
        showWhen: { ttsProvider: 'kokoro' }, options: [['wasm', 'wasm'], ['webgpu', 'webgpu']] },
      { key: 'kokoroDevice', label: 'Kokoro device (server)', type: 'select', env: 'KOKORO_DEVICE', default: 'cpu',
        showWhen: { ttsProvider: 'server-kokoro' }, options: [['cpu', 'cpu']] },
      { key: 'openaiTtsModel', label: 'OpenAI TTS model', type: 'text', env: 'OPENAI_TTS_MODEL', default: 'tts-1',
        showWhen: { ttsProvider: 'openai' }, suggestions: ['tts-1', 'tts-1-hd', 'gpt-4o-mini-tts'] },
      { key: 'openaiTtsVoice', label: 'OpenAI voice', type: 'text', env: 'OPENAI_TTS_VOICE', default: 'alloy',
        showWhen: { ttsProvider: 'openai' }, suggestions: ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'] },
      { key: 'ttsCompatBaseUrl', label: 'TTS server base URL', type: 'text', env: 'TTS_COMPAT_BASE_URL', default: 'http://localhost:8000/v1',
        showWhen: { ttsProvider: 'openai-compatible' }, suggestions: ['http://localhost:8000/v1', 'http://localhost:8080/v1', 'http://localhost:8880/v1'],
        hint: 'Must serve POST /audio/speech (the OpenAI text-to-speech protocol). From inside Docker use host.docker.internal instead of localhost.' },
      { key: 'ttsCompatModel', label: 'TTS model name', type: 'text', env: 'TTS_COMPAT_MODEL', default: 'tts-1',
        showWhen: { ttsProvider: 'openai-compatible' }, hint: 'Exactly as the server names it — e.g. tts-1, or a Piper voice such as en_US-lessac-medium' },
      { key: 'ttsCompatVoice', label: 'TTS voice', type: 'text', env: 'TTS_COMPAT_VOICE', default: 'alloy',
        showWhen: { ttsProvider: 'openai-compatible' }, hint: 'Voice name the server understands (alloy, af_bella, a Piper voice…)' },
      { key: 'ttsCompatFormat', label: 'Audio format', type: 'select', env: 'TTS_COMPAT_FORMAT', default: '',
        showWhen: { ttsProvider: 'openai-compatible' }, options: [['', 'Server default'], ['mp3', 'mp3'], ['wav', 'wav (no encoding delay)']] },
      { key: 'ttsCompatApiKey', label: 'TTS API key (optional)', type: 'password', secret: true, env: 'TTS_COMPAT_API_KEY',
        showWhen: { ttsProvider: 'openai-compatible' }, hint: 'Leave empty if the server needs no key (most local servers).' },
      { key: 'elevenlabsVoiceId', label: 'ElevenLabs voice ID', type: 'text', env: 'ELEVENLABS_VOICE_ID', default: '21m00Tcm4TlvDq8ikWAM',
        showWhen: { ttsProvider: 'elevenlabs' }, hint: 'Default is the premade "Rachel" voice. Copy another voice\'s ID from your ElevenLabs voice library.' },
      { key: 'elevenlabsTtsModel', label: 'ElevenLabs model', type: 'text', env: 'ELEVENLABS_TTS_MODEL', default: 'eleven_flash_v2_5',
        showWhen: { ttsProvider: 'elevenlabs' }, suggestions: ['eleven_flash_v2_5', 'eleven_turbo_v2_5', 'eleven_multilingual_v2'],
        hint: 'Flash is the lowest latency — best for voice chat' },
      { key: 'webSpeechVoice', label: 'Web Speech voice', type: 'text', env: 'WEBSPEECH_VOICE', default: '',
        showWhen: { ttsProvider: 'webspeech' }, hint: 'Exact voice name; blank = browser default' },
      { key: 'webSpeechRate', label: 'Web Speech rate', type: 'number', env: 'WEBSPEECH_RATE', default: 1,
        showWhen: { ttsProvider: 'webspeech' }, hint: '0.1 – 10' },
      { key: 'webSpeechPitch', label: 'Web Speech pitch', type: 'number', env: 'WEBSPEECH_PITCH', default: 1,
        showWhen: { ttsProvider: 'webspeech' }, hint: '0 – 2' },
    ],
  },
];

export const ALL_FIELDS = SETTINGS_SCHEMA.flatMap(g => g.fields);
/** Every setting's default value — used by the static (serverless) demo, which has no server to ask. */
export function schemaDefaults() {
  const out = {};
  for (const f of SETTINGS_SCHEMA.flatMap(g => g.fields)) if (f.default !== undefined) out[f.key] = f.default;
  return out;
}

export const FIELD_BY_KEY = Object.fromEntries(ALL_FIELDS.map(f => [f.key, f]));
export const SECRET_KEYS = ALL_FIELDS.filter(f => f.secret).map(f => f.key);

/** Is the field relevant given the current values? */
export function isVisible(field, values) {
  const matches = (cond) => Object.entries(cond).every(([k, v]) =>
    (Array.isArray(v) ? v : [v]).includes(values[k]));
  if (field.showWhenAny) return field.showWhenAny.some(matches);
  if (field.showWhen) return matches(field.showWhen);
  return true;
}

/** Coerce a raw value (string from env/form/import) to the field's type. Returns undefined if invalid. */
export function coerce(field, raw) {
  if (raw === undefined || raw === null) return undefined;
  if (field.type === 'number') {
    const n = typeof raw === 'number' ? raw : parseFloat(raw);
    return Number.isFinite(n) ? n : undefined;
  }
  let s = String(raw);
  if (field.aliases && s in field.aliases) s = field.aliases[s];
  if (field.type === 'select' && !field.allowCustom && !field.options.some(([v]) => v === s)) return undefined;
  return s;
}

/**
 * Which required parameters are still missing? `secretsSet` says which secret
 * keys have a value (the server never sends the secrets themselves to the page).
 * `scope` says what is affected: 'chat' blocks the chat model, 'stt' speech input, 'tts' speech output.
 * @returns {Array<{key: string, message: string, scope: 'chat'|'stt'|'tts'}>}
 */
export function computeMissing(values, secretsSet = {}) {
  const missing = [];
  const has = (k) => Boolean(secretsSet[k]);
  const p = values.chatProvider;
  if (!p) {
    missing.push({ key: 'chatProvider', message: 'No chat model provider is configured.', scope: 'chat' });
  }

  // Keys that several features can share are reported once, listing every feature that needs them.
  if (p === 'openai-compatible') {
    if (!values.compatBaseUrl) missing.push({ key: 'compatBaseUrl', message: 'The OpenAI-compatible server URL is missing.', scope: 'chat' });
    if (!values.compatModel) missing.push({ key: 'compatModel', message: 'The model name for the OpenAI-compatible server is missing.', scope: 'chat' });
  }

  if (values.ttsProvider === 'openai-compatible' && !values.ttsCompatBaseUrl) {
    missing.push({ key: 'ttsCompatBaseUrl', message: 'The OpenAI-compatible text-to-speech server URL is missing.', scope: 'tts' });
  }

  const needs = [
    { key: 'openrouterApiKey', name: 'OpenRouter API key', uses: [p === 'openrouter' && ['chat', 'chat']] },
    { key: 'anthropicApiKey', name: 'Anthropic API key', uses: [p === 'anthropic' && ['chat', 'chat']] },
    { key: 'huggingfaceApiKey', name: 'Hugging Face token', uses: [p === 'huggingface' && ['chat', 'chat']] },
    { key: 'openaiApiKey', name: 'OpenAI API key', uses: [
      p === 'openai' && ['chat', 'chat'],
      values.sttProvider === 'openai' && ['speech-to-text', 'stt'],
      values.ttsProvider === 'openai' && ['text-to-speech', 'tts'],
    ] },
    { key: 'elevenlabsApiKey', name: 'ElevenLabs API key', uses: [
      values.sttProvider === 'elevenlabs' && ['speech-to-text', 'stt'],
      values.ttsProvider === 'elevenlabs' && ['text-to-speech', 'tts'],
    ] },
  ];
  for (const { key, name, uses } of needs) {
    const used = uses.filter(Boolean);
    if (!used.length || has(key)) continue;
    const scope = used.some(u => u[1] === 'chat') ? 'chat' : used[0][1];
    const message = used.length === 1 && used[0][0] === 'chat'
      ? `${name} is missing.`
      : `${name} (for ${used.map(u => u[0]).join(', ').replace(/, ([^,]*)$/, ' and $1')}) is missing.`;
    missing.push({ key, message, scope });
  }
  return missing;
}
