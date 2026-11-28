import { useCallback, useEffect, useRef, useState } from 'react';
import { SETTINGS_SCHEMA, computeMissing, isVisible } from '../shared/settingsSchema.js';

/**
 * Settings page: edits every server-side parameter, saves them to the server (which applies
 * them immediately and persists them), and imports/exports them as a JSON file.
 *
 * Secrets (API keys) are never sent to the page: a field shows "saved" and stays unchanged
 * unless you type a new value or press Clear. Export is the one exception: it downloads
 * the full settings, secrets included.
 */
export function SettingsPanel({ apiBase = '/api', onSaved, onClose }) {
  const [saved, setSaved] = useState(null);      // { values, secretsSet, file }
  const [draft, setDraft] = useState({});        // pending edits; null = clear saved value
  const [status, setStatus] = useState(null);    // { kind: 'ok'|'error', text }
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/settings`);
      if (!res.ok) throw new Error(await res.text());
      setSaved(await res.json());
    } catch (err) {
      setStatus({ kind: 'error', text: `Could not load settings: ${err.message}` });
    }
  }, [apiBase]);

  useEffect(() => { load(); }, [load]);

  if (!saved) return <section className="tz-va__card">{status ? status.text : 'Loading settings…'}</section>;

  const merged = { ...saved.values, ...Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== null)) };
  const secretsSet = { ...saved.secretsSet };
  for (const [k, v] of Object.entries(draft)) if (k in secretsSet) secretsSet[k] = v === null ? false : v ? true : secretsSet[k];
  const missing = computeMissing(merged, secretsSet);
  const missingKeys = new Set(missing.map(m => m.key));
  const dirty = Object.keys(draft).length > 0;

  const set = (key, value) => setDraft(d => ({ ...d, [key]: value }));

  async function put(body, okText) {
    setBusy(true);
    try {
      const res = await fetch(`${apiBase}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await res.text());
      const next = await res.json();
      setSaved(next);
      setDraft({});
      const ignored = next.ignored?.length ? ` Ignored unknown/invalid keys: ${next.ignored.join(', ')}.` : '';
      setStatus({ kind: 'ok', text: okText + ignored });
      onSaved?.(next);
    } catch (err) {
      setStatus({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function onExport() {
    try {
      const res = await fetch(`${apiBase}/settings/export`);
      if (!res.ok) throw new Error(await res.text());
      const blob = new Blob([JSON.stringify(await res.json(), null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'tz-voice-chat-settings.json';
      a.click();
      URL.revokeObjectURL(a.href);
      setStatus({ kind: 'ok', text: 'Exported. The file contains your API keys — keep it private.' });
    } catch (err) {
      setStatus({ kind: 'error', text: `Export failed: ${err.message}` });
    }
  }

  async function onImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      const settings = json && typeof json.settings === 'object' ? json.settings : json;
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('not a settings object');
      await put({ settings }, `Imported ${file.name} and applied it.`);
    } catch (err) {
      setStatus({ kind: 'error', text: `Import failed: ${err.message}` });
    }
  }

  function renderOptions(options) {
    // Items that share a group (3rd tuple element) are rendered under one <optgroup>.
    const out = [];
    for (const [v, l, g] of options) {
      const last = out[out.length - 1];
      const opt = <option key={v} value={v}>{l}</option>;
      if (!g) out.push(opt);
      else if (last && last.group === g) last.items.push(opt);
      else out.push({ group: g, items: [opt] });
    }
    return out.map(o => (o.group
      ? <optgroup key={o.group} label={o.group}>{o.items}</optgroup>
      : o));
  }

  function renderField(f) {
    const id = `tz-va-set-${f.key}`;
    const isMissing = missingKeys.has(f.key);
    let control;
    if (f.type === 'select') {
      control = (
        <select id={id} value={merged[f.key] ?? ''} onChange={e => set(f.key, e.target.value)}>
          {renderOptions(f.options)}
          {f.allowCustom && merged[f.key] && !f.options.some(([v]) => v === merged[f.key]) && (
            <option value={merged[f.key]}>{merged[f.key]} (custom)</option>
          )}
        </select>
      );
    } else if (f.type === 'textarea') {
      control = <textarea id={id} rows={4} value={merged[f.key] ?? ''} onChange={e => set(f.key, e.target.value)} />;
    } else if (f.type === 'password') {
      const inDraft = f.key in draft;
      const placeholder = draft[f.key] === null ? 'Will be cleared on save'
        : saved.secretsSet[f.key] ? 'Saved — type to replace' : 'Not set';
      control = (
        <span className="tz-va__secret">
          <input
            id={id}
            type="password"
            autoComplete="off"
            value={draft[f.key] ?? ''}
            placeholder={placeholder}
            onChange={e => set(f.key, e.target.value)}
          />
          {(saved.secretsSet[f.key] || inDraft) && (
            <button
              type="button"
              className="tz-va__link"
              onClick={() => (inDraft ? setDraft(d => { const n = { ...d }; delete n[f.key]; return n; }) : set(f.key, null))}
            >
              {inDraft ? 'Undo' : 'Clear'}
            </button>
          )}
        </span>
      );
    } else {
      control = (
        <>
          <input
            id={id}
            type={f.type === 'number' ? 'number' : 'text'}
            step={f.type === 'number' ? 'any' : undefined}
            list={f.suggestions ? `${id}-list` : undefined}
            value={merged[f.key] ?? ''}
            onChange={e => set(f.key, e.target.value)}
          />
          {f.suggestions && <datalist id={`${id}-list`}>{f.suggestions.map(s => <option key={s} value={s} />)}</datalist>}
        </>
      );
    }
    return (
      <div key={f.key} className={`tz-va__field${isMissing ? ' tz-va__field--missing' : ''}`}>
        <label htmlFor={id}>{f.label}{isMissing && <em> — required</em>}</label>
        {control}
        {f.hint && <small>{f.hint}</small>}
      </div>
    );
  }

  return (
    <>
      <section className="tz-va__card tz-va__settings">
        {missing.length > 0 && (
          <div className="tz-va__notice" role="alert">
            <strong>Setup incomplete:</strong> {missing.map(m => m.message).join(' ')}
          </div>
        )}
        {SETTINGS_SCHEMA.map(group => (
          <fieldset key={group.group}>
            <legend>{group.group}</legend>
            {group.fields.filter(f => isVisible(f, merged)).map(renderField)}
          </fieldset>
        ))}
        <p className="tz-va__note">
          Saved to <code>{saved.file}</code> and applied immediately. Environment variables provide the initial values.
        </p>
        <div className="tz-va__actions">
          <button type="button" disabled={busy || !dirty} onClick={() => put(draft, 'Settings saved and applied.')}>Save</button>
          <button type="button" className="tz-va__secondary" disabled={!dirty} onClick={() => setDraft({})}>Discard</button>
          <span className="tz-va__spacer" />
          <button type="button" className="tz-va__secondary" onClick={() => fileRef.current?.click()}>Import…</button>
          <button type="button" className="tz-va__secondary" onClick={onExport}>Export</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onImportFile} />
        </div>
        {status && <p className={`tz-va__status tz-va__status--${status.kind}`}>{status.text}</p>}
      </section>
      {onClose && (
        <div className="tz-va__actions">
          <button type="button" className="tz-va__secondary" onClick={onClose}>← Back to chat</button>
        </div>
      )}
    </>
  );
}
