/**
 * Settings store: defaults < environment variables < constructor options < saved settings file.
 * The saved file (JSON, mode 0600) holds only the keys the user set through the Settings page.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALL_FIELDS, FIELD_BY_KEY, SECRET_KEYS, coerce, computeMissing } from '../shared/settingsSchema.js';

export function defaultSettingsFile(env = process.env) {
  return env.TZ_VOICE_CHAT_SETTINGS || path.join(os.homedir(), '.tz-voice-chat', 'settings.json');
}

function fromEnv(env) {
  const out = {};
  for (const f of ALL_FIELDS) {
    if (f.env && env[f.env] !== undefined && env[f.env] !== '') {
      const v = coerce(f, env[f.env]);
      if (v !== undefined) out[f.key] = v;
    }
  }
  // Back-compat: infer the chat provider from whichever key is present.
  if (out.chatProvider === undefined) {
    if (env.OPENROUTER_API_KEY) out.chatProvider = 'openrouter';
    else if (env.HUGGINGFACE_API_KEY) out.chatProvider = 'huggingface';
  }
  return out;
}

/** Keep only known keys with valid values. `null` means "remove the saved value". */
function sanitize(input) {
  const clean = {};
  const ignored = [];
  for (const [k, raw] of Object.entries(input || {})) {
    const f = FIELD_BY_KEY[k];
    if (!f) { ignored.push(k); continue; }
    if (raw === null) { clean[k] = null; continue; }
    const v = coerce(f, raw);
    if (v === undefined) { ignored.push(k); continue; }
    clean[k] = v;
  }
  return { clean, ignored };
}

export function createSettingsStore({ file = defaultSettingsFile(), options = {}, env = process.env } = {}) {
  const defaults = Object.fromEntries(ALL_FIELDS.map(f => [f.key, f.default ?? '']));
  const envValues = fromEnv(env);
  const optionValues = sanitize(options).clean;
  let saved = {};
  let current = null;
  const listeners = [];

  function load() {
    try {
      saved = sanitize(JSON.parse(fs.readFileSync(file, 'utf8'))).clean;
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn(`[tz-voice-chat] could not read settings file ${file}: ${err.message}`);
      saved = {};
    }
    for (const k of Object.keys(saved)) if (saved[k] === null) delete saved[k];
    recompute();
  }

  function recompute() {
    current = { ...defaults, ...envValues, ...optionValues, ...saved };
  }

  function persist() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(saved, null, 2), { mode: 0o600 });
  }

  load();

  return {
    file,
    /** Effective settings, including secrets. Server-side use only. */
    get: () => current,
    /** Effective settings with secrets removed, plus which secrets are set. */
    getPublic() {
      const values = { ...current };
      const secretsSet = {};
      for (const k of SECRET_KEYS) { secretsSet[k] = Boolean(current[k]); delete values[k]; }
      return { values, secretsSet, missing: computeMissing(current, secretsSet) };
    },
    /** Effective values including secrets (for export). */
    exportAll: () => ({ ...current }),
    /** Merge a partial update, persist it, and notify listeners. Returns the keys that were ignored. */
    update(patch) {
      const before = current;
      const { clean, ignored } = sanitize(patch);
      for (const [k, v] of Object.entries(clean)) {
        if (v === null) delete saved[k]; else saved[k] = v;
      }
      persist();
      recompute();
      listeners.forEach(fn => fn(current, before));
      return { ignored };
    },
    onChange(fn) { listeners.push(fn); },
  };
}
