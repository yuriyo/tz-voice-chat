import { VoiceAssistant } from 'tz-voice-chat';
import 'tz-voice-chat/style.css';

// Everything (UI, STT/TTS pipeline, LLM backends) lives in the tz-voice-chat package;
// the server side is tz-voice-chat/server (see server/index.js).
export default function App() {
  return <VoiceAssistant />;
}
