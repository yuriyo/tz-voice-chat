import { useEffect, useMemo, useRef, useState } from 'react';
import './AIAssistantButton.scss';
import { adjustLightness, hexToRgba, withAlpha } from './colorUtils.js';

const BAR_COUNT = 10;

/** Live waveform bars rendered on a canvas — displayed inside the button when LISTENING. */
function WaveformCanvas({ analyser }) {
  const canvasRef = useRef(null);
  const frameRef = useRef(null);

  useEffect(() => {
    cancelAnimationFrame(frameRef.current);
    if (!analyser) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const bufLen = analyser.frequencyBinCount;
    const data = new Uint8Array(bufLen);
    const step = Math.max(1, Math.floor(bufLen / BAR_COUNT));

    const cs = getComputedStyle(canvas);
    const hue      = +cs.getPropertyValue('--bar-hue');
    const hueRange = +cs.getPropertyValue('--bar-hue-range');
    const sat      = +cs.getPropertyValue('--bar-sat');
    const lit      = +cs.getPropertyValue('--bar-lit');
    const litRange = +cs.getPropertyValue('--bar-lit-range');

    const draw = () => {
      frameRef.current = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(data);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const bw = (w - (BAR_COUNT - 1) * 2) / BAR_COUNT;
      for (let i = 0; i < BAR_COUNT; i++) {
        const v = data[i * step] / 255;
        const bh = Math.max(3, v * h * 0.88);
        ctx.fillStyle = `hsl(${hue + v * hueRange}, ${sat}%, ${lit + v * litRange}%)`;
        ctx.beginPath();
        ctx.roundRect(i * (bw + 2), (h - bh) / 2, bw, bh, [2]);
        ctx.fill();
      }
    };
    draw();
    return () => cancelAnimationFrame(frameRef.current);
  }, [analyser]);

  return <canvas ref={canvasRef} width={55} height={35} className="ai-btn__canvas" />;
}

/**
 * AIAssistantButton — circular toggle button with 5-state animations and
 * a microphone device selector. All visual properties are configurable via props.
 *
 * Props:
 *   status         — 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'
 *   active         — whether the mic is currently enabled
 *   loading        — whether models are still loading (disables button)
 *   analyser       — AnalyserNode | null — drives waveform canvas when LISTENING
 *   onToggle       — () => void
 *   devices        — MediaDeviceInfo[] — audio input devices
 *   selectedMicId  — currently selected device ID ('' = default)
 *   onDeviceChange — (deviceId: string) => void
 *
 *   accentColor    — main accent color (default: '#f97316' orange)
 *   uiColor        — inactive / UI chrome color (default: '#64748b' slate)
 *   size           — button diameter in px (default: 70)
 *   barHue         — waveform bar base hue (default: 25)
 *   barHueRange    — waveform bar hue spread (default: 20)
 *   barSat         — waveform bar saturation % (default: 88)
 *   barLit         — waveform bar lightness % (default: 65)
 *   barLitRange    — waveform bar lightness spread (default: 20)
 *
 *   inputData      — string set externally (e.g. from a text input). When
 *                    non-empty/non-whitespace the button enters 'ready' state
 *                    and shows a send icon. Clicking calls sendData(inputData).
 *   sendData       — (text: string) => void  called when button is clicked in
 *                    'ready' state. Parent is responsible for clearing inputData.
 */
