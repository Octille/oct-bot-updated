"""OctBot's text-to-speech server (docs/TTS.md): POST /synthesize {"text", "voice"} -> WAV.

Kokoro-82M (Apache 2.0) through kokoro-onnx. Text is only held while it's turned into speech:
nothing is stored, and nothing about a request is logged (errors log their type, never the text).
"""

import io
import json
import os
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import onnxruntime
from kokoro_onnx import Kokoro

# No usage telemetry from onnxruntime (the container has no internet access anyway: docker-compose.yml)
onnxruntime.disable_telemetry_events()

MODEL = os.environ.get("MODEL", "/models/kokoro.onnx")
VOICES_FILE = os.environ.get("VOICES", "/models/voices.bin")
# Voice id -> language for the phonemizer (British voices start with "b")
DEFAULT_VOICE = os.environ.get("DEFAULT_VOICE", "af_heart")
MAX_CHARS = 400
MAX_BODY = 4096
# Silence around each clip: Discord drops the first moment of audio after silence (the first word
# got cut), and a short tail keeps the last word from being clipped too
LEAD_SECONDS = 0.35
TAIL_SECONDS = 0.25

# As many threads as the CPUs the container is given (THREADS): more than that only fights the CPU cap
options = onnxruntime.SessionOptions()
options.intra_op_num_threads = int(os.environ.get("THREADS", "1"))
options.inter_op_num_threads = 1
kokoro = Kokoro.from_session(onnxruntime.InferenceSession(MODEL, options, providers=["CPUExecutionProvider"]), VOICES_FILE)
VOICES = set(kokoro.get_voices())
# One synthesis at a time per process: onnxruntime already uses every core it's given
lock = threading.Lock()


def wav_bytes(text, voice):
    lang = "en-gb" if voice.startswith("b") else "en-us"
    with lock:
        samples, rate = kokoro.create(text, voice=voice, speed=1.0, lang=lang)
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    lead = b"\x00\x00" * int(rate * LEAD_SECONDS)
    tail = b"\x00\x00" * int(rate * TAIL_SECONDS)
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(lead + pcm + tail)
    return out.getvalue()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002 - no request log
        pass

    def send(self, status, body=b"", content_type="text/plain"):
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.send(200, b"ok")
        else:
            self.send(404)

    def do_POST(self):
        if self.path != "/synthesize":
            self.send(404)
            return
        try:
            length = int(self.headers.get("content-length") or 0)
            if length <= 0 or length > MAX_BODY:
                self.send(413)
                return
            data = json.loads(self.rfile.read(length))
            text = str(data.get("text") or "").strip()[:MAX_CHARS]
            if not text:
                self.send(400)
                return
            voice = str(data.get("voice"))
            self.send(200, wav_bytes(text, voice if voice in VOICES else DEFAULT_VOICE), "audio/wav")
        except Exception as err:  # never log the text
            sys.stderr.write(f"synthesis failed: {type(err).__name__}\n")
            self.send(500)


if __name__ == "__main__":
    print(f"kokoro: {len(VOICES)} voices, listening on :5000", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 5000), Handler).serve_forever()
