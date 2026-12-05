// The larger model: the light one misread Swedish as Italian, confidently (about 85 MB more, ~1.6 ms a message)
import { detectAll } from 'tinyld/heavy';
import { findVoice, TTS_LANGUAGES, usable, voiceFor, voiceInLanguage, type TtsLanguage, type TtsVoice } from '../content/ttsVoices';

/**
 * Which voice reads a message (docs/TTS.md, "Voices"): the member's own, else the server's default,
 * else the built-in default. With "match my message's language" on, a message clearly in another
 * language we have a voice for (at least MIN_WORDS words, the detector confident) is read in that
 * language: the server default if it speaks it, else a voice of the same kind (robot or natural) and,
 * for natural voices, gender. Detection runs here, on text that's discarded straight after; nothing is logged.
 */

export const MIN_WORDS = 4;
export const MIN_CONFIDENCE = 0.5;

/** Words, counting each Chinese or Japanese character as one (they don't use spaces), with vowel signs in their word. */
export function wordCount(text: string): number {
  return (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{M}]+/gu) ?? []).length;
}

/** The language of the text, when the detector is confident and it's one we have voices for. */
export function detectLanguage(text: string): TtsLanguage | null {
  if (wordCount(text) < MIN_WORDS) return null;
  const best = detectAll(text)[0];
  if (!best || best.accuracy < MIN_CONFIDENCE || !(best.lang in TTS_LANGUAGES)) return null;
  return best.lang as TtsLanguage;
}

export interface VoiceChoice {
  /** The member's saved voice key. */
  user: string | null;
  /** The server's default voice key. */
  server: string | null;
  matchLanguage: boolean;
}

export function chooseVoice(text: string, c: VoiceChoice): TtsVoice {
  const base = usable(findVoice(c.user)) ?? voiceFor(c.server);
  if (!c.matchLanguage) return base;
  const lang = detectLanguage(text);
  if (!lang || lang === base.language) return base;
  const server = usable(findVoice(c.server));
  if (server?.language === lang) return server;
  return voiceInLanguage(lang, base);
}
