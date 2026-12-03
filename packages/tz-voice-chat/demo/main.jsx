import { createRoot } from 'react-dom/client';
import { VoiceAssistant } from '../src/index.js';
import '../app/page.css';

// No server: the demo is static files. Runtime assets sit next to this page (./vendor/), models come from Hugging Face.
const vendorBase = new URL('vendor/', document.baseURI).href;

createRoot(document.getElementById('root')).render(
  <VoiceAssistant serverless vendorBase={vendorBase} title="tz-voice-chat demo" />,
);
