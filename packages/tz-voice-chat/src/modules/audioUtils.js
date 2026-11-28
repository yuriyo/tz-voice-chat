/**
 * Trim leading/trailing near-silence from an AudioBuffer so consecutive TTS clips
 * join without audible gaps. Keeps a short pad so words aren't clipped.
 */
export function trimSilence(ctx, buffer, { threshold = 0.01, padMs = 25 } = {}) {
  const { numberOfChannels, length, sampleRate } = buffer;
  let first = length;
  let last = -1;
  for (let c = 0; c < numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      if (Math.abs(data[i]) > threshold) { if (i < first) first = i; break; }
    }
    for (let i = length - 1; i >= 0; i--) {
      if (Math.abs(data[i]) > threshold) { if (i > last) last = i; break; }
    }
  }
  if (last < first) return buffer; // all silence — leave untouched
  const pad = Math.round((padMs / 1000) * sampleRate);
  const start = Math.max(0, first - pad);
  const end = Math.min(length, last + 1 + pad);
  if (start === 0 && end === length) return buffer;
  const out = ctx.createBuffer(numberOfChannels, end - start, sampleRate);
  for (let c = 0; c < numberOfChannels; c++) {
    out.copyToChannel(buffer.getChannelData(c).subarray(start, end), c);
  }
  return out;
}