export function AIAssistantButton({
  status = 'idle',
  active = false,
  loading = false,
  analyser = null,
  onToggle,
  devices = [],
  selectedMicId = '',
  onDeviceChange,
  // ── Manual input ───────────────────────────────────────────
  inputData = '',
  sendData,
  // ── Theming ────────────────────────────────────────────────
  accentColor = '#f97316',
  uiColor     = '#64748b',
  size        = 70,
  barHue      = 25,
  barHueRange = 20,
  barSat      = 88,
  barLit      = 65,
  barLitRange = 20,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onOutside(e) {
      if (!menuRef.current?.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [menuOpen]);

  function handleSelect(deviceId) {
    onDeviceChange?.(deviceId);
    setMenuOpen(false);
  }

  // Precompute all CSS custom properties from accent + UI colors.
  const cssVars = useMemo(() => {
    const ad8  = adjustLightness(accentColor, -8);
    const ad15 = adjustLightness(accentColor, -15);
    const ad22 = adjustLightness(accentColor, -22);
    const ad30 = adjustLightness(accentColor, -30);
    const ad42 = adjustLightness(accentColor, -42);
    const al8  = adjustLightness(accentColor,  8);
    const al20 = adjustLightness(accentColor, 20);
    const al30 = adjustLightness(accentColor, 30);
    const ud22 = adjustLightness(uiColor, -22);
    const ud30 = adjustLightness(uiColor, -30);
    const ul18 = adjustLightness(uiColor,  18);
    const ul37 = adjustLightness(uiColor,  37);
    return {
      '--tz-size':        `${size}px`,
      // Accent shades
      '--tz-a':           accentColor,
      '--tz-a-d8':        ad8,
      '--tz-a-d15':       ad15,
      '--tz-a-d22':       ad22,
      '--tz-a-d30':       ad30,
      '--tz-a-d42':       ad42,
      '--tz-a-l8':        al8,
      '--tz-a-l20':       al20,
      '--tz-a-l30':       al30,
      // Accent + alpha
      '--tz-a-25':        hexToRgba(accentColor, 0.25),
      '--tz-a-28':        hexToRgba(accentColor, 0.28),
      '--tz-a-30':        hexToRgba(accentColor, 0.30),
      '--tz-a-32':        hexToRgba(accentColor, 0.32),
      '--tz-a-34':        hexToRgba(accentColor, 0.34),
      '--tz-a-35':        hexToRgba(accentColor, 0.35),
      '--tz-a-38':        hexToRgba(accentColor, 0.38),
      '--tz-a-45':        hexToRgba(accentColor, 0.45),
      '--tz-a-50':        hexToRgba(accentColor, 0.50),
      '--tz-a-55':        hexToRgba(accentColor, 0.55),
      '--tz-a-60':        hexToRgba(accentColor, 0.60),
      '--tz-a-65':        hexToRgba(accentColor, 0.65),
      '--tz-a-68':        hexToRgba(accentColor, 0.68),
      // UI shades
      '--tz-u':           uiColor,
      '--tz-u-d22':       ud22,
      '--tz-u-d30':       ud30,
      '--tz-u-l18':       ul18,
      '--tz-u-l37':       ul37,
      // UI + alpha
      '--tz-u-30':        hexToRgba(uiColor, 0.30),
      '--tz-u-55':        hexToRgba(uiColor, 0.55),
      '--tz-u-d30-a85':   withAlpha(ud30, 0.85),
      '--tz-u-l18-a18':   withAlpha(ul18, 0.18),
      '--tz-u-l18-a20':   withAlpha(ul18, 0.20),
      '--tz-u-l18-a32':   withAlpha(ul18, 0.32),
      '--tz-u-d22-a90':   withAlpha(ud22, 0.90),
      // Waveform bar colors (cascade to canvas via getComputedStyle)
      '--bar-hue':        barHue,
      '--bar-hue-range':  barHueRange,
      '--bar-sat':        barSat,
      '--bar-lit':        barLit,
      '--bar-lit-range':  barLitRange,
    };
  }, [accentColor, uiColor, size, barHue, barHueRange, barSat, barLit, barLitRange]);

  const currentLabel =
    devices.find(d => d.deviceId === selectedMicId)?.label ||
    (selectedMicId ? `Mic ${selectedMicId.slice(0, 6)}…` : 'Default mic');

  const hasInput = inputData.trim().length > 0;
  const btnState = hasInput ? 'ready' : (active ? status : 'off');

  let inner;
  if (hasInput) {
    inner = (
      <svg className="ai-btn__mic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>
      </svg>
    );
  } else if (!active || status === 'idle') {
    inner = (
      <svg className="ai-btn__mic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {/* Mic — centered, slightly muted so sparkles pop */}
        <path fillOpacity="0.52" d="M12 1a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4zm6 10a1 1 0 0 1 2 0 8 8 0 0 1-7 7.94V21h2a1 1 0 0 1 0 2H9a1 1 0 0 1 0-2h2v-2.06A8 8 0 0 1 4 11a1 1 0 0 1 2 0 6 6 0 0 0 12 0z"/>
        {/* Large sparkle — overlaid upper-right on mic body */}
        <path fill="white" fillOpacity="0.98" d="M14.5 0L15.65 3.45L19.1 4.6L15.65 5.75L14.5 9.2L13.35 5.75L9.9 4.6L13.35 3.45Z"/>
        {/* Small sparkle — mid-right accent */}
        <path fill="white" fillOpacity="0.88" d="M19 8.62L19.75 10.75L21.88 11.5L19.75 12.25L19 14.38L18.25 12.25L16.12 11.5L18.25 10.75Z"/>
      </svg>
    );
  } else if (status === 'listening') {
    inner = <WaveformCanvas analyser={analyser} />;
  } else if (status === 'transcribing') {
    inner = (
      <div className="ai-btn__bars ai-btn__bars--transcribing">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} style={{ animationDelay: `${i * 0.1}s` }} />
        ))}
      </div>
    );
  } else if (status === 'thinking') {
    inner = (
      <div className="ai-btn__dots">
        <span />
        <span style={{ animationDelay: '0.18s' }} />
        <span style={{ animationDelay: '0.36s' }} />
      </div>
    );
  } else if (status === 'speaking') {
    inner = (
      <div className="ai-btn__bars ai-btn__bars--speaking">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} style={{ animationDelay: `${i * 0.11}s` }} />
        ))}
      </div>
    );
  }

  return (
    <div className="ai-btn-root" style={cssVars}>
      <div className={`ai-btn-rings ai-btn-rings--${btnState}`} aria-hidden="true">
        <span className="ai-ring ai-ring--1" />
        <span className="ai-ring ai-ring--2" />
      </div>

      <button
        className={`ai-btn ai-btn--${btnState}`}
        disabled={loading}
        onClick={hasInput ? () => sendData?.(inputData) : onToggle}
        aria-label={hasInput ? 'Send message' : (active ? 'Stop assistant' : 'Start assistant')}
        aria-pressed={hasInput ? undefined : active}
      >
        {inner}
        {active && !hasInput && <span className="ai-btn__hover-stop" aria-hidden="true">■</span>}
      </button>

      <div className={`ai-mic-sel${menuOpen ? ' open' : ''}`} ref={menuRef}>
        <button
          className="ai-mic-sel__trigger"
          onClick={() => setMenuOpen(v => !v)}
          title="Change microphone"
          aria-label="Change microphone"
          aria-expanded={menuOpen}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 1a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4z"/>
            <path d="M5 11a1 1 0 0 0-2 0 9 9 0 0 0 8 8.94V22H9a1 1 0 0 0 0 2h6a1 1 0 0 0 0-2h-2v-2.06A9 9 0 0 0 21 11a1 1 0 0 0-2 0 7 7 0 0 1-14 0z"/>
          </svg>
          <span className="ai-mic-sel__label">{currentLabel}</span>
          <svg
            className={`ai-mic-sel__caret${menuOpen ? ' open' : ''}`}
            width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"
          >
            <path d="M12 16L4 8h16l-8 8z"/>
          </svg>
        </button>

        {menuOpen && (
          <ul className="ai-mic-sel__menu" role="listbox" aria-label="Select microphone">
            <li
              role="option"
              className={`ai-mic-sel__option${selectedMicId === '' ? ' selected' : ''}`}
              onClick={() => handleSelect('')}
              aria-selected={selectedMicId === ''}
            >
              Default microphone
            </li>
            {devices.map(d => (
              <li
                key={d.deviceId}
                role="option"
                className={`ai-mic-sel__option${selectedMicId === d.deviceId ? ' selected' : ''}`}
                onClick={() => handleSelect(d.deviceId)}
                aria-selected={selectedMicId === d.deviceId}
              >
                {d.label || `Microphone ${d.deviceId.slice(0, 8)}`}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
