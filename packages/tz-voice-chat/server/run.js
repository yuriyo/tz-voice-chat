/**
 * Starts a complete, self-contained voice-assistant server: the API router, the vendored
 * browser runtime assets, and the prebuilt client page. Used by the `tz-voice-chat` CLI.
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVoiceAssistantRouter } from './index.js';
import { createVendorRouter } from './vendor.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '../dist-app');

/**
 * @param {object} [opts]
 * @param {number} [opts.port=3000]
 * @param {string} [opts.host='127.0.0.1']  Loopback by default: the Settings endpoints can read and
 *                                           write API keys, so only expose them on a network you trust.
 * @param {string} [opts.settingsFile]
 * @returns {Promise<{ url: string, server: import('node:http').Server, settings: object }>}
 */
export async function startServer({ port = 3000, host = '127.0.0.1', settingsFile } = {}) {
  if (!fs.existsSync(path.join(appDir, 'index.html'))) {
    throw new Error(`Client app not found at ${appDir}. Run "npm run build" in the tz-voice-chat package first.`);
  }

  const app = express();
  const { router, ready, settings } = createVoiceAssistantRouter({ settingsFile });
  app.use('/api', router);
  app.use('/vendor', createVendorRouter());
  app.use(express.static(appDir));
  app.get('*', (req, res) => res.sendFile(path.join(appDir, 'index.html')));

  await ready();
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(port, host, () => resolve(s));
    s.on('error', reject);
  });
  const shown = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  return { url: `http://${shown}:${server.address().port}`, server, settings, host };
}
