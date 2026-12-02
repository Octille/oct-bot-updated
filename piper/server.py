"""OctBot's Piper server (docs/TTS.md): POST /synthesize {"text", "voice"} -> WAV.

Piper's own http_server keeps the last text it read (shown at /info) and can download voices on
request, so this minimal server is used instead. Text is only held while it's turned into speech:
nothing is stored, and nothing about a request is logged (errors log their type, never the text).
"""

import io
import json
import os
import sys
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import onnxruntime
from piper import PiperVoice

# No usage telemetry from onnxruntime (the container has no internet access anyway: docker-compose.yml)
onnxruntime.disable_telemetry_events()

VOICE_DIR = os.environ.get("VOICE_DIR", "/voices")
DEFAULT_VOICE = os.environ.get("DEFAULT_VOICE", "en_US-ljspeech-medium")
MAX_CHARS = 400
MAX_BODY = 4096
# Silence around each clip: Discord drops the first moment of audio after silence (the first word
# got cut), and a short tail keeps the last word from being clipped too
LEAD_SECONDS = 0.35
TAIL_SECONDS = 0.25

# Every voice baked into the image, loaded once at startup
VOICES = {
    name[: -len(".onnx")]: PiperVoice.load(os.path.join(VOICE_DIR, name))
    for name in sorted(os.listdir(VOICE_DIR))
    if name.endswith(".onnx")
}


def padded_wav(voice, text):
    raw = io.BytesIO()
    with wave.open(raw, "wb") as wav:
        voice.synthesize_wav(text, wav)
    raw.seek(0)
    with wave.open(raw, "rb") as wav:
        params = wav.getparams()
        frames = wav.readframes(wav.getnframes())
    frame_bytes = params.sampwidth * params.nchannels
    lead = b"\x00" * (int(params.framerate * LEAD_SECONDS) * frame_bytes)
    tail = b"\x00" * (int(params.framerate * TAIL_SECONDS) * frame_bytes)
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setparams(params)
        wav.writeframes(lead + frames + tail)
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
            voice = VOICES.get(str(data.get("voice"))) or VOICES[DEFAULT_VOICE]
            self.send(200, padded_wav(voice, text), "audio/wav")
        except Exception as err:  # never log the text
            sys.stderr.write(f"synthesis failed: {type(err).__name__}\n")
            self.send(500)


if __name__ == "__main__":
    print(f"piper: {len(VOICES)} voices ({', '.join(VOICES)}), listening on :5000", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 5000), Handler).serve_forever()
