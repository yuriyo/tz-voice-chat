export function createSentenceChunker() {
  let buffer = '';

  // Extract as many chunks as possible from `buffer` using a priority of rules:
  //  1. Sentence ending  (.!?)        — flush when candidate >= 10 chars
  //  2. Soft break       (,;:—–)      — flush when buffer >= 25 chars and candidate >= 20 chars
  //  3. Hard cap                      — flush at nearest word boundary <= 45 chars
  // Shorter first chunks mean Kokoro starts synthesising sooner.
  function extractChunks() {
    const out = [];
    for (;;) {
      // 1. Sentence boundary
      const sm = /([.!?]{1,3})(\s|$)/.exec(buffer);
      if (sm) {
        const candidate = buffer.slice(0, sm.index + sm[0].length).trim();
        if (candidate.length >= 10) {
          out.push(candidate);
          buffer = buffer.slice(sm.index + sm[0].length);
          continue;
        }
      }

      // 2. Soft break (comma, semicolon, colon, em-dash)
      if (buffer.length >= 25) {
        const cm = /[,;:—–](\s|$)/.exec(buffer);
        if (cm) {
          const candidate = buffer.slice(0, cm.index + cm[0].length).trim();
          if (candidate.length >= 20) {
            out.push(candidate);
            buffer = buffer.slice(cm.index + cm[0].length);
            continue;
          }
        }
      }

      // 3. Hard cap at 45 chars — cut at nearest word boundary
      if (buffer.length >= 45) {
        const spaceIdx = buffer.lastIndexOf(' ', 44);
        const cutAt = spaceIdx > 10 ? spaceIdx : 45;
        out.push(buffer.slice(0, cutAt).trim());
        buffer = buffer.slice(cutAt).trimStart();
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
    }
  };
}
