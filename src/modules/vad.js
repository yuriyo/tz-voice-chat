export async function createMicVAD({ onSpeechStart, onSpeechEnd, onError, deviceId }) {
  try {
    // bundle.min.js is a webpack IIFE loaded via <script> tag in index.html.
    // It sets window.vad — dynamic import() returns an empty module for IIFE bundles.
    const { MicVAD } = window.vad;
    const vad = await MicVAD.new({
      model: 'legacy',
      baseAssetPath: '/vendor/vad/',
      onnxWASMBasePath: '/vendor/ort/',
      additionalAudioConstraints: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
      onSpeechStart: () => {
        onSpeechStart?.();
      },
      onSpeechEnd: (audio) => {
        console.log('[VAD] onSpeechEnd — samples:', audio?.length);
        onSpeechEnd?.(audio);
      },
      onVADMisfire: () => {},
      // Lower negativeSpeechThreshold so quieter pauses register as silence.
      // Reduce redemptionFrames from the default 8 (~768 ms) to 4 (~384 ms)
      // so the pipeline triggers after a shorter pause between words.
      negativeSpeechThreshold: 0.25,
      positiveSpeechThreshold: 0.5,
      redemptionFrames: 4,
      minSpeechFrames: 3,
      preSpeechPadFrames: 1
    });

    return vad;
  } catch (err) {
    onError?.('VAD initialization failed. Falling back to manual microphone capture.');
    throw err;
  }
}
