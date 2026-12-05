"""Loaded Piper voices (docs/TTS.md, "Voices"): loaded on demand, at most `limit` besides the pinned ones
(the least recently used goes first), and unloaded after `idle_seconds` unused. Pinned voices (the
default) are never unloaded. Not thread-safe: the server calls it under its synthesis lock.
"""

import ctypes
import gc
import time


def give_back_memory():
    """Python and onnxruntime keep freed memory; malloc_trim hands it back to the system (glibc only)."""
    gc.collect()
    try:
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except (OSError, AttributeError):
        pass


class VoiceCache:
    def __init__(self, load, limit, idle_seconds, pinned=(), clock=time.monotonic, after_unload=give_back_memory):
        self.load = load
        self.limit = limit
        self.idle_seconds = idle_seconds
        self.pinned = set(pinned)
        self.clock = clock
        self.after_unload = after_unload
        # key -> (voice, last used); insertion order is use order (oldest first)
        self.voices = {}

    def get(self, key):
        if key in self.voices:
            voice, _ = self.voices.pop(key)
        else:
            self._make_room()
            voice = self.load(key)
        self.voices[key] = (voice, self.clock())
        return voice

    def _make_room(self):
        unpinned = [k for k in self.voices if k not in self.pinned]
        if len(unpinned) < self.limit:
            return
        for key in unpinned[: len(unpinned) - self.limit + 1]:
            del self.voices[key]
        self.after_unload()

    def shrink(self, keep):
        """Unloads the least recently used voice other than `keep` and the pinned ones; False if there's none."""
        for key in self.voices:
            if key != keep and key not in self.pinned:
                del self.voices[key]
                self.after_unload()
                return True
        return False

    def sweep(self):
        """Unloads voices unused for idle_seconds; returns their keys."""
        now = self.clock()
        idle = [k for k, (_, at) in self.voices.items() if k not in self.pinned and now - at >= self.idle_seconds]
        for key in idle:
            del self.voices[key]
        if idle:
            self.after_unload()
        return idle

    def loaded(self):
        return list(self.voices)
