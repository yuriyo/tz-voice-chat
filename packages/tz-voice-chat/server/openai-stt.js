/** OpenAI speech-to-text: POST /v1/audio/transcriptions (multipart: file, model). */

const BASE = () => (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');

/** @returns {Promise<{ok: true, text: string} | {ok: false, status: number, body: string}>} */
export async function transcribeOpenAI({ apiKey, model, language, audio, contentType = 'audio/wav' }) {
  const form = new FormData();
  form.append('model', model);
  form.append('response_format', 'json');
  if (language) form.append('language', language);
  form.append('file', new Blob([audio], { type: contentType }), 'speech.wav');

  const res = await fetch(`${BASE()}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) return { ok: false, status: res.status, body: await res.text() };
  const json = await res.json();
  return { ok: true, text: String(json.text ?? '').trim() };
}
