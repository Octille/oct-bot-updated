"""OctBot's text-to-speech server (docs/TTS.md): POST /synthesize {"text", "voice"} -> WAV.

Two kinds of voices, picked by the request's `voice` key (src/content/ttsVoices.ts, voices.json):
- eSpeak NG (GPL-3.0, run as a separate program): the classic robotic voices, in many languages. Always on.
- A neural model: Piper (natural voices, loaded on demand) or, with TTS_ENGINE=kokoro, Kokoro-82M.
TTS_ENGINE picks the default: "google_translate" (Google Translate's voices: the bot fetches them, this
container only levels them through /level, so it stays offline), "espeak" (the robot voice), "piper"
(Cori) or "kokoro". The x-tts-voice header says which voice was used (the default when the one
asked for isn't available).

Text is only held while it's turned into speech: nothing is stored, and nothing about a request is
logged (errors log their type, never the text). The WAV is speech only: the bot adds the silence
around it (src/tts/engine.ts).
"""

import io
import json
import os
import subprocess
import sys
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import onnxruntime

# No usage telemetry from onnxruntime (the container has no internet access anyway: docker-compose.yml)
onnxruntime.disable_telemetry_events()

ENGINE = os.environ.get("TTS_ENGINE", "espeak")
MAX_CHARS = 400
MAX_BODY = 4096
# Pause between sentences within one request (Piper; Kokoro adds its own)
SENTENCE_PAUSE = 0.25
# Loudness: speech comes out around -22 dBFS RMS with full-scale peaks, much quieter than music (around
# -10), so voice chat could barely hear it. Speech is raised to TARGET_RMS_DB and its peaks are held
# under CEILING by a smooth look-ahead limiter (no clicks or hard clipping).
TARGET_RMS_DB = -8.0
MAX_GAIN_DB = 18.0
CEILING = 0.97
LIMITER_SECONDS = 0.005
# The server's reading speed (/settings): eSpeak's words a minute times this, Piper's phoneme length, Kokoro's speed
SPEED = {
    "slow": {"espeak": 0.75, "piper": 1.35, "kokoro": 0.8},
    "normal": {"espeak": 1.0, "piper": None, "kokoro": 1.0},
    "fast": {"espeak": 1.3, "piper": 0.8, "kokoro": 1.25},
}


# Memory budget for the Piper engine (loaded voices are unloaded beyond it); docker-compose.yml caps the container higher
MAX_RSS_MB = int(os.environ.get("MAX_RSS_MB", "400"))


def rss_mb():
    """This process's resident memory in MB (Linux)."""
    try:
        with open("/proc/self/statm", encoding="ascii") as f:
            return int(f.read().split()[1]) * os.sysconf("SC_PAGE_SIZE") / 1024**2
    except (OSError, ValueError):
        return 0


def session(path):
    """An onnxruntime session using as many threads as the CPUs the container is given (THREADS): more only fights the CPU cap."""
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = int(os.environ.get("THREADS", "1"))
    options.inter_op_num_threads = 1
    # Without onnxruntime's memory arena, a loaded voice takes far less memory, and unloading one gives it
    # back (ARENA=1 turns it on again)
    options.enable_cpu_mem_arena = os.environ.get("ARENA", "0") == "1"
    return onnxruntime.InferenceSession(path, options, providers=["CPUExecutionProvider"])


def load_catalog():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "voices.json"), encoding="utf-8") as f:
        return json.load(f)


class EspeakEngine:
    """eSpeak NG voices: a voice (language, optionally +variant), words a minute and pitch from voices.json.
    Runs espeak-ng once per request; the text goes in on stdin, never on the command line."""

    def __init__(self):
        self.VOICES = {k: v["espeak"] for k, v in load_catalog()["voices"].items() if "espeak" in v}
        self.DEFAULT = "robot"

    def available(self, key):
        return key in self.VOICES

    def speak(self, text, key, timing, speed="normal"):
        v = self.VOICES[key]
        wpm = round(v.get("speed", 160) * SPEED[speed]["espeak"])
        cmd = ["espeak-ng", "--stdout", "--stdin", "-b", "1", "-v", v["voice"], "-s", str(wpm), "-p", str(v.get("pitch", 50))]
        t = time.perf_counter()
        out = subprocess.run(cmd, input=text.encode("utf-8"), capture_output=True, timeout=20, check=True, env={"PATH": os.environ.get("PATH", ""), "HOME": "/tmp"}).stdout
        timing["model"] = time.perf_counter() - t
        rate, pcm = read_wav(out)
        return pcm, rate, key

    def warm_up(self):
        wav_bytes("Ready.", self.DEFAULT)


