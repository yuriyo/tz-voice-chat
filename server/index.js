import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createVoiceAssistantRouter } from 'tz-voice-chat/server';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// All /api routes (config, stats, chat, tts, model proxy) come from the package,
// configured from environment variables (see .env.example).
const { router, ready } = createVoiceAssistantRouter();
app.use('/api', router);

app.use(express.static(path.resolve(__dirname, '../dist')));
app.get('*', (req, res) => {
  res.sendFile(path.resolve(__dirname, '../dist/index.html'));
});

const port = process.env.PORT || 3000;

ready()
  .then(() => app.listen(port, () => console.log(`Voice assistant server listening on http://0.0.0.0:${port}`)))
  .catch((err) => {
    console.error('[startup]', err.message);
    process.exit(1);
  });
