import { detectAll } from 'tinyld';
import { findVoice, TTS_LANGUAGES, TTS_VOICES, voiceFor, type TtsLanguage, type TtsVoice } from '../content/ttsVoices';

/**
 * Which voice reads a message (docs/TTS.md, "Voices"): the member's own, else the server's default,
 * else the built-in default. With "match my message's language" on, a message clearly in another
 * language we have a voice for (at least MIN_WORDS words, the detector confident) is read in that
 * language: the server default if it speaks it, else a voice of the member's voice's gender if there
 * is one. Detection runs here, on text that's discarded straight after; nothing is logged.
 */

export const MIN_WORDS = 4;
export const MIN_CONFIDENCE = 0.5;

/** The language of the text, when the detector is confident and it's one we have voices for. */
export function detectLanguage(text: string): TtsLanguage | null {
  if ((text.match(/\p{L}+/gu) ?? []).length < MIN_WORDS) return null;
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
  const base = findVoice(c.user) ?? voiceFor(c.server);
  if (!c.matchLanguage) return base;
  const lang = detectLanguage(text);
  if (!lang || lang === base.language) return base;
  const server = findVoice(c.server);
  if (server?.language === lang) return server;
  const speakers = TTS_VOICES.filter((v) => v.language === lang);
  return speakers.find((v) => v.gender === base.gender) ?? speakers[0]!;
}
