/**
 * Where the browser runtime files (onnxruntime-web, VAD, transformers.js, Kokoro) are served from.
 * '/vendor/' for the CLI and the usual host apps; a static site under a sub-path (GitHub Pages) sets its own
 * with setVendorBase() or the `vendorBase` option of <VoiceAssistant>. Workers get it in their init message.
 */
let base = '/vendor/';

export const getVendorBase = () => base;

export function setVendorBase(url) {
  if (typeof url === 'string' && url) base = url.endsWith('/') ? url : `${url}/`;
}
