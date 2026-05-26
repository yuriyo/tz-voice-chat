import { useState as x, useRef as z, useEffect as Q, useMemo as Se } from "react";
import { jsx as w, jsxs as F } from "react/jsx-runtime";
function me() {
  let e = "";
  function s() {
    const t = [];
    for (; ; ) {
      const r = /([.!?]{1,3})(\s|$)/.exec(e);
      if (r) {
        const n = e.slice(0, r.index + r[0].length).trim();
        if (n.length >= 10) {
          t.push(n), e = e.slice(r.index + r[0].length);
          continue;
        }
      }
      if (e.length >= 25) {
        const n = /[,;:—–](\s|$)/.exec(e);
        if (n) {
          const o = e.slice(0, n.index + n[0].length).trim();
          if (o.length >= 20) {
            t.push(o), e = e.slice(n.index + n[0].length);
            continue;
          }
        }
      }
      if (e.length >= 45) {
        const n = e.lastIndexOf(" ", 44), o = n > 10 ? n : 45;
        t.push(e.slice(0, o).trim()), e = e.slice(o).trimStart();
        continue;
      }
      break;
    }
    return t;
  }
  return {
    write(t) {
      return e += t, s();
    },
    flush() {
      const t = e.trim();
      return e = "", t;
    }
  };
}
async function ke(e, {
  dtype: s = "q8",
  device: t = "cpu",
  modelProxyUrl: r = "/api/models/"
} = {}) {
  var l, b;
  const { env: n } = await import(
    /* @vite-ignore */
    "/vendor/transformers/transformers.min.js"
  );
  n.remoteHost = r, (b = (l = n == null ? void 0 : n.backends) == null ? void 0 : l.onnx) != null && b.wasm && (n.backends.onnx.wasm.wasmPaths = "/vendor/transformers/"), n != null && n.onnx && (n.onnx.logSeverityLevel = 3);
  const o = await import(
    /* @vite-ignore */
    "/vendor/kokoro/kokoro.web.js"
  ), { KokoroTTS: i } = o;
  let g = s;
  t === "webgpu" && (s === "q4" || s === "q8") && (console.warn(`[modelLoader] dtype "${s}" not supported on WebGPU — using "fp32".`), g = "fp32");
  let h = 0;
  const p = (d) => {
    typeof (d == null ? void 0 : d.progress) == "number" && (h = Math.max(h, d.progress / 100), e == null || e("kokoro", Math.min(0.99, h)));
  };
  async function c(d, D) {
    return i.from_pretrained("onnx-community/Kokoro-82M-ONNX", {
      dtype: D,
      device: d,
      progress_callback: p
    });
  }
  let a;
  try {
    a = await c(t, g);
  } catch (d) {
    if (t !== "wasm")
      console.warn(`[modelLoader] Kokoro on "${t}" failed (${d == null ? void 0 : d.message}) — falling back to WASM.`), h = 0, a = await c("wasm", s);
    else
      throw d;
  }
  return e == null || e("kokoro", 1), { kokoro: a };
}
function Ae(e, { voice: s = "af_bella", onPlayStart: t } = {}) {
  const r = new AudioContext(), n = [];
  let o = !1, i = null, g = !1;
  async function h(a) {
    if (a instanceof AudioBuffer) return a;
    const l = (a == null ? void 0 : a.audio) ?? a;
    if (l instanceof ArrayBuffer) return await r.decodeAudioData(l.slice(0));
    if (l instanceof Float32Array) {
      const b = (a == null ? void 0 : a.samplingRate) ?? 24e3, d = r.createBuffer(1, l.length, b);
      return d.copyToChannel(l, 0), d;
    }
    throw new Error("Unsupported TTS payload");
  }
  async function p(a) {
    await r.resume();
    const l = r.createBufferSource();
    return l.buffer = a, l.connect(r.destination), new Promise((b) => {
      l.onended = () => {
        i === l && (i = null), b();
      }, i = l, l.start(), g || (g = !0, t == null || t());
    });
  }
  async function c() {
    if (!o) {
      for (o = !0; n.length > 0; ) {
        const a = n.shift();
        try {
          const l = await a;
          l && await p(l);
        } catch (l) {
          console.error("[TtsQueue]", l);
        }
      }
      o = !1;
    }
  }
  return {
    enqueue(a) {
      n.push(e.generate(a, { voice: s }).then(h)), c();
    },
    cancel() {
      if (n.length = 0, i) {
        try {
          i.stop();
        } catch {
        }
        i = null;
      }
    },
    async finished() {
      for (; o || n.length > 0; ) await new Promise((a) => setTimeout(a, 200));
    }
  };
}
function Ie({ voice: e = "", onPlayStart: s, url: t = "/api/tts" } = {}) {
  const r = new AudioContext(), n = [];
  let o = !1, i = null, g = !1;
  async function h(a) {
    const l = { text: a };
    e && (l.voice = e);
    const b = await fetch(t, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(l)
    });
    if (!b.ok) throw new Error(`TTS ${b.status}: ${await b.text()}`);
    return r.decodeAudioData(await b.arrayBuffer());
  }
  async function p(a) {
    await r.resume();
    const l = r.createBufferSource();
    return l.buffer = a, l.connect(r.destination), new Promise((b) => {
      l.onended = () => {
        i === l && (i = null), b();
      }, i = l, l.start(), g || (g = !0, s == null || s());
    });
  }
  async function c() {
    if (!o) {
      for (o = !0; n.length > 0; ) {
        const a = n.shift();
        try {
          await p(await a);
        } catch (l) {
          console.error("[ServerTTS]", l);
        }
      }
      o = !1;
    }
  }
  return {
    enqueue(a) {
      a != null && a.trim() && (n.push(h(a)), c());
    },
    cancel() {
      if (n.length = 0, i) {
        try {
          i.stop();
        } catch {
        }
        i = null;
      }
      g = !1;
    },
    async finished() {
      for (; o || n.length > 0; ) await new Promise((a) => setTimeout(a, 100));
    }
  };
}
function Ne({ voice: e = "", rate: s = 1, pitch: t = 1, onPlayStart: r } = {}) {
  const n = [];
  let o = !1, i = !1;
  function g() {
    return e ? speechSynthesis.getVoices().find((c) => c.name === e || c.voiceURI === e) ?? null : null;
  }
  function h() {
    if (o || n.length === 0) return;
    o = !0;
    const p = n.shift(), c = new SpeechSynthesisUtterance(p), a = g();
    a && (c.voice = a), c.rate = s, c.pitch = t, c.onstart = () => {
      i || (i = !0, r == null || r());
    }, c.onend = () => {
      o = !1, h();
    }, c.onerror = (l) => {
      console.error("[WebSpeech TTS] error", l.error), o = !1, h();
    }, speechSynthesis.speak(c);
  }
  return {
    enqueue(p) {
      p != null && p.trim() && (n.push(p), h());
    },
    cancel() {
      n.length = 0, speechSynthesis.cancel(), o = !1, i = !1;
    },
    async finished() {
      for (; o || n.length > 0; ) await new Promise((p) => setTimeout(p, 100));
    }
  };
}
async function Te({ onSpeechStart: e, onSpeechEnd: s, onError: t, deviceId: r }) {
  try {
    const { MicVAD: n } = window.vad;
    return await n.new({
      model: "legacy",
      baseAssetPath: "/vendor/vad/",
      onnxWASMBasePath: "/vendor/ort/",
      additionalAudioConstraints: {
        echoCancellation: !0,
        noiseSuppression: !0,
        autoGainControl: !1,
        ...r ? { deviceId: { exact: r } } : {}
      },
      onSpeechStart: () => e == null ? void 0 : e(),
      onSpeechEnd: (i) => {
        console.log("[VAD] onSpeechEnd — samples:", i == null ? void 0 : i.length), s == null || s(i);
      },
      onVADMisfire: () => {
      },
      negativeSpeechThreshold: 0.25,
      positiveSpeechThreshold: 0.5,
      redemptionFrames: 4,
      minSpeechFrames: 3,
      preSpeechPadFrames: 1
    });
  } catch (n) {
    throw t == null || t("VAD initialization failed. Falling back to manual microphone capture."), n;
  }
}
const y = {
  IDLE: "idle",
  LISTENING: "listening",
  TRANSCRIBING: "transcribing",
  THINKING: "thinking",
  SPEAKING: "speaking"
}, ze = "You are a friendly assistant for quick voice interactions. Provide answers only in the form of a single concise sentence, without any introductory phrases. Don't use any formatting, markdown, emoji, or code blocks — just plain text. The answers will be spoken aloud, so keep them short and natural.";
function xe({
  processInput: e,
  systemPrompt: s = ze,
  ttsProvider: t = "server-kokoro",
  ttsVoice: r = "af_bella",
  ttsServerUrl: n = "/api/tts",
  ttsSpeechRate: o = 1,
  ttsSpeechPitch: i = 1,
  whisperModel: g = "onnx-community/whisper-tiny.en",
  whisperDtype: h = "q8",
  whisperDevice: p = "cpu",
  kokoroDtype: c = "q8",
  kokoroBrowserDevice: a = "wasm",
  modelProxyUrl: l = "/api/models/"
} = {}) {
  const [b, d] = x(y.IDLE), [D, M] = x(!0), [K, A] = x({ whisper: 0, kokoro: 0 }), [G, T] = x(null), [Y, re] = x([]), [ae, E] = x(null), [W, L] = x(!1), [O, v] = x(""), [R, P] = x([]), [se, X] = x(null), U = z(y.IDLE), H = z(!1), N = z(null), q = z(null), B = z(null), $ = z(null), C = z(null), ie = z(null), ee = z([{ role: "system", content: s }]), ce = z(e);
  Q(() => {
    U.current = b;
  }, [b]), Q(() => {
    H.current = W;
  }, [W]), Q(() => {
    ce.current = e;
  }, [e]), Q(() => {
    async function m() {
      try {
        const S = await navigator.mediaDevices.enumerateDevices();
        P(S.filter((u) => u.kind === "audioinput"));
      } catch {
      }
    }
    return m(), navigator.mediaDevices.addEventListener("devicechange", m), () => navigator.mediaDevices.removeEventListener("devicechange", m);
  }, [W]), Q(() => {
    let m = !1;
    async function S() {
      try {
        const u = () => {
          var f;
          t === "webspeech" && ((f = q.current) == null || f.pause());
        };
        if (t === "webspeech")
          N.current = Ne({
            voice: r,
            rate: o,
            pitch: i,
            onPlayStart: u
          }), A((f) => ({ ...f, kokoro: 1 }));
        else if (t === "kokoro") {
          const { kokoro: f } = await ke(
            (k, V) => A((j) => ({ ...j, [k]: V })),
            { dtype: c, device: a, modelProxyUrl: l }
          );
          if (m) return;
          N.current = Ae(f, { voice: r, onPlayStart: u });
        } else
          N.current = Ie({ voice: r, onPlayStart: u, url: n }), A((f) => ({ ...f, kokoro: 1 }));
        if (m) return;
        $.current = new Worker(
          new URL(
            /* @vite-ignore */
            "./assets/whisperWorker-BJuP9cl9.js",
            import.meta.url
          ),
          { type: "module" }
        ), $.current.onmessage = (f) => {
          f.data.type === "transcript" ? ue(f.data.text) : f.data.type === "progress" ? A((k) => ({ ...k, whisper: f.data.progress })) : f.data.type === "ready" ? (A((k) => ({ ...k, whisper: 1 })), M(!1)) : f.data.type === "error" && (T(`Whisper: ${f.data.message}`), M(!1));
        }, $.current.onerror = () => {
          T("Model load failed. Check WebGPU/WASM browser support."), M(!1);
        }, $.current.postMessage({
          type: "init",
          model: g,
          dtype: h,
          device: p,
          modelProxyUrl: l
        });
      } catch (u) {
        m || (T("Initialisation failed: " + ((u == null ? void 0 : u.message) ?? String(u))), M(!1));
      }
    }
    return S(), () => {
      var u;
      m = !0, (u = $.current) == null || u.terminate();
    };
  }, [t, g, h, p, c, a]);
  function le(m, S) {
    re((u) => [...u, { role: m, content: S, time: (/* @__PURE__ */ new Date()).toISOString() }]);
  }
  async function ue(m) {
    if (!(m != null && m.trim())) {
      d(H.current ? y.LISTENING : y.IDLE);
      return;
    }
    d(y.THINKING), le("user", m);
    const S = [...ee.current, { role: "user", content: m }];
    ee.current = S, await ge(m, S);
  }
  async function ge(m, S) {
    var u, f, k, V, j;
    (u = B.current) == null || u.abort(), B.current = new AbortController(), (f = N.current) == null || f.cancel();
    try {
      if (!ce.current) throw new Error("processInput is not provided");
      const Z = me();
      let ne = "", oe = !1;
      E("");
      for await (const de of ce.current(m, S, B.current.signal))
        ne += de, E(ne), Z.write(de).forEach((ve) => {
          var he;
          oe || (oe = !0, d(y.SPEAKING)), (he = N.current) == null || he.enqueue(ve);
        });
      const fe = Z.flush();
      fe && (oe || d(y.SPEAKING), (k = N.current) == null || k.enqueue(fe)), le("assistant", ne), E(null), ee.current = [...ee.current, { role: "assistant", content: ne }], await ((V = N.current) == null ? void 0 : V.finished()), t === "webspeech" && ((j = q.current) == null || j.start());
    } catch (Z) {
      E(null), Z.name !== "AbortError" && T(Z.message || "Processing failed.");
    } finally {
      d(H.current ? y.LISTENING : y.IDLE);
    }
  }
  async function we() {
    var m, S;
    T(null), U.current === y.SPEAKING && ((m = N.current) == null || m.cancel(), (S = B.current) == null || S.abort());
    try {
      d(y.LISTENING), L(!0);
      try {
        const u = await navigator.mediaDevices.getUserMedia({
          audio: O ? { deviceId: { exact: O } } : !0,
          video: !1
        });
        ie.current = u;
        const f = new AudioContext();
        C.current = f;
        const k = f.createAnalyser();
        k.fftSize = 256, f.createMediaStreamSource(u).connect(k), X(k);
      } catch (u) {
        console.warn("[TZVoiceChat] waveform analyser unavailable:", u);
      }
      q.current = await Te({
        onSpeechStart: () => {
          var u, f;
          t === "webspeech" && U.current === y.SPEAKING || (U.current === y.SPEAKING && ((u = N.current) == null || u.cancel(), (f = B.current) == null || f.abort()), d(y.LISTENING));
        },
        onSpeechEnd: (u) => {
          var f;
          t === "webspeech" && U.current === y.SPEAKING || (d(y.TRANSCRIBING), (f = $.current) == null || f.postMessage({ type: "transcribe", audio: u }, [u.buffer]));
        },
        onError: (u) => {
          T(u), d(y.IDLE);
        },
        deviceId: O || void 0
      });
    } catch (u) {
      console.error("[TZVoiceChat] startListening failed:", u), T("Microphone access failed. Allow audio permissions and refresh."), d(y.IDLE), L(!1);
    }
  }
  function be() {
    var m, S, u, f, k;
    L(!1), (m = q.current) == null || m.destroy(), q.current = null, (S = ie.current) == null || S.getTracks().forEach((V) => V.stop()), ie.current = null, (u = C.current) == null || u.close(), C.current = null, X(null), (f = N.current) == null || f.cancel(), (k = B.current) == null || k.abort(), d(y.IDLE);
  }
  function ye(m) {
    var k;
    if (!(m != null && m.trim())) return;
    d(y.SPEAKING);
    const S = me(), u = S.write(m), f = S.flush();
    [...u, ...f ? [f] : []].forEach((V) => {
      var j;
      return (j = N.current) == null ? void 0 : j.enqueue(V);
    }), (k = N.current) == null || k.finished().then(() => {
      d(H.current ? y.LISTENING : y.IDLE);
    });
  }
  return {
    /** Current pipeline state: 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' */
    status: b,
    /** True while models (Whisper + TTS) are still loading. */
    loading: D,
    /** Per-model load progress: { whisper: 0–1, kokoro: 0–1 } */
    progress: K,
    /** Last error string, or null. Cleared on startListening(). */
    error: G,
    /** Completed conversation turns: [{ role, content, time }] */
    transcript: Y,
    /** Partial assistant response being streamed, or null. */
    streamingMessage: ae,
    /** Whether the microphone is currently open. */
    micEnabled: W,
    /** Open the microphone and start the VAD → STT → AI → TTS pipeline. */
    startListening: we,
    /** Close the microphone and cancel any in-progress pipeline. */
    stopListening: be,
    /** Directly synthesise and play text via the configured TTS provider. */
    speak: ye,
    /** Submit text as a user message, triggering the full AI → TTS pipeline (same as voice transcription). */
    submitText: ue,
    /** AnalyserNode for real-time waveform rendering, or null when mic is off. */
    liveAnalyser: se,
    /** Available audio input devices (updated on permission grant). */
    devices: R,
    /** Currently selected device ID ('': system default). */
    selectedMicId: O,
    /** Select an audio input device by its deviceId. */
    setSelectedMicId: v
  };
}
function pe(e) {
  const s = e.replace("#", ""), t = s.length === 3 ? s.split("").map((r) => r + r).join("") : s;
  return [
    parseInt(t.slice(0, 2), 16),
    parseInt(t.slice(2, 4), 16),
    parseInt(t.slice(4, 6), 16)
  ];
}
function _e(e, s, t) {
  e /= 255, s /= 255, t /= 255;
  const r = Math.max(e, s, t), n = Math.min(e, s, t), o = (r + n) / 2;
  if (r === n) return [0, 0, o * 100];
  const i = r - n, g = o > 0.5 ? i / (2 - r - n) : i / (r + n);
  let h;
  switch (r) {
    case e:
      h = ((s - t) / i + (s < t ? 6 : 0)) / 6;
      break;
    case s:
      h = ((t - e) / i + 2) / 6;
      break;
    default:
      h = ((e - s) / i + 4) / 6;
  }
  return [h * 360, g * 100, o * 100];
}
function Me(e, s, t) {
  s /= 100, t /= 100;
  const r = (i) => (i + e / 30) % 12, n = s * Math.min(t, 1 - t), o = (i) => t - n * Math.max(-1, Math.min(r(i) - 3, Math.min(9 - r(i), 1)));
  return [Math.round(o(0) * 255), Math.round(o(8) * 255), Math.round(o(4) * 255)];
}
function _(e, s) {
  const [t, r, n] = pe(e), [o, i, g] = _e(t, r, n), [h, p, c] = Me(o, i, Math.max(0, Math.min(100, g + s)));
  return `rgb(${h}, ${p}, ${c})`;
}
function I(e, s) {
  const [t, r, n] = pe(e);
  return `rgba(${t}, ${r}, ${n}, ${s})`;
}
function J(e, s) {
  return e.replace("rgb(", "rgba(").replace(")", `, ${s})`);
}
const te = 10;
function Ee({ analyser: e }) {
  const s = z(null), t = z(null);
  return Q(() => {
    if (cancelAnimationFrame(t.current), !e) return;
    const r = s.current;
    if (!r) return;
    const n = r.getContext("2d"), o = e.frequencyBinCount, i = new Uint8Array(o), g = Math.max(1, Math.floor(o / te)), h = getComputedStyle(r), p = +h.getPropertyValue("--bar-hue"), c = +h.getPropertyValue("--bar-hue-range"), a = +h.getPropertyValue("--bar-sat"), l = +h.getPropertyValue("--bar-lit"), b = +h.getPropertyValue("--bar-lit-range"), d = () => {
      t.current = requestAnimationFrame(d), e.getByteFrequencyData(i);
      const D = r.width, M = r.height;
      n.clearRect(0, 0, D, M);
      const K = (D - (te - 1) * 2) / te;
      for (let A = 0; A < te; A++) {
        const G = i[A * g] / 255, T = Math.max(3, G * M * 0.88);
        n.fillStyle = `hsl(${p + G * c}, ${a}%, ${l + G * b}%)`, n.beginPath(), n.roundRect(A * (K + 2), (M - T) / 2, K, T, [2]), n.fill();
      }
    };
    return d(), () => cancelAnimationFrame(t.current);
  }, [e]), /* @__PURE__ */ w("canvas", { ref: s, width: 55, height: 35, className: "ai-btn__canvas" });
}
function De({
  status: e = "idle",
  active: s = !1,
  loading: t = !1,
  analyser: r = null,
  onToggle: n,
  devices: o = [],
  selectedMicId: i = "",
  onDeviceChange: g,
  // ── Manual input ───────────────────────────────────────────
  inputData: h = "",
  sendData: p,
  // ── Theming ────────────────────────────────────────────────
  accentColor: c = "#f97316",
  uiColor: a = "#64748b",
  size: l = 70,
  barHue: b = 25,
  barHueRange: d = 20,
  barSat: D = 88,
  barLit: M = 65,
  barLitRange: K = 20
}) {
  var O;
  const [A, G] = x(!1), T = z(null);
  Q(() => {
    if (!A) return;
    function v(R) {
      var P;
      (P = T.current) != null && P.contains(R.target) || G(!1);
    }
    return document.addEventListener("pointerdown", v), () => document.removeEventListener("pointerdown", v);
  }, [A]);
  function Y(v) {
    g == null || g(v), G(!1);
  }
  const re = Se(() => {
    const v = _(c, -8), R = _(c, -15), P = _(c, -22), se = _(c, -30), X = _(c, -42), U = _(c, 8), H = _(c, 20), N = _(c, 30), q = _(a, -22), B = _(a, -30), $ = _(a, 18), C = _(a, 37);
    return {
      "--tz-size": `${l}px`,
      // Accent shades
      "--tz-a": c,
      "--tz-a-d8": v,
      "--tz-a-d15": R,
      "--tz-a-d22": P,
      "--tz-a-d30": se,
      "--tz-a-d42": X,
      "--tz-a-l8": U,
      "--tz-a-l20": H,
      "--tz-a-l30": N,
      // Accent + alpha
      "--tz-a-25": I(c, 0.25),
      "--tz-a-28": I(c, 0.28),
      "--tz-a-30": I(c, 0.3),
      "--tz-a-32": I(c, 0.32),
      "--tz-a-34": I(c, 0.34),
      "--tz-a-35": I(c, 0.35),
      "--tz-a-38": I(c, 0.38),
      "--tz-a-45": I(c, 0.45),
      "--tz-a-50": I(c, 0.5),
      "--tz-a-55": I(c, 0.55),
      "--tz-a-60": I(c, 0.6),
      "--tz-a-65": I(c, 0.65),
      "--tz-a-68": I(c, 0.68),
      // UI shades
      "--tz-u": a,
      "--tz-u-d22": q,
      "--tz-u-d30": B,
      "--tz-u-l18": $,
      "--tz-u-l37": C,
      // UI + alpha
      "--tz-u-30": I(a, 0.3),
      "--tz-u-55": I(a, 0.55),
      "--tz-u-d30-a85": J(B, 0.85),
      "--tz-u-l18-a18": J($, 0.18),
      "--tz-u-l18-a20": J($, 0.2),
      "--tz-u-l18-a32": J($, 0.32),
      "--tz-u-d22-a90": J(q, 0.9),
      // Waveform bar colors (cascade to canvas via getComputedStyle)
      "--bar-hue": b,
      "--bar-hue-range": d,
      "--bar-sat": D,
      "--bar-lit": M,
      "--bar-lit-range": K
    };
  }, [c, a, l, b, d, D, M, K]), ae = ((O = o.find((v) => v.deviceId === i)) == null ? void 0 : O.label) || (i ? `Mic ${i.slice(0, 6)}…` : "Default mic"), E = h.trim().length > 0, W = E ? "ready" : s ? e : "off";
  let L;
  return E ? L = /* @__PURE__ */ w("svg", { className: "ai-btn__mic", viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true", children: /* @__PURE__ */ w("path", { d: "M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" }) }) : !s || e === "idle" ? L = /* @__PURE__ */ w("svg", { className: "ai-btn__mic", viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true", children: /* @__PURE__ */ w("path", { d: "M12 1a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4zm6 10a1 1 0 0 1 2 0 8 8 0 0 1-7 7.94V21h2a1 1 0 0 1 0 2H9a1 1 0 0 1 0-2h2v-2.06A8 8 0 0 1 4 11a1 1 0 0 1 2 0 6 6 0 0 0 12 0z" }) }) : e === "listening" ? L = /* @__PURE__ */ w(Ee, { analyser: r }) : e === "transcribing" ? L = /* @__PURE__ */ w("div", { className: "ai-btn__bars ai-btn__bars--transcribing", children: Array.from({ length: 7 }, (v, R) => /* @__PURE__ */ w("span", { style: { animationDelay: `${R * 0.1}s` } }, R)) }) : e === "thinking" ? L = /* @__PURE__ */ F("div", { className: "ai-btn__dots", children: [
    /* @__PURE__ */ w("span", {}),
    /* @__PURE__ */ w("span", { style: { animationDelay: "0.18s" } }),
    /* @__PURE__ */ w("span", { style: { animationDelay: "0.36s" } })
  ] }) : e === "speaking" && (L = /* @__PURE__ */ w("div", { className: "ai-btn__bars ai-btn__bars--speaking", children: Array.from({ length: 7 }, (v, R) => /* @__PURE__ */ w("span", { style: { animationDelay: `${R * 0.11}s` } }, R)) })), /* @__PURE__ */ F("div", { className: "ai-btn-root", style: re, children: [
    /* @__PURE__ */ F("div", { className: `ai-btn-rings ai-btn-rings--${W}`, "aria-hidden": "true", children: [
      /* @__PURE__ */ w("span", { className: "ai-ring ai-ring--1" }),
      /* @__PURE__ */ w("span", { className: "ai-ring ai-ring--2" })
    ] }),
    /* @__PURE__ */ F(
      "button",
      {
        className: `ai-btn ai-btn--${W}`,
        disabled: t,
        onClick: E ? () => p == null ? void 0 : p(h) : n,
        "aria-label": E ? "Send message" : s ? "Stop assistant" : "Start assistant",
        "aria-pressed": E ? void 0 : s,
        children: [
          L,
          s && !E && /* @__PURE__ */ w("span", { className: "ai-btn__hover-stop", "aria-hidden": "true", children: "■" })
        ]
      }
    ),
    /* @__PURE__ */ F("div", { className: `ai-mic-sel${A ? " open" : ""}`, ref: T, children: [
      /* @__PURE__ */ F(
        "button",
        {
          className: "ai-mic-sel__trigger",
          onClick: () => G((v) => !v),
          title: "Change microphone",
          "aria-label": "Change microphone",
          "aria-expanded": A,
          children: [
            /* @__PURE__ */ F("svg", { width: "11", height: "11", viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true", children: [
              /* @__PURE__ */ w("path", { d: "M12 1a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4z" }),
              /* @__PURE__ */ w("path", { d: "M5 11a1 1 0 0 0-2 0 9 9 0 0 0 8 8.94V22H9a1 1 0 0 0 0 2h6a1 1 0 0 0 0-2h-2v-2.06A9 9 0 0 0 21 11a1 1 0 0 0-2 0 7 7 0 0 1-14 0z" })
            ] }),
            /* @__PURE__ */ w("span", { className: "ai-mic-sel__label", children: ae }),
            /* @__PURE__ */ w(
              "svg",
              {
                className: `ai-mic-sel__caret${A ? " open" : ""}`,
                width: "9",
                height: "9",
                viewBox: "0 0 24 24",
                fill: "currentColor",
                "aria-hidden": "true",
                children: /* @__PURE__ */ w("path", { d: "M12 16L4 8h16l-8 8z" })
              }
            )
          ]
        }
      ),
      A && /* @__PURE__ */ F("ul", { className: "ai-mic-sel__menu", role: "listbox", "aria-label": "Select microphone", children: [
        /* @__PURE__ */ w(
          "li",
          {
            role: "option",
            className: `ai-mic-sel__option${i === "" ? " selected" : ""}`,
            onClick: () => Y(""),
            "aria-selected": i === "",
            children: "Default microphone"
          }
        ),
        o.map((v) => /* @__PURE__ */ w(
          "li",
          {
            role: "option",
            className: `ai-mic-sel__option${i === v.deviceId ? " selected" : ""}`,
            onClick: () => Y(v.deviceId),
            "aria-selected": i === v.deviceId,
            children: v.label || `Microphone ${v.deviceId.slice(0, 8)}`
          },
          v.deviceId
        ))
      ] })
    ] })
  ] });
}
export {
  De as AIAssistantButton,
  y as STATES,
  xe as TZVoiceChat
};
