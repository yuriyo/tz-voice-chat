/**
 * Turns transformers.js `progress_callback` events (reported PER FILE: config.json, tokenizer,
 * then each large weight file, each going 0 → 100 %) into ONE overall fraction for a progress bar.
 *
 *  - Bytes are summed across files, so the bar reflects real download size.
 *  - Only model WEIGHT files count (.onnx / .onnx_data / .bin / .safetensors of at least `minBytes`,
 *    or any file of 5 MB+). Config and tokenizer files finish instantly and would otherwise make
 *    the bar look nearly done before the weights even start.
 *  - The value never goes backwards: when a further large file is discovered the total grows, and the
 *    bar simply holds until the download catches up.
 *  - It stays below 1 — the caller reports 1 when the model is really ready.
 *
 * @param {(fraction: number) => void} report
 * @param {{ minBytes?: number, cap?: number }} [options]
 * @returns {(event: object) => void} pass this as `progress_callback`
 */
const WEIGHTS = /\.(onnx|onnx_data|safetensors|bin|ort)$/i;

export function createProgressAggregator(report, { minBytes = 1e6, cap = 0.99 } = {}) {
  const files = new Map();
  const counts = (key, total) => total >= minBytes && (WEIGHTS.test(key) || total >= 5e6);
  let best = 0;
  return (event = {}) => {
    const key = event.file || event.name;
    if (key && counts(key, event.total)) {
      const loaded = event.status === 'done'
        ? event.total
        : (event.loaded ?? (typeof event.progress === 'number' ? (event.total * event.progress) / 100 : 0));
      const prev = files.get(key);
      files.set(key, { loaded: Math.max(prev?.loaded ?? 0, loaded), total: event.total });
    } else if (key && event.status === 'done' && files.has(key)) {
      const f = files.get(key);
      f.loaded = f.total;
    }
    let loaded = 0;
    let total = 0;
    for (const f of files.values()) { loaded += f.loaded; total += f.total; }
    if (total <= 0) return;
    const fraction = Math.min(cap, loaded / total);
    if (fraction > best) { best = fraction; report(best); }
  };
}
