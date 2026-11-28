/** ElevenLabs adapters (speech-to-text and text-to-speech). The browser never sees the API key. */

const BASE = () => (process.env.ELEVENLABS_BASE_URL || 'https://api.elevenlabs.io').replace(/\/$/, '');

/**
 * Scribe speech-to-text: POST /v1/speech-to-text (multipart: model_id, file).
 * @returns {Promise<{ok: true, text: string} | {ok: false, status: number, body: string}>}
 */
export async function transcribeElevenLabs({ apiKey, model, language, audio, contentType = 'audio/wav' }) {
  const form = new FormData();
  form.append('model_id', model);
  if (language) form.append('language_code', language);
  form.append('tag_audio_events', 'false'); // no "(laughter)" style tags in a voice chat
  form.append('file', new Blob([audio], { type: contentType }), 'speech.wav');

  const res = await fetch(`${BASE()}/v1/speech-to-text`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey },
    body: form,
  });
  if (!res.ok) return { ok: false, status: res.status, body: await res.text() };
  const json = await res.json();
  const text = json.text ?? (json.transcripts || []).map(t => t.text).join(' ') ?? '';
  return { ok: true, text: String(text).trim() };
}

/**
 * Text-to-speech: POST /v1/text-to-speech/{voice_id} -> MP3 bytes.
 * @returns {Promise<{ok: true, audio: Buffer, contentType: string} | {ok: false, status: number, body: string}>}
 */
export async function synthesizeElevenLabs({ apiKey, voiceId, model, text }) {
  if (!/^[\w-]+$/.test(voiceId || '')) return { ok: false, status: 400, body: 'Invalid ElevenLabs voice id' };
  const res = await fetch(`${BASE()}/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: model }),
  });
  if (!res.ok) return { ok: false, status: res.status, body: await res.text() };
  return { ok: true, audio: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') || 'audio/mpeg' };
}
