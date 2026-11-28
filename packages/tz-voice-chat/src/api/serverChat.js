/**
 * POST the conversation to the server chat proxy and return { stream } — an async
 * generator factory yielding response text deltas (parses OpenAI-style SSE).
 */
export async function sendChatRequest(messages, signal, url = '/api/chat') {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    signal,
    body: JSON.stringify({ messages })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Server error: ${response.status} ${body}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const json = await response.json();
    return { stream: async function* () { yield json.text; } };
  }

  const decoder = new TextDecoder();
  let buffer = '';

  return {
    stream: async function* () {
      // Track the last character of the previous token so we can detect when a
      // word-character token arrives without its leading space (a common quirk of
      // some streaming LLMs) and insert the missing space ourselves.
      let prevLastChar = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const trimmed = line.trim();
          // Handle both "data: {json}" (standard) and "data:{json}" (no space after colon).
          if (!trimmed.startsWith('data:')) continue;
          const data = trimmed.slice(5).trimStart();
          if (data === '[DONE]') return;
          try {
            const json = JSON.parse(data);
            const content = json.choices?.[0]?.delta?.content;
            if (content) {
              // If the previous token ended with a word character and this one also
              // starts with a word character, the space between words is missing —
              // insert it before yielding so the displayed text reads correctly.
              if (prevLastChar && /\w/.test(prevLastChar) && /\w/.test(content[0])) {
                yield ' ';
              }
              prevLastChar = content[content.length - 1];
              yield content;
            }
          } catch (_) {}
        }
      }
    }
  };
}
