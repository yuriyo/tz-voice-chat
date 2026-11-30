#!/usr/bin/env node
import { startServer } from '../server/run.js';

const HELP = `tz-voice-chat — voice assistant server + web app

Usage: tz-voice-chat [options]

  -p, --port <n>        Port to listen on            (default: $PORT or 3000)
      --host <addr>     Address to bind to           (default: 127.0.0.1)
      --settings <file> Settings file to read/write  (default: ~/.tz-voice-chat/settings.json,
                                                      or $TZ_VOICE_CHAT_SETTINGS)
      --cert <file>     PEM certificate  } serve HTTPS — browsers only allow the microphone
      --key <file>      PEM private key  } on https:// pages and localhost (phones need this)
  -h, --help            Show this help

Open the printed URL and finish setup on the Settings page (chat provider and key).
Speech-to-text and text-to-speech work out of the box. Settings can also be
pre-seeded with environment variables (OPENAI_PROVIDER, OPENROUTER_API_KEY, ...).
`;

const args = process.argv.slice(2);
const opts = { port: Number(process.env.PORT) || 3000, host: '127.0.0.1' };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const next = () => args[++i];
  if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0); }
  else if (a === '-p' || a === '--port') opts.port = Number(next());
  else if (a === '--host') opts.host = next();
  else if (a === '--settings') opts.settingsFile = next();
  else if (a === '--cert') opts.cert = next();
  else if (a === '--key') opts.key = next();
  else { console.error(`Unknown option: ${a}\n\n${HELP}`); process.exit(1); }
}
if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) {
  console.error('Invalid --port'); process.exit(1);
}

if (Boolean(opts.cert) !== Boolean(opts.key)) { console.error('--cert and --key must be used together'); process.exit(1); }

try {
  const { url, network, secure, settings, host } = await startServer(opts);
  console.log(`tz-voice-chat running at ${url}`);
  console.log(`Settings file: ${settings.file}`);
  if (network.length) console.log(`On your network:   ${network.join('   ')}`);
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    console.warn('Warning: listening on a non-loopback address — anyone who can reach this port can read/change the saved API keys.');
    if (!secure) {
      console.warn('Note: other devices (phones!) load this page over plain http, and browsers then block the microphone and WebGPU.\n' +
        '      The page will load and typed chat works. For voice use HTTPS: --cert/--key (e.g. made with mkcert) or a private tunnel.');
    }
  }
  const { missing } = settings.getPublic();
  if (missing.length) console.log(`Needs setup: ${missing.map(m => m.message).join(' ')} Open ${url} and use Settings.`);
} catch (err) {
  console.error(err.code === 'EADDRINUSE' ? `Port ${opts.port} is already in use (try --port).` : err.message);
  process.exit(1);
}
