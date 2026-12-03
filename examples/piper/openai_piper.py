"""OpenAI-compatible text-to-speech server backed by Piper (https://github.com/OHF-Voice/piper1-gpl).

  POST /v1/audio/speech   {"model": "...", "input": "text", "voice": "...", "speed": 1.0}  ->  audio/wav
  GET  /v1/models         every voice Piper offers, and whether it is downloaded yet

`voice` (or, failing that, `model`) names a Piper voice such as en_US-lessac-high. Nothing is downloaded at
start: the first request for a voice downloads it from https://huggingface.co/rhasspy/piper-voices (a few
seconds for 60–140 MB), then it is kept in the voices directory and used from then on. A name that is not a
Piper voice (alloy, tts-1…) uses the default voice, PIPER_DEFAULT_VOICE. Audio is always WAV.

Piper is GPL-licensed. This file only talks to it through its Python API inside the container you build;
nothing of Piper is copied into this repository.
"""
import argparse, io, json, os, subprocess, sys, tempfile, threading, time, urllib.request, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from piper import PiperVoice, SynthesisConfig

VOICES_JSON = "https://huggingface.co/rhasspy/piper-voices/resolve/main/voices.json?download=true"


class Voices:
    """The Piper voice catalog, the voices on disk, and on-demand download + loading."""

    def __init__(self, vdir, default):
        self.vdir, self.default = Path(vdir), default
        self.vdir.mkdir(parents=True, exist_ok=True)
        self._catalog, self._catalog_at = None, 0.0
        self._locks, self._guard = {}, threading.Lock()
        self._loaded = {}

    def downloaded(self):
        return {p.stem for p in self.vdir.glob("*.onnx") if (self.vdir / f"{p.name}.json").exists()}

    def catalog(self):
        """voice name -> info; cached for an hour. Offline, falls back to the voices already on disk."""
        if self._catalog is None or time.time() - self._catalog_at > 3600:
            try:
                with urllib.request.urlopen(VOICES_JSON, timeout=30) as r:
                    self._catalog, self._catalog_at = json.load(r), time.time()
            except Exception as e:  # noqa: BLE001
                print(f"[voices] could not read the voice catalog: {e}", flush=True)
                if self._catalog is None:
                    return {n: {} for n in self.downloaded()}
        return self._catalog

    def _lock(self, name):
        with self._guard:
            return self._locks.setdefault(name, threading.Lock())

    def resolve(self, *candidates):
        """The first candidate that is a real Piper voice, else the default voice."""
        known = self.downloaded()
        for c in candidates:
            if c in known:
                return c
        catalog = None
        for c in candidates:
            if not c:
                continue
            catalog = catalog if catalog is not None else self.catalog()
            if c in catalog:
                return c
        return self.default

    def ensure(self, name):
        """Download the voice if needed (one download at a time per voice) and return the loaded model."""
        with self._lock(name):
            if name not in self.downloaded():
                print(f"[voices] downloading {name} …", flush=True)
                started = time.time()
                # Into a temp dir first, then moved in: a half-downloaded voice is never visible or loaded.
                with tempfile.TemporaryDirectory(dir=self.vdir) as tmp:
                    subprocess.run([sys.executable, "-m", "piper.download_voices", name, "--download-dir", tmp],
                                   check=True, capture_output=True)
                    os.replace(Path(tmp) / f"{name}.onnx.json", self.vdir / f"{name}.onnx.json")
                    os.replace(Path(tmp) / f"{name}.onnx", self.vdir / f"{name}.onnx")
                print(f"[voices] {name} ready in {time.time() - started:.1f}s", flush=True)
            if name not in self._loaded:
                self._loaded[name] = PiperVoice.load(str(self.vdir / f"{name}.onnx"))
            return self._loaded[name]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voices", default=os.environ.get("PIPER_VOICES_DIR", "/voices"))
    ap.add_argument("--default", default=os.environ.get("PIPER_DEFAULT_VOICE", "en_US-lessac-medium"))
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    args = ap.parse_args()

    voices = Voices(args.voices, args.default)
    synth_lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code, body, ctype="application/json"):
            if isinstance(body, (dict, list)):
                body = json.dumps(body).encode()
            elif isinstance(body, str):
                body = body.encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path.split("?")[0].rstrip("/") in ("/v1/models", "/v1/voices"):
                have = voices.downloaded()
                data = [{"id": n, "object": "model", "downloaded": n in have} for n in sorted(voices.catalog())]
                return self._send(200, {"object": "list", "data": data})
            self._send(404, {"error": {"message": "not found"}})

        def do_POST(self):
            if self.path.rstrip("/") != "/v1/audio/speech":
                return self._send(404, {"error": {"message": f"unknown route {self.path}"}})
            try:
                req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                text = str(req.get("input", "")).strip()
                if not text:
                    return self._send(400, {"error": {"message": "input is required"}})
                speed = float(req.get("speed") or 1.0)
                voice = voices.ensure(voices.resolve(req.get("voice"), req.get("model")))
                buf = io.BytesIO()
                with synth_lock, wave.open(buf, "wb") as wav:
                    voice.synthesize_wav(text, wav, syn_config=SynthesisConfig(length_scale=1.0 / max(speed, 0.1)))
                self._send(200, buf.getvalue(), "audio/wav")
            except Exception as e:  # noqa: BLE001
                print(f"[openai-piper] error: {e}", flush=True)
                self._send(500, {"error": {"message": str(e)}})

        def log_message(self, fmt, *a):
            print("[openai-piper]", fmt % a, flush=True)

    print(f"openai-piper on http://{args.host}:{args.port}/v1  (voices download on first use; "
          f"default voice: {args.default}; {len(voices.downloaded())} already on disk)", flush=True)
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
