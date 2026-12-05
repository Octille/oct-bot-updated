"""python -m unittest (in the tts-engine image): the voice cache's loading and unloading."""

import unittest

from voicecache import VoiceCache


class Clock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now


class VoiceCacheTest(unittest.TestCase):
    def setUp(self):
        self.loads = []
        self.unloads = 0
        self.clock = Clock()

        def after():
            self.unloads += 1

        self.cache = VoiceCache(lambda k: self.loads.append(k) or f"voice:{k}", limit=2, idle_seconds=60, pinned={"default"}, clock=self.clock, after_unload=after)

    def test_loads_once_and_reuses(self):
        self.assertEqual(self.cache.get("a"), "voice:a")
        self.cache.get("a")
        self.assertEqual(self.loads, ["a"])

    def test_least_recently_used_goes_first_and_pinned_stay(self):
        self.cache.get("default")
        self.cache.get("a")
        self.cache.get("b")
        self.cache.get("a")  # b is now the least recently used
        self.cache.get("c")
        self.assertEqual(sorted(self.cache.loaded()), ["a", "c", "default"])
        self.assertEqual(self.unloads, 1)
        self.cache.get("b")  # loaded again
        self.assertEqual(self.loads, ["default", "a", "b", "c", "b"])
        self.assertIn("default", self.cache.loaded())

    def test_idle_voices_are_unloaded_but_not_pinned_ones(self):
        self.cache.get("default")
        self.cache.get("a")
        self.clock.now = 30
        self.cache.get("b")
        self.clock.now = 70
        self.assertEqual(self.cache.sweep(), ["a"])
        self.assertEqual(sorted(self.cache.loaded()), ["b", "default"])
        self.clock.now = 1000
        self.assertEqual(self.cache.sweep(), ["b"])
        self.assertEqual(self.cache.loaded(), ["default"])
        self.assertEqual(self.cache.sweep(), [])

    def test_shrink_drops_the_oldest_but_never_the_one_in_use_or_pinned(self):
        self.cache.get("default")
        self.cache.get("a")
        self.cache.get("b")
        self.assertTrue(self.cache.shrink(keep="b"))
        self.assertEqual(sorted(self.cache.loaded()), ["b", "default"])
        self.assertFalse(self.cache.shrink(keep="b"))


if __name__ == "__main__":
    unittest.main()
