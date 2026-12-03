/**
 * OpenAI-compatible text-to-speech: POST <baseUrl>/audio/speech with { model, input, voice, response_format }.
 * Works with OpenAI itself and with any server that speaks the same protocol (LocalAI, openedai-speech,
 * Kokoro-FastAPI, Speaches, an on-premise gateway…), e.g. to run Piper voices behind it.
 */

const MIME = { mp3: 'audio/mpeg', wav: 'audio/wav', opus: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac' };

/** @returns {URL | null} the parsed http(s) base URL, or null when it is not usable */
export function parseBaseUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch (_) {
    return null;
  }
}

/**
 * @returns {Promise<{ok: true, audio: Buffer, contentType: string} | {ok: false, status: number, body: string}>}
 */
export async function synthesizeOpenAICompatible({ baseUrl, apiKey, model, voice, format, text }) {
  const body = { model, input: text, voice };
  if (format) body.response_format = format;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/audio/speech`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) return { ok: false, status: res.status, body: await res.text() };
  const audio = Buffer.from(await res.arrayBuffer());
  // Trust the server's Content-Type unless it is generic; otherwise derive it from the requested format.
  const upstream = res.headers.get('content-type') || '';
  const contentType = /^audio\//.test(upstream) ? upstream : MIME[format] || 'audio/mpeg';
  return { ok: true, audio, contentType };
}