def read_wav(data):
    """Rate and samples (-1..1) of 16-bit mono WAV bytes; tolerates the unknown sizes espeak-ng writes to a pipe."""
    rate, at = 22050, 12
    while at + 8 <= len(data):
        cid, size = data[at : at + 4], int.from_bytes(data[at + 4 : at + 8], "little")
        if cid == b"fmt ":
            rate = int.from_bytes(data[at + 12 : at + 16], "little")
        elif cid == b"data":
            body = data[at + 8 :]
            body = body[: len(body) // 2 * 2]
            return rate, np.frombuffer(body, dtype="<i2").astype(np.float32) / 32768
        at += 8 + size
    raise ValueError("no audio")


class KokoroEngine:
    VOICES = {"female": "af_heart", "male": "am_michael", "british": "bf_emma"}
    DEFAULT = "british"

    def __init__(self):
        from kokoro_onnx import Kokoro

        self.kokoro = Kokoro.from_session(session(os.environ.get("MODEL", "/models/kokoro.onnx")), os.environ.get("VOICES", "/models/voices.bin"))

    def speak(self, text, key, timing, speed="normal"):
        """Samples, rate and the voice key used: Kokoro only has the three English voices; others get the default."""
        key = key if key in self.VOICES else self.DEFAULT
        voice = self.VOICES[key]
        # British voices (b…) get British pronunciation
        lang = "en-gb" if voice.startswith("b") else "en-us"
        t = time.perf_counter()
        phonemes = self.kokoro.tokenizer.phonemize(text, lang)
        timing["phonemize"] = time.perf_counter() - t
        t = time.perf_counter()
        samples, rate = self.kokoro.create(phonemes, voice=voice, is_phonemes=True, speed=SPEED[speed]["kokoro"])
        timing["model"] = time.perf_counter() - t
        return samples, rate, key

    def available(self, key):
        return key in self.VOICES

    def warm_up(self):
        for key in self.VOICES:
            wav_bytes("Ready.", key)


class PiperEngine:
    """The voices in voices.json, loaded on demand (voicecache.py). Baked voices are in the image; the rest
    are downloaded into /voices (download.py). A voice that isn't there (yet) falls back to the default."""

    def __init__(self, pin_default):
        from voicecache import VoiceCache

        catalog = load_catalog()
        self.catalog = {k: v for k, v in catalog["voices"].items() if "file" in v}
        self.DEFAULT = catalog["default"]
        self.VOICES = self.catalog
        # The default (Cori) stays loaded only when it's the engine's default (TTS_ENGINE=piper)
        self.cache = VoiceCache(self._load, limit=int(os.environ.get("MAX_VOICES", "2")), idle_seconds=int(os.environ.get("VOICE_IDLE_SECONDS", "1800")), pinned={self.DEFAULT} if pin_default else set())

    def _path(self, key):
        entry = self.catalog[key]
        folder = os.environ.get("PIPER_VOICES", "/piper") if entry.get("baked") else os.environ.get("VOICE_DIR", "/voices")
        return os.path.join(folder, entry["file"])

    def _load(self, key):
        from piper import PiperConfig, PiperVoice
        from piper.config import SynthesisConfig

        path = self._path(key)
        with open(f"{path}.onnx.json", encoding="utf-8") as f:
            config = PiperConfig.from_dict(json.load(f))
        speaker = self.catalog[key].get("speaker")
        syn = SynthesisConfig(speaker_id=config.speaker_id_map[speaker]) if speaker else None
        return PiperVoice(config=config, session=session(f"{path}.onnx")), syn

    def available(self, key):
        return key in self.catalog and os.path.exists(f"{self._path(key)}.onnx")

    def speak(self, text, key, timing, speed="normal"):
        """Samples, rate and the voice key used. Called under the synthesis lock."""
        key = key if self.available(key) else self.DEFAULT
        t = time.perf_counter()
        voice, syn = self.cache.get(key)
        # Over the memory budget: unload the least recently used other voices
        while rss_mb() > MAX_RSS_MB and self.cache.shrink(keep=key):
            pass
        timing["load"] = time.perf_counter() - t
        t = time.perf_counter()
        if speed != "normal":
            from piper.config import SynthesisConfig

            syn = SynthesisConfig(speaker_id=syn.speaker_id if syn else None, length_scale=SPEED[speed]["piper"])
        chunks = list(voice.synthesize(text, syn))  # one per sentence; phonemizing is part of it
        timing["model"] = time.perf_counter() - t
        rate = chunks[0].sample_rate
        pause = np.zeros(int(rate * SENTENCE_PAUSE), dtype=np.float32)
        parts = []
        for chunk in chunks:
            parts += [chunk.audio_float_array.astype(np.float32), pause]
        return np.concatenate(parts[:-1]), rate, key

    def warm_up(self):
        # Only the default: the others load when first used (and stay while used)
        wav_bytes("Ready.", self.DEFAULT)

    def sweep(self):
        with lock:
            self.cache.sweep()


def running_min(a, k):
    """The minimum of every window of k samples, in O(n) (van Herk / Gil-Werman)."""
    n = a.size - k + 1
    blocks = np.pad(a, (0, -(-a.size // k) * k - a.size), constant_values=np.inf).reshape(-1, k)
    ahead = np.minimum.accumulate(blocks, axis=1).ravel()
    behind = np.minimum.accumulate(blocks[:, ::-1], axis=1)[:, ::-1].ravel()
    return np.minimum(behind[:n], ahead[k - 1 : k - 1 + n])


def louder(samples, rate):
    """Raise speech to TARGET_RMS_DB, with a look-ahead limiter keeping peaks under CEILING."""
    x = np.asarray(samples, dtype=np.float32)
    voiced = x[np.abs(x) > 0.01]
    if voiced.size == 0:
        return x
    rms = float(np.sqrt(np.mean(voiced ** 2)))
    x = x * np.float32(min(10 ** (MAX_GAIN_DB / 20), 10 ** (TARGET_RMS_DB / 20) / max(rms, 1e-6)))
    need = np.minimum(np.float32(1.0), np.float32(CEILING) / np.maximum(np.abs(x), np.float32(1e-9)))
    if need.min() >= 1.0:
        return x
    # The gain each sample needs to stay under the ceiling; the minimum over 2 windows, then averaged over
    # one, is never above what any nearby sample needs, and changes smoothly (no distortion)
    w = max(1, int(rate * LIMITER_SECONDS))
    floor = running_min(np.pad(need, (w, w), mode="edge"), 2 * w + 1)
    sums = np.cumsum(np.pad(floor, (w // 2 + 1, w - 1 - w // 2), mode="edge"), dtype=np.float64)
    smooth = ((sums[w:] - sums[:-w]) / w).astype(np.float32)
    return np.clip(x * smooth[: x.size], -CEILING, CEILING)


class Engines:
    """Sends each request to the engine that has its voice; TTS_ENGINE's default for unknown voices."""

    def __init__(self):
        self.espeak = EspeakEngine()
        self.model = KokoroEngine() if ENGINE == "kokoro" else PiperEngine(pin_default=ENGINE == "piper")
        self.DEFAULT = "gt-en-us" if ENGINE == "google_translate" else self.espeak.DEFAULT if ENGINE == "espeak" else self.model.DEFAULT
        # What this container speaks when asked for a voice it doesn't have (Google voices are the bot's)
        self.local_default = self.DEFAULT if self.owner(self.DEFAULT) else self.model.DEFAULT if isinstance(self.model, PiperEngine) else self.espeak.DEFAULT

    def owner(self, key):
        if self.espeak.available(key):
            return self.espeak
        if self.model.available(key):
            return self.model
        return None

    def speak(self, text, key, timing, speed="normal"):
        return (self.owner(key) or self.owner(self.local_default)).speak(text, key if self.owner(key) else self.local_default, timing, speed)

    def available(self):
        return [k for k in [*self.espeak.VOICES, *self.model.VOICES] if self.owner(k)]

    def loaded(self):
        return self.model.cache.loaded() if isinstance(self.model, PiperEngine) else list(self.model.VOICES)

    def warm_up(self):
        self.owner(self.local_default).warm_up()

    def sweep(self):
        if isinstance(self.model, PiperEngine):
            self.model.sweep()


engine = Engines()
# One synthesis at a time: onnxruntime already uses every core it's given
lock = threading.Lock()


MAX_AUDIO = 2 * 1024 * 1024


def level_mp3(mp3):
    """MP3 (Google Translate's voices, fetched by the bot) as WAV at the same loudness as our own voices."""
    import miniaudio

    timing = {}
    t = time.perf_counter()
    decoded = miniaudio.decode(mp3, output_format=miniaudio.SampleFormat.FLOAT32, nchannels=1, sample_rate=24000)
    samples = np.frombuffer(decoded.samples, dtype=np.float32)
    timing["decode"] = time.perf_counter() - t
    t = time.perf_counter()
    level = louder(samples, 24000)
    timing["level"] = time.perf_counter() - t
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(24000)
        wav.writeframes((np.clip(level, -1.0, 1.0) * 32767).astype("<i2").tobytes())
    return out.getvalue(), " ".join(f"{k} {1000 * v:.0f}" for k, v in timing.items())


def wav_bytes(text, key, speed="normal"):
    """The WAV, and how long each stage took (the x-tts-timing header: durations only)."""
    timing = {}
    with lock:
        samples, rate, used = engine.speak(text, key, timing, speed if speed in SPEED else "normal")
    t = time.perf_counter()
    level = louder(samples, rate)
    timing["level"] = time.perf_counter() - t
    t = time.perf_counter()
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes((np.clip(level, -1.0, 1.0) * 32767).astype("<i2").tobytes())
    timing["encode"] = time.perf_counter() - t
    return out.getvalue(), " ".join(f"{k} {1000 * v:.0f}" for k, v in timing.items()), used


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002 - no request log
        pass

    def send(self, status, body=b"", content_type="text/plain", headers=None):
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.send(200, b"ok")
        elif self.path == "/voices":
            # Which voices can be used now (downloaded), and which are loaded: keys only
            with lock:
                body = {"default": engine.DEFAULT, "available": engine.available(), "loaded": engine.loaded()}
            self.send(200, json.dumps(body).encode(), "application/json")
        else:
            self.send(404)

    def do_POST(self):
        if self.path == "/level":
            try:
                length = int(self.headers.get("content-length") or 0)
                if length <= 0 or length > MAX_AUDIO:
                    self.send(413)
                    return
                wav, timing = level_mp3(self.rfile.read(length))
                self.send(200, wav, "audio/wav", {"x-tts-timing": f"level {timing}"})
            except Exception as err:  # noqa: BLE001 - the audio is never logged either
                sys.stderr.write(f"level failed: {type(err).__name__}\n")
                self.send(500)
            return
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
            wav, timing, used = wav_bytes(text, str(data.get("voice")), str(data.get("speed") or "normal"))
            kind = "espeak" if engine.espeak.available(used) else ENGINE if ENGINE == "kokoro" else "piper"
            self.send(200, wav, "audio/wav", {"x-tts-timing": f"{kind} {timing}", "x-tts-voice": used})
        except Exception as err:  # never log the text
            sys.stderr.write(f"synthesis failed: {type(err).__name__}\n")
            self.send(500)


if __name__ == "__main__":
    # The first synthesis is slow (onnxruntime sets itself up), so it happens now, not on someone's message
    engine.warm_up()

    # Piper voices unused for VOICE_IDLE_SECONDS are unloaded (checked every minute)
    def sweeper():
        while True:
            time.sleep(60)
            engine.sweep()

    threading.Thread(target=sweeper, daemon=True).start()
    print(f"{ENGINE}: ready, listening on :5000", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 5000), Handler).serve_forever()
