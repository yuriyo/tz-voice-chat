/**
 * Splits streamed LLM text into TTS-sized chunks.
 *
 * - The FIRST chunk is kept small (sentence end, soft break, or ~60 chars) so audio
 *   starts quickly.
 * - Every later chunk is a whole sentence (up to MAX_CHUNK chars) so Kokoro gets enough
 *   context for natural prosody and clip-to-clip overhead/pauses stay low.
 */
const FIRST_HARD_CAP = 60;
const MAX_CHUNK = 200;

export function createSentenceChunker() {
  let buffer = '';
  let first = true;

  function emit(out, text, rest) {
    out.push(text);
    buffer = rest;
    first = false;
  }

  function extractChunks() {
    const out = [];
    for (;;) {
      // 1. Sentence boundary
      const sm = /([.!?]{1,3})(\s|$)/.exec(buffer);
      if (sm) {
        const candidate = buffer.slice(0, sm.index + sm[0].length).trim();
        if (candidate.length >= 10) {
          emit(out, candidate, buffer.slice(sm.index + sm[0].length));
          continue;
        }
      }

      if (first) {
        // 2. Soft break (comma, semicolon, colon, em-dash) — first chunk only, for latency
        if (buffer.length >= 25) {
          const cm = /[,;:—–](\s|$)/.exec(buffer);
          if (cm) {
            const candidate = buffer.slice(0, cm.index + cm[0].length).trim();
            if (candidate.length >= 20) {
              emit(out, candidate, buffer.slice(cm.index + cm[0].length));
              continue;
            }
          }
        }
        // 3. First-chunk hard cap — cut at nearest word boundary
        if (buffer.length >= FIRST_HARD_CAP) {
          const spaceIdx = buffer.lastIndexOf(' ', FIRST_HARD_CAP - 1);
          const cutAt = spaceIdx > 10 ? spaceIdx : FIRST_HARD_CAP;
          emit(out, buffer.slice(0, cutAt).trim(), buffer.slice(cutAt).trimStart());
          continue;
        }
      } else if (buffer.length >= MAX_CHUNK) {
        // Very long sentence: prefer the last comma-ish break, else the last space.
        const window = buffer.slice(0, MAX_CHUNK);
        const soft = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '));
        const cutAt = soft > MAX_CHUNK / 2 ? soft + 1 : (window.lastIndexOf(' ') > 10 ? window.lastIndexOf(' ') : MAX_CHUNK);
        emit(out, buffer.slice(0, cutAt).trim(), buffer.slice(cutAt).trimStart());
        continue;
      }

      break;
    }
    return out;
  }

  return {
    write(chunk) {
      buffer += chunk;
      return extractChunks();
    },
    flush() {
      const remainder = buffer.trim();
      buffer = '';
      return remainder;
    },
  };
}
