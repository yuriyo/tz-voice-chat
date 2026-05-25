import { useState as L, useRef as _, useEffect as U, useMemo as ke } from "react";
import { jsx as v, jsxs as V } from "react/jsx-runtime";
function he() {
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
async function Se(e, {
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
  let a = 0;
  const h = (d) => {
    typeof (d == null ? void 0 : d.progress) == "number" && (a = Math.max(a, d.progress / 100), e == null || e("kokoro", Math.min(0.99, a)));
  };
  async function p(d, R) {
    return i.from_pretrained("onnx-community/Kokoro-82M-ONNX", {
      dtype: R,
      device: d,
      progress_callback: h
    });
  }
  let c;
  try {
    c = await p(t, g);
  } catch (d) {
    if (t !== "wasm")
      console.warn(`[modelLoader] Kokoro on "${t}" failed (${d == null ? void 0 : d.message}) — falling back to WASM.`), a = 0, c = await p("wasm", s);
    else
      throw d;
  }
  return e == null || e("kokoro", 1), { kokoro: c };
}
function Ae(e, { voice: s = "af_bella", onPlayStart: t } = {}) {
  const r = new AudioContext(), n = [];
  let o = !1, i = null, g = !1;
  async function a(c) {
    if (c instanceof AudioBuffer) return c;
    const l = (c == null ? void 0 : c.audio) ?? c;
    if (l instanceof ArrayBuffer) return await r.decodeAudioData(l.slice(0));
    if (l instanceof Float32Array) {
      const b = (c == null ? void 0 : c.samplingRate) ?? 24e3, d = r.createBuffer(1, l.length, b);
      return d.copyToChannel(l, 0), d;
    }
    throw new Error("Unsupported TTS payload");
  }
  async function h(c) {
    await r.resume();
    const l = r.createBufferSource();
    return l.buffer = c, l.connect(r.destination), new Promise((b) => {
      l.onended = () => {
        i === l && (i = null), b();
      }, i = l, l.start(), g || (g = !0, t == null || t());
    });
  }
  async function p() {
    if (!o) {
      for (o = !0; n.length > 0; ) {
        const c = n.shift();
        try {
          const l = await c;
          l && await h(l);
        } catch (l) {
          console.error("[TtsQueue]", l);
        }
      }
      o = !1;
    }
  }
  return {
    enqueue(c) {
      n.push(e.generate(c, { voice: s }).then(a)), p();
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
      for (; o || n.length > 0; ) await new Promise((c) => setTimeout(c, 200));
    }
  };
}
function Ie({ voice: e = "", onPlayStart: s, url: t = "/api/tts" } = {}) {
  const r = new AudioContext(), n = [];
  let o = !1, i = null, g = !1;
  async function a(c) {
    const l = { text: c };
    e && (l.voice = e);
    const b = await fetch(t, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(l)
    });
    if (!b.ok) throw new Error(`TTS ${b.status}: ${await b.text()}`);
    return r.decodeAudioData(await b.arrayBuffer());
  }
  async function h(c) {
    await r.resume();
    const l = r.createBufferSource();
    return l.buffer = c, l.connect(r.destination), new Promise((b) => {
      l.onended = () => {
        i === l && (i = null), b();
      }, i = l, l.start(), g || (g = !0, s == null || s());
    });
  }
  async function p() {
    if (!o) {
      for (o = !0; n.length > 0; ) {
        const c = n.shift();
        try {
          await h(await c);
        } catch (l) {
          console.error("[ServerTTS]", l);
        }
      }
      o = !1;
    }
  }
  return {
    enqueue(c) {
      c != null && c.trim() && (n.push(a(c)), p());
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
      for (; o || n.length > 0; ) await new Promise((c) => setTimeout(c, 100));
    }
  };
}
function Ne({ voice: e = "", rate: s = 1, pitch: t = 1, onPlayStart: r } = {}) {
  const n = [];
  let o = !1, i = !1;
  function g() {
    return e ? speechSynthesis.getVoices().find((p) => p.name === e || p.voiceURI === e) ?? null : null;
  }
  function a() {
    if (o || n.length === 0) return;
    o = !0;
    const h = n.shift(), p = new SpeechSynthesisUtterance(h), c = g();
    c && (p.voice = c), p.rate = s, p.pitch = t, p.onstart = () => {
      i || (i = !0, r == null || r());
    }, p.onend = () => {
      o = !1, a();
    }, p.onerror = (l) => {
      console.error("[WebSpeech TTS] error", l.error), o = !1, a();
    }, speechSynthesis.speak(p);
  }
  return {
    enqueue(h) {
      h != null && h.trim() && (n.push(h), a());
    },
    cancel() {
      n.length = 0, speechSynthesis.cancel(), o = !1, i = !1;
    },
    async finished() {
      for (; o || n.length > 0; ) await new Promise((h) => setTimeout(h, 100));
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
  whisperDtype: a = "q8",
  whisperDevice: h = "cpu",
  kokoroDtype: p = "q8",
  kokoroBrowserDevice: c = "wasm",
  modelProxyUrl: l = "/api/models/"
} = {}) {
  const [b, d] = L(y.IDLE), [R, I] = L(!0), [x, T] = L({ whisper: 0, kokoro: 0 }), [D, M] = L(null), [ee, Z] = L([]), [G, F] = L(null), [w, z] = L(!1), [$, ne] = L(""), [te, re] = L([]), [ae, C] = L(null), q = _(y.IDLE), K = _(!1), A = _(null), W = _(null), j = _(null), Q = _(null), se = _(null), ie = _(null), J = _([{ role: "system", content: s }]), ce = _(e);
  U(() => {
    q.current = b;
  }, [b]), U(() => {
    K.current = w;
  }, [w]), U(() => {
    ce.current = e;
  }, [e]), U(() => {
    async function m() {
      try {
        const k = await navigator.mediaDevices.enumerateDevices();
        re(k.filter((u) => u.kind === "audioinput"));
      } catch {
      }
    }
    return m(), navigator.mediaDevices.addEventListener("devicechange", m), () => navigator.mediaDevices.removeEventListener("devicechange", m);
  }, [w]), U(() => {
    let m = !1;
    async function k() {
      try {
        const u = () => {
          var f;
          t === "webspeech" && ((f = W.current) == null || f.pause());
        };
        if (t === "webspeech")
          A.current = Ne({
            voice: r,
            rate: o,
            pitch: i,
            onPlayStart: u
          }), T((f) => ({ ...f, kokoro: 1 }));
        else if (t === "kokoro") {
          const { kokoro: f } = await Se(
            (S, B) => T((O) => ({ ...O, [S]: B })),
            { dtype: p, device: c, modelProxyUrl: l }
          );
          if (m) return;
          A.current = Ae(f, { voice: r, onPlayStart: u });
        } else
          A.current = Ie({ voice: r, onPlayStart: u, url: n }), T((f) => ({ ...f, kokoro: 1 }));
        if (m) return;
        Q.current = new Worker(
          new URL(
            /* @vite-ignore */
            "./assets/whisperWorker-BJuP9cl9.js",
            import.meta.url
          ),
          { type: "module" }
        ), Q.current.onmessage = (f) => {
          f.data.type === "transcript" ? pe(f.data.text) : f.data.type === "progress" ? T((S) => ({ ...S, whisper: f.data.progress })) : f.data.type === "ready" ? (T((S) => ({ ...S, whisper: 1 })), I(!1)) : f.data.type === "error" && (M(`Whisper: ${f.data.message}`), I(!1));
        }, Q.current.onerror = () => {
          M("Model load failed. Check WebGPU/WASM browser support."), I(!1);
        }, Q.current.postMessage({
          type: "init",
          model: g,
          dtype: a,
          device: h,
          modelProxyUrl: l
        });
      } catch (u) {
        m || (M("Initialisation failed: " + ((u == null ? void 0 : u.message) ?? String(u))), I(!1));
      }
    }
    return k(), () => {
      var u;
      m = !0, (u = Q.current) == null || u.terminate();
    };
  }, [t, g, a, h, p, c]);
  function le(m, k) {
    Z((u) => [...u, { role: m, content: k, time: (/* @__PURE__ */ new Date()).toISOString() }]);
  }
  async function pe(m) {
    if (!(m != null && m.trim())) {
      d(K.current ? y.LISTENING : y.IDLE);
      return;
    }
    d(y.THINKING), le("user", m);
    const k = [...J.current, { role: "user", content: m }];
    J.current = k, await ge(m, k);
  }
  async function ge(m, k) {
    var u, f, S, B, O;
    (u = j.current) == null || u.abort(), j.current = new AbortController(), (f = A.current) == null || f.cancel();
    try {
      if (!ce.current) throw new Error("processInput is not provided");
      const P = he();
      let Y = "", oe = !1;
      F("");
      for await (const fe of ce.current(m, k, j.current.signal))
        Y += fe, F(Y), P.write(fe).forEach((ve) => {
          var de;
          oe || (oe = !0, d(y.SPEAKING)), (de = A.current) == null || de.enqueue(ve);
        });
      const ue = P.flush();
      ue && (oe || d(y.SPEAKING), (S = A.current) == null || S.enqueue(ue)), le("assistant", Y), F(null), J.current = [...J.current, { role: "assistant", content: Y }], await ((B = A.current) == null ? void 0 : B.finished()), t === "webspeech" && ((O = W.current) == null || O.start());
    } catch (P) {
      F(null), P.name !== "AbortError" && M(P.message || "Processing failed.");
    } finally {
      d(K.current ? y.LISTENING : y.IDLE);
    }
  }
  async function we() {
    var m, k;
    M(null), q.current === y.SPEAKING && ((m = A.current) == null || m.cancel(), (k = j.current) == null || k.abort());
    try {
      d(y.LISTENING), z(!0);
      try {
        const u = await navigator.mediaDevices.getUserMedia({
          audio: $ ? { deviceId: { exact: $ } } : !0,
          video: !1
        });
        ie.current = u;
        const f = new AudioContext();
        se.current = f;
        const S = f.createAnalyser();
        S.fftSize = 256, f.createMediaStreamSource(u).connect(S), C(S);
      } catch (u) {
        console.warn("[TZVoiceChat] waveform analyser unavailable:", u);
      }
      W.current = await Te({
        onSpeechStart: () => {
          var u, f;
          t === "webspeech" && q.current === y.SPEAKING || (q.current === y.SPEAKING && ((u = A.current) == null || u.cancel(), (f = j.current) == null || f.abort()), d(y.LISTENING));
        },
        onSpeechEnd: (u) => {
          var f;
          t === "webspeech" && q.current === y.SPEAKING || (d(y.TRANSCRIBING), (f = Q.current) == null || f.postMessage({ type: "transcribe", audio: u }, [u.buffer]));
        },
        onError: (u) => {
          M(u), d(y.IDLE);
        },
        deviceId: $ || void 0
      });
    } catch (u) {
      console.error("[TZVoiceChat] startListening failed:", u), M("Microphone access failed. Allow audio permissions and refresh."), d(y.IDLE), z(!1);
    }
  }
  function be() {
    var m, k, u, f, S;
    z(!1), (m = W.current) == null || m.destroy(), W.current = null, (k = ie.current) == null || k.getTracks().forEach((B) => B.stop()), ie.current = null, (u = se.current) == null || u.close(), se.current = null, C(null), (f = A.current) == null || f.cancel(), (S = j.current) == null || S.abort(), d(y.IDLE);
  }
  function ye(m) {
    var S;
    if (!(m != null && m.trim())) return;
    d(y.SPEAKING);
    const k = he(), u = k.write(m), f = k.flush();
    [...u, ...f ? [f] : []].forEach((B) => {
      var O;
      return (O = A.current) == null ? void 0 : O.enqueue(B);
    }), (S = A.current) == null || S.finished().then(() => {
      d(K.current ? y.LISTENING : y.IDLE);
    });
  }
  return {
    /** Current pipeline state: 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' */
    status: b,
    /** True while models (Whisper + TTS) are still loading. */
    loading: R,
    /** Per-model load progress: { whisper: 0–1, kokoro: 0–1 } */
    progress: x,
    /** Last error string, or null. Cleared on startListening(). */
    error: D,
    /** Completed conversation turns: [{ role, content, time }] */
    transcript: ee,
    /** Partial assistant response being streamed, or null. */
    streamingMessage: G,
    /** Whether the microphone is currently open. */
    micEnabled: w,
    /** Open the microphone and start the VAD → STT → AI → TTS pipeline. */
    startListening: we,
    /** Close the microphone and cancel any in-progress pipeline. */
    stopListening: be,
    /** Directly synthesise and play text via the configured TTS provider. */
    speak: ye,
    /** AnalyserNode for real-time waveform rendering, or null when mic is off. */
    liveAnalyser: ae,
    /** Available audio input devices (updated on permission grant). */
    devices: te,
    /** Currently selected device ID ('': system default). */
    selectedMicId: $,
    /** Select an audio input device by its deviceId. */
    setSelectedMicId: ne
  };
}
function me(e) {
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
  let a;
  switch (r) {
    case e:
      a = ((s - t) / i + (s < t ? 6 : 0)) / 6;
      break;
    case s:
      a = ((t - e) / i + 2) / 6;
      break;
    default:
      a = ((e - s) / i + 4) / 6;
  }
  return [a * 360, g * 100, o * 100];
}
function Me(e, s, t) {
  s /= 100, t /= 100;
  const r = (i) => (i + e / 30) % 12, n = s * Math.min(t, 1 - t), o = (i) => t - n * Math.max(-1, Math.min(r(i) - 3, Math.min(9 - r(i), 1)));
  return [Math.round(o(0) * 255), Math.round(o(8) * 255), Math.round(o(4) * 255)];
}
function E(e, s) {
  const [t, r, n] = me(e), [o, i, g] = _e(t, r, n), [a, h, p] = Me(o, i, Math.max(0, Math.min(100, g + s)));
  return `rgb(${a}, ${h}, ${p})`;
}
function N(e, s) {
  const [t, r, n] = me(e);
  return `rgba(${t}, ${r}, ${n}, ${s})`;
}
function H(e, s) {
  return e.replace("rgb(", "rgba(").replace(")", `, ${s})`);
}
const X = 10;
function Ee({ analyser: e }) {
  const s = _(null), t = _(null);
  return U(() => {
    if (cancelAnimationFrame(t.current), !e) return;
    const r = s.current;
    if (!r) return;
    const n = r.getContext("2d"), o = e.frequencyBinCount, i = new Uint8Array(o), g = Math.max(1, Math.floor(o / X)), a = getComputedStyle(r), h = +a.getPropertyValue("--bar-hue"), p = +a.getPropertyValue("--bar-hue-range"), c = +a.getPropertyValue("--bar-sat"), l = +a.getPropertyValue("--bar-lit"), b = +a.getPropertyValue("--bar-lit-range"), d = () => {
      t.current = requestAnimationFrame(d), e.getByteFrequencyData(i);
      const R = r.width, I = r.height;
      n.clearRect(0, 0, R, I);
      const x = (R - (X - 1) * 2) / X;
      for (let T = 0; T < X; T++) {
        const D = i[T * g] / 255, M = Math.max(3, D * I * 0.88);
        n.fillStyle = `hsl(${h + D * p}, ${c}%, ${l + D * b}%)`, n.beginPath(), n.roundRect(T * (x + 2), (I - M) / 2, x, M, [2]), n.fill();
      }
    };
    return d(), () => cancelAnimationFrame(t.current);
  }, [e]), /* @__PURE__ */ v("canvas", { ref: s, width: 55, height: 35, className: "ai-btn__canvas" });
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
  // ── Theming ────────────────────────────────────────────────
  accentColor: a = "#f97316",
  uiColor: h = "#64748b",
  size: p = 70,
  barHue: c = 25,
  barHueRange: l = 20,
  barSat: b = 88,
  barLit: d = 65,
  barLitRange: R = 20
}) {
  var F;
  const [I, x] = L(!1), T = _(null);
  U(() => {
    if (!I) return;
    function w(z) {
      var $;
      ($ = T.current) != null && $.contains(z.target) || x(!1);
    }
    return document.addEventListener("pointerdown", w), () => document.removeEventListener("pointerdown", w);
  }, [I]);
  function D(w) {
    g == null || g(w), x(!1);
  }
  const M = ke(() => {
    const w = E(a, -8), z = E(a, -15), $ = E(a, -22), ne = E(a, -30), te = E(a, -42), re = E(a, 8), ae = E(a, 20), C = E(a, 30), q = E(h, -22), K = E(h, -30), A = E(h, 18), W = E(h, 37);
    return {
      "--tz-size": `${p}px`,
      // Accent shades
      "--tz-a": a,
      "--tz-a-d8": w,
      "--tz-a-d15": z,
      "--tz-a-d22": $,
      "--tz-a-d30": ne,
      "--tz-a-d42": te,
      "--tz-a-l8": re,
      "--tz-a-l20": ae,
      "--tz-a-l30": C,
      // Accent + alpha
      "--tz-a-25": N(a, 0.25),
      "--tz-a-28": N(a, 0.28),
      "--tz-a-30": N(a, 0.3),
      "--tz-a-32": N(a, 0.32),
      "--tz-a-34": N(a, 0.34),
      "--tz-a-35": N(a, 0.35),
      "--tz-a-38": N(a, 0.38),
      "--tz-a-45": N(a, 0.45),
      "--tz-a-50": N(a, 0.5),
      "--tz-a-55": N(a, 0.55),
      "--tz-a-60": N(a, 0.6),
      "--tz-a-65": N(a, 0.65),
      "--tz-a-68": N(a, 0.68),
      // UI shades
      "--tz-u": h,
      "--tz-u-d22": q,
      "--tz-u-d30": K,
      "--tz-u-l18": A,
      "--tz-u-l37": W,
      // UI + alpha
      "--tz-u-30": N(h, 0.3),
      "--tz-u-55": N(h, 0.55),
      "--tz-u-d30-a85": H(K, 0.85),
      "--tz-u-l18-a18": H(A, 0.18),
      "--tz-u-l18-a20": H(A, 0.2),
      "--tz-u-l18-a32": H(A, 0.32),
      "--tz-u-d22-a90": H(q, 0.9),
      // Waveform bar colors (cascade to canvas via getComputedStyle)
      "--bar-hue": c,
      "--bar-hue-range": l,
      "--bar-sat": b,
      "--bar-lit": d,
      "--bar-lit-range": R
    };
  }, [a, h, p, c, l, b, d, R]), ee = ((F = o.find((w) => w.deviceId === i)) == null ? void 0 : F.label) || (i ? `Mic ${i.slice(0, 6)}…` : "Default mic"), Z = s ? e : "off";
  let G;
  return !s || e === "idle" ? G = /* @__PURE__ */ v("svg", { className: "ai-btn__mic", viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true", children: /* @__PURE__ */ v("path", { d: "M12 1a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4zm6 10a1 1 0 0 1 2 0 8 8 0 0 1-7 7.94V21h2a1 1 0 0 1 0 2H9a1 1 0 0 1 0-2h2v-2.06A8 8 0 0 1 4 11a1 1 0 0 1 2 0 6 6 0 0 0 12 0z" }) }) : e === "listening" ? G = /* @__PURE__ */ v(Ee, { analyser: r }) : e === "transcribing" ? G = /* @__PURE__ */ v("div", { className: "ai-btn__bars ai-btn__bars--transcribing", children: Array.from({ length: 7 }, (w, z) => /* @__PURE__ */ v("span", { style: { animationDelay: `${z * 0.1}s` } }, z)) }) : e === "thinking" ? G = /* @__PURE__ */ V("div", { className: "ai-btn__dots", children: [
    /* @__PURE__ */ v("span", {}),
    /* @__PURE__ */ v("span", { style: { animationDelay: "0.18s" } }),
    /* @__PURE__ */ v("span", { style: { animationDelay: "0.36s" } })
  ] }) : e === "speaking" && (G = /* @__PURE__ */ v("div", { className: "ai-btn__bars ai-btn__bars--speaking", children: Array.from({ length: 7 }, (w, z) => /* @__PURE__ */ v("span", { style: { animationDelay: `${z * 0.11}s` } }, z)) })), /* @__PURE__ */ V("div", { className: "ai-btn-root", style: M, children: [
    /* @__PURE__ */ V("div", { className: `ai-btn-rings ai-btn-rings--${Z}`, "aria-hidden": "true", children: [
      /* @__PURE__ */ v("span", { className: "ai-ring ai-ring--1" }),
      /* @__PURE__ */ v("span", { className: "ai-ring ai-ring--2" })
    ] }),
    /* @__PURE__ */ V(
      "button",
      {
        className: `ai-btn ai-btn--${Z}`,
        disabled: t,
        onClick: n,
        "aria-label": s ? "Stop assistant" : "Start assistant",
        "aria-pressed": s,
        children: [
          G,
          s && /* @__PURE__ */ v("span", { className: "ai-btn__hover-stop", "aria-hidden": "true", children: "■" })
        ]
      }
    ),
    /* @__PURE__ */ V("div", { className: `ai-mic-sel${I ? " open" : ""}`, ref: T, children: [
      /* @__PURE__ */ V(
        "button",
        {
          className: "ai-mic-sel__trigger",
          onClick: () => x((w) => !w),
          title: "Change microphone",
          "aria-label": "Change microphone",
          "aria-expanded": I,
          children: [
            /* @__PURE__ */ V("svg", { width: "11", height: "11", viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true", children: [
              /* @__PURE__ */ v("path", { d: "M12 1a4 4 0 0 1 4 4v6a4 4 0 0 1-8 0V5a4 4 0 0 1 4-4z" }),
              /* @__PURE__ */ v("path", { d: "M5 11a1 1 0 0 0-2 0 9 9 0 0 0 8 8.94V22H9a1 1 0 0 0 0 2h6a1 1 0 0 0 0-2h-2v-2.06A9 9 0 0 0 21 11a1 1 0 0 0-2 0 7 7 0 0 1-14 0z" })
            ] }),
            /* @__PURE__ */ v("span", { className: "ai-mic-sel__label", children: ee }),
            /* @__PURE__ */ v(
              "svg",
              {
                className: `ai-mic-sel__caret${I ? " open" : ""}`,
                width: "9",
                height: "9",
                viewBox: "0 0 24 24",
                fill: "currentColor",
                "aria-hidden": "true",
                children: /* @__PURE__ */ v("path", { d: "M12 16L4 8h16l-8 8z" })
              }
            )
          ]
        }
      ),
      I && /* @__PURE__ */ V("ul", { className: "ai-mic-sel__menu", role: "listbox", "aria-label": "Select microphone", children: [
        /* @__PURE__ */ v(
          "li",
          {
            role: "option",
            className: `ai-mic-sel__option${i === "" ? " selected" : ""}`,
            onClick: () => D(""),
            "aria-selected": i === "",
            children: "Default microphone"
          }
        ),
        o.map((w) => /* @__PURE__ */ v(
          "li",
          {
            role: "option",
            className: `ai-mic-sel__option${i === w.deviceId ? " selected" : ""}`,
            onClick: () => D(w.deviceId),
            "aria-selected": i === w.deviceId,
            children: w.label || `Microphone ${w.deviceId.slice(0, 8)}`
          },
          w.deviceId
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
