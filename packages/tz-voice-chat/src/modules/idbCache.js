/**
 * Model-file cache for pages where the Cache API does not exist.
 *
 * Browsers only provide `caches` on secure pages (https:// or localhost). On a plain-http address —
 * e.g. a phone opening http://192.168.x.x — nothing was cached, so the models (hundreds of MB) were
 * downloaded again on every page load. IndexedDB is available there, so this implements the small
 * part of the Cache interface that transformers.js uses (`match` / `put`) on top of it.
 *
 * Files are stored in ~4 MB chunks and streamed back out, so a big model never has to be held in
 * memory twice — important on phones. Caching is best-effort: any failure just means "not cached".
 */

const DB_NAME = 'tz-voice-chat-model-cache';
const CHUNK = 4 * 1024 * 1024;

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('meta');
        req.result.createObjectStore('chunks');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

/** Run one request inside a transaction and resolve with its result. */
async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const keyOf = (request) => (typeof request === 'string' ? request : request.url);
const chunkKey = (key, i) => `${key}\u0000${i}`;

async function removeEntry(key) {
  const meta = await run('meta', 'readonly', s => s.get(key));
  if (meta) for (let i = 0; i < meta.chunks; i++) await run('chunks', 'readwrite', s => s.delete(chunkKey(key, i)));
  await run('meta', 'readwrite', s => s.delete(key));
}

function createIdbCache() {
  return {
    /** @returns {Promise<Response | undefined>} */
    async match(request) {
      try {
        const key = keyOf(request);
        const meta = await run('meta', 'readonly', s => s.get(key));
        if (!meta || !meta.complete) return undefined;
        let i = 0;
        const body = new ReadableStream({
          async pull(controller) {
            if (i >= meta.chunks) { controller.close(); return; }
            const buf = await run('chunks', 'readonly', s => s.get(chunkKey(key, i)));
            if (!buf) { controller.error(new Error('model cache entry is incomplete')); return; }
            controller.enqueue(new Uint8Array(buf));
            i++;
          },
        });
        return new Response(body, { status: 200, headers: new Headers(meta.headers) });
      } catch (err) {
        console.warn('[tz-voice-chat] model cache read failed:', err);
        return undefined;
      }
    },

    async put(request, response) {
      const key = keyOf(request);
      try {
        await removeEntry(key);
        const reader = response.body.getReader();
        let pending = [];
        let pendingBytes = 0;
        let chunks = 0;
        let size = 0;
        const flush = async (final) => {
          if (!pendingBytes) return;
          if (!final && pendingBytes < CHUNK) return;
          const out = new Uint8Array(pendingBytes);
          let o = 0;
          for (const p of pending) { out.set(p, o); o += p.length; }
          pending = []; pendingBytes = 0;
          await run('chunks', 'readwrite', s => s.put(out.buffer, chunkKey(key, chunks)));
          chunks++;
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          pending.push(value); pendingBytes += value.length; size += value.length;
          await flush(false);
        }
        await flush(true);
        const headers = [];
        response.headers.forEach((v, k) => {
          if (k !== 'content-encoding' && k !== 'content-length') headers.push([k, v]);
        });
        headers.push(['content-length', String(size)]);
        await run('meta', 'readwrite', s => s.put({ complete: true, chunks, size, headers }, key));
      } catch (err) {
        console.warn('[tz-voice-chat] could not cache a model file (continuing without):', err);
        try { await removeEntry(key); } catch (_) {}
      }
    },
  };
}

/**
 * Point transformers.js at the IndexedDB cache when the Cache API is missing.
 * @param {object} env  the transformers.js `env`
 * @returns {boolean} true if the fallback was installed
 */
export function installModelCache(env) {
  if (typeof caches !== 'undefined' || typeof indexedDB === 'undefined') return false;
  env.useBrowserCache = false;
  env.useCustomCache = true;
  env.customCache = createIdbCache();
  return true;
}
