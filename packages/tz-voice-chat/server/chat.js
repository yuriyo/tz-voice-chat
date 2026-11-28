/**
 * Chat provider adapters. Every provider is exposed to the browser as the same
 * OpenAI-style SSE stream ("data: {choices:[{delta:{content}}]}" … "data: [DONE]"),
 * so the client has a single parser.
 */

const OPENAI_BASE = () => (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const ANTHROPIC_BASE = () => (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');

/** Forward an upstream error response to the client unchanged. Returns true if it was an error. */
async function forwardError(upstream, res) {
  if (upstream.ok) return false;
  res.status(upstream.status).send(await upstream.text());
  return true;
}

/** Providers that already speak OpenAI-style streaming: pass the bytes straight through. */
export async function streamOpenAICompatible(res, { url, apiKey, body }) {
  const upstream = await fetch(url, {
    method: 'POST',
    // The key is optional: most local / on-premise servers need none.
    headers: { ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, stream: true }),
  });
  if (await forwardError(upstream, res)) return;
  res.setHeader('Content-Type', 'text/plain;charset=UTF-8');
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(decoder.decode(value, { stream: true }));
  }
  res.end();
}

export const streamOpenAI = (res, { apiKey, model, messages }) =>
  streamOpenAICompatible(res, {
    url: `${OPENAI_BASE()}/chat/completions`,
    apiKey,
    body: { model, messages, max_tokens: 1250, temperature: 0.7 },
  });

/**
 * Anthropic Messages API → OpenAI-style SSE. System messages go in the top-level
 * `system` field; text deltas are re-emitted as OpenAI chunks.
 */
export async function streamAnthropic(res, { apiKey, model, messages }) {
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const chat = messages.filter(m => m.role !== 'system');
  const upstream = await fetch(`${ANTHROPIC_BASE()}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1250,
      ...(system ? { system } : {}),
      messages: chat,
      stream: true,
    }),
  });
  if (await forwardError(upstream, res)) return;

  res.setHeader('Content-Type', 'text/plain;charset=UTF-8');
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const emit = (text) => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      try {
        const evt = JSON.parse(t.slice(5).trim());
        if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta' && evt.delta.text) emit(evt.delta.text);
        else if (evt.type === 'error') console.error('[anthropic]', evt.error?.message ?? evt);
      } catch (_) {}
    }
  }
  res.write('data: [DONE]\n\n');
  res.end();
}
