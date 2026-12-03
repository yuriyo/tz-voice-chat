import { getVendorBase } from './assets.js';
export async function createMicVAD({ onSpeechStart, onSpeechEnd, onError, deviceId }) {
  try {
    const { MicVAD } = window.vad;
    const vad = await MicVAD.new({
      model: 'legacy',
      baseAssetPath: `${getVendorBase()}vad/`,
      onnxWASMBasePath: `${getVendorBase()}ort/`,
      additionalAudioConstraints: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
      onSpeechStart: () => onSpeechStart?.(),
      onSpeechEnd: (audio) => { console.log('[VAD] onSpeechEnd — samples:', audio?.length); onSpeechEnd?.(audio); },
      onVADMisfire: () => {},
      negativeSpeechThreshold: 0.25,
      positiveSpeechThreshold: 0.5,
      redemptionFrames: 4,
      minSpeechFrames: 3,
      preSpeechPadFrames: 1,
    });
    return vad;
  } catch (err) {
    onError?.('VAD initialization failed. Falling back to manual microphone capture.');
    throw err;
  }
}
