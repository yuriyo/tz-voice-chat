import { useEffect, useRef, useState } from 'react';
import './AIAssistantButton.css';

const BAR_COUNT = 18;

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
        ctx.fillStyle = `hsl(${210 + v * 40}, 85%, ${48 + v * 22}%)`;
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
 * AIAssistantButton — large circular toggle button with state animations inside
 * and a microphone device selector below.
 *
 * Props:
 *   status         — 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'
 *   active         — whether the mic is currently enabled
 *   loading        — whether models are still loading (disables button)
 *   analyser       — AnalyserNode | null — drives waveform canvas when LISTENING
 *   onToggle       — () => void
 *   devices        — MediaDeviceInfo[] — audio input devices (enumerated by parent)
 *   selectedMicId  — currently selected device ID ('' = default)
 *   onDeviceChange — (deviceId: string) => void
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
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // Close the device menu when clicking outside.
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

  const currentLabel =
    devices.find(d => d.deviceId === selectedMicId)?.label ||
    (selectedMicId ? `Mic ${selectedMicId.slice(0, 6)}…` : 'Default mic');

  // CSS class suffix drives button colours and outer rings.
  const btnState = active ? status : 'off';

  // Inner animation content changes with state.
  let inner;
  if (!active || status === 'idle') {
    inner = (
      <svg className="ai-btn__mic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 1a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4zm6 10a1 1 0 0 1 2 0 8 8 0 0 1-7 7.94V21h2a1 1 0 0 1 0 2H9a1 1 0 0 1 0-2h2v-2.06A8 8 0 0 1 4 11a1 1 0 0 1 2 0 6 6 0 0 0 12 0z"/>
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
    <div className="ai-btn-root">
      {/* Expanding pulse rings — state-coloured, visible when active */}
      <div className={`ai-btn-rings ai-btn-rings--${btnState}`} aria-hidden="true">
        <span className="ai-ring ai-ring--1" />
        <span className="ai-ring ai-ring--2" />
      </div>

      <button
        className={`ai-btn ai-btn--${btnState}`}
        disabled={loading}
        onClick={onToggle}
        aria-label={active ? 'Stop assistant' : 'Start assistant'}
        aria-pressed={active}
      >
        {inner}
        {/* Hover overlay: faint stop indicator when active */}
        {active && <span className="ai-btn__hover-stop" aria-hidden="true">■</span>}
      </button>

      {/* Microphone device selector — hidden until hover, stays visible when open */}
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
