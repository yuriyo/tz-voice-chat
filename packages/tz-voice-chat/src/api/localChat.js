/**
 * createLocalChatStream — returns the same { stream } shape as sendChatRequest()
 * so either backend can be plugged into `processInput`.
 *
 * The LLM worker is expected to send:
 *   { type: 'token', text: string }  — one or more tokens
 *   { type: 'done' }                 — stream finished
 */
export function createLocalChatStream(llmWorker, messages, signal) {
  return {
    stream: async function* () {
      const queue = [];
      let notify = null;
      let finished = false;
      let prevLastChar = '';

      const handler = ({ data }) => {
        if (data.type === 'token') {
          queue.push(data.text);
          notify?.();
          notify = null;
        } else if (data.type === 'done') {
          finished = true;
          notify?.();
          notify = null;
        }
      };

      const onAbort = () => {
        finished = true;
        notify?.();
        notify = null;
      };

      llmWorker.addEventListener('message', handler);
      signal?.addEventListener('abort', onAbort);
      llmWorker.postMessage({ type: 'generate', messages });

      try {
        while (!finished || queue.length > 0) {
          if (queue.length > 0) {
            const text = queue.shift();
            if (prevLastChar && /\w/.test(prevLastChar) && /\w/.test(text[0])) {
              yield ' ';
            }
            prevLastChar = text[text.length - 1];
            yield text;
          } else {
            await new Promise((r) => { notify = r; });
          }
        }
      } finally {
        llmWorker.removeEventListener('message', handler);
        signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}
