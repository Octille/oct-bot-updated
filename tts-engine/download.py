"""Downloads the Piper voices in voices.json into /voices (the tts-voices volume), once (docs/TTS.md, "Voices").

Runs as its own short-lived container on every deploy (docker-compose.yml, tts-voices), because the speech
engine itself has no internet access. Files come from rhasspy/piper-voices at the pinned revision and are
checked against their md5; a file is written under a temporary name and renamed when complete, so the
engine never loads half a voice. Voices no longer in voices.json are removed. Skips a voice when the disk
would drop under MIN_FREE_BYTES, and always exits 0: a failed download must not stop TTS (the engine falls
back to the default voice).
"""

import hashlib
import json
import os
import shutil
import sys
import urllib.request

DEST = os.environ.get("VOICE_DIR", "/voices")
CATALOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "voices.json")
MIN_FREE_BYTES = 2 * 1024**3
BASE = "https://huggingface.co/rhasspy/piper-voices/resolve"


def md5_of(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def have(path, md5):
    """Already downloaded and checked (the .md5 marker is written after the check)."""
    try:
        with open(path + ".md5", encoding="ascii") as f:
            return f.read().strip() == md5 and os.path.exists(path)
    except OSError:
        return False


def fetch(revision, entry, path):
    free = shutil.disk_usage(DEST).free
    if free - entry["bytes"] < MIN_FREE_BYTES:
        print(f"skipped {os.path.basename(path)}: only {free / 1024**3:.1f} GB free", flush=True)
        return False
    part = path + ".part"
    with urllib.request.urlopen(f"{BASE}/{revision}/{entry['path']}", timeout=60) as res, open(part, "wb") as out:
        shutil.copyfileobj(res, out, 1 << 20)
    if md5_of(part) != entry["md5"]:
        os.remove(part)
        print(f"skipped {os.path.basename(path)}: checksum mismatch", flush=True)
        return False
    os.chmod(part, 0o644)
    os.replace(part, path)
    with open(path + ".md5", "w", encoding="ascii") as f:
        f.write(entry["md5"])
    return True


def main():
    with open(CATALOG, encoding="utf-8") as f:
        catalog = json.load(f)
    os.makedirs(DEST, exist_ok=True)
    wanted = set()
    got = kept = failed = 0
    for key, voice in catalog["voices"].items():
        # Baked into the image, or an eSpeak voice (no file)
        if voice.get("baked") or "file" not in voice:
            continue
        for kind, suffix in (("config", ".onnx.json"), ("model", ".onnx")):
            name = voice["file"] + suffix
            path = os.path.join(DEST, name)
            wanted.update({name, name + ".md5"})
            if have(path, voice[kind]["md5"]):
                kept += 1
                continue
            try:
                if fetch(catalog["revision"], voice[kind], path):
                    got += 1
                else:
                    failed += 1
            except Exception as err:  # noqa: BLE001 - one voice failing never stops the rest
                failed += 1
                print(f"failed {name} ({key}): {type(err).__name__}", flush=True)
    for name in os.listdir(DEST):
        if name not in wanted:
            os.remove(os.path.join(DEST, name))
    free = shutil.disk_usage(DEST).free / 1024**3
    print(f"voices: {got} files downloaded, {kept} already here, {failed} failed; {free:.1f} GB free", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as err:  # noqa: BLE001
        print(f"voice download stopped: {type(err).__name__}: {err}", file=sys.stderr, flush=True)
    sys.exit(0)
