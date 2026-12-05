import { ttsRules, type AnnounceNames } from '../content/tts';
import { SAID, type TtsLanguage } from '../content/ttsVoices';
import { expandSlang, sayNumbers, squeezeRepeats, unshout } from './speech';

export { squeezeRepeats } from './speech';

/**
 * Turning a chat message into something worth saying: what to skip, and how to clean the rest.
 * Pure functions; the names behind mentions come from `Names` (the message carries them).
 */

/** Messages that are never read: "//" asides and bot commands (code blocks are read as "some code"). */
export function shouldSkip(content: string): boolean {
  const t = content.trimStart();
  if (t.startsWith('//')) return true;
  // Another bot's command: a prefix right before a word ("!play", "$bal", ".help", ";;skip")
  return /^([!$;%?./])\1?[a-z]/i.test(t);
}

export interface Names {
  user(id: string): string | null;
  role(id: string): string | null;
  channel(id: string): string | null;
}

const NO_NAMES: Names = { user: () => null, role: () => null, channel: () => null };

/** A short list of the worst words; read as "beep" when a server turns the filter on. */
const BAD_STEMS = ['fuck', 'shit', 'bitch', 'cunt', 'nigg', 'fag', 'retard', 'whore', 'slut', 'wank'];
const BAD_WORDS = ['ass', 'asses', 'asshole', 'assholes', 'dick', 'dicks', 'pussy', 'pussies', 'bastard', 'bastards', 'twat', 'twats', 'cock', 'cocks', 'prick', 'pricks'];
const BAD = new RegExp(`\\b(?:(?:${BAD_STEMS.join('|')})[a-z]*|(?:${BAD_WORDS.join('|')}))\\b`, 'gi');

export function filterBadWords(text: string): string {
  return text.replace(BAD, 'beep');
}

/** Cuts at the last word that fits. */
export function cut(text: string, max: number = ttsRules.maxChars): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const space = head.lastIndexOf(' ');
  return (space > max / 2 ? head.slice(0, space) : head).trimEnd();
}

export interface CleanOptions {
  /** The server's bad-word filter. */
  filter?: boolean;
  /** Pronunciations (speech.ts compilePronunciations): built-ins plus the server's own. */
  pronounce?: (text: string) => string;
  /** The message's language: slang and numbers are English-only steps. Default 'en'. */
  lang?: string;
  /** The server's length limit (default ttsRules.maxChars). */
  maxChars?: number;
}

/**
 * A chat message as words to say (docs/TTS.md, "Cleanup"): Discord markup to plain words (links say
 * "a link", mentions the name, custom emoji their name, code "some code", spoilers stay hidden),
 * pronunciations, stretched words, slang, numbers and symbols, shouting; long messages end with "and
 * more". Returns '' when nothing is left worth saying.
 */
export function cleanText(content: string, names: Names = NO_NAMES, opts: CleanOptions = {}): string {
  const english = (opts.lang ?? 'en') === 'en';
  let t = content;
  t = t.replace(/```[\s\S]*?(```|$)/g, ' some code. ');
  t = t.replace(/\|\|[\s\S]*?\|\|/g, ' spoiler ');
  // Masked links say their text; bare links say "a link"
  t = t.replace(/\[([^\]]+)\]\(<?https?:\/\/[^)\s]+>?\)/g, '$1');
  t = t.replace(/<?https?:\/\/\S+/gi, ' a link ');
  t = t.replace(/<a?:(\w+):\d+>/g, (_, name: string) => ` ${name.replace(/_/g, ' ')} `);
  t = t.replace(/<@!?(\d+)>/g, (_, id: string) => ` ${names.user(id) ?? 'someone'} `);
  t = t.replace(/<@&(\d+)>/g, (_, id: string) => ` ${names.role(id) ?? 'a role'} `);
  t = t.replace(/<#(\d+)>/g, (_, id: string) => ` ${names.channel(id) ?? 'a channel'} `);
  t = t.replace(/<\/([\w -]+):\d+>/g, ' slash $1 ');
  t = t.replace(/<t:-?\d+(?::[tTdDfFR])?>/g, ' a time ');
  t = t.replace(/@(everyone|here)\b/g, '$1');
  // Markdown: headings, quotes and subtext markers, then emphasis characters
  t = t.replace(/^\s*(?:#{1,3}|>>>|>|-#)\s+/gm, '');
  t = t.replace(/[*_~`]+/g, '');
  // Emoji, with their skin tones, joiners, keycaps and flags
  t = t.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}‍️⃣]+/gu, ' ');
  if (opts.pronounce) t = opts.pronounce(t);
  t = squeezeRepeats(t);
  if (english) t = sayNumbers(expandSlang(t));
  t = unshout(t);
  if (opts.filter) t = filterBadWords(t);
  t = t.replace(/\s+([,.!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(t)) return '';
  const max = opts.maxChars ?? ttsRules.maxChars;
  return t.length > max ? `${cut(t, max).replace(/[,;:]$/, '')}, and more.` : t;
}

/** A display name as it's said: no emoji or decorations; "someone" when nothing readable is left. */
export function speakableName(name: string): string {
  const t = squeezeRepeats(name.replace(/\p{Extended_Pictographic}|[^\p{L}\p{N}\s'.-]/gu, ' ')).replace(/\s+/g, ' ').trim();
  return /[\p{L}\p{N}]/u.test(t) ? t.slice(0, 32) : 'someone';
}

/** A server's own ignored prefixes (/settings → TTS reading): the message starts with one of them, any case. */
export function hasIgnoredPrefix(content: string, prefixes: readonly string[]): boolean {
  const t = content.trimStart().toLowerCase();
  return prefixes.some((p) => p && t.startsWith(p.toLowerCase()));
}

/**
 * Who said it, when the speaker changed or after a quiet spell. Keeps the last speaker per server
 * (`last` is updated in place).
 */
export function withSpeaker(last: Map<string, { userId: string; at: number }>, guildId: string, userId: string, name: string, text: string, now = Date.now(), lang: TtsLanguage = 'en', announce: AnnounceNames = 'change'): string {
  const prev = last.get(guildId);
  last.set(guildId, { userId, at: now });
  if (announce === 'never') return text;
  if (announce === 'change' && prev && prev.userId === userId && now - prev.at < ttsRules.speakerResetMs) return text;
  return `${speakableName(name)} ${SAID[lang]}, ${text}`;
}

/**
 * Speech in parts, so the first part plays while the rest is made: cut after sentences and commas, a
 * long clause at a word. The first part is kept short (it decides how soon the bot starts talking);
 * tiny pieces ("oct said,") stay with the next one.
 */
export function speechParts(text: string, firstMax: number = ttsRules.firstPartChars, max: number = ttsRules.partChars): string[] {
  const pieces = text.split(/(?<=[.!?;:,])\s+/).filter(Boolean);
  const parts: string[] = [];
  let part = '';
  for (let piece of pieces) {
    for (;;) {
      const limit = parts.length ? max : firstMax;
      const joined = part ? `${part} ${piece}` : piece;
      if (joined.length <= limit || part.length < 20) {
        if (joined.length <= limit) {
          part = joined;
          break;
        }
        // Too long even on its own: cut it at a word and go on with the rest
        const head = cut(joined, limit);
        parts.push(head);
        part = '';
        piece = joined.slice(head.length).trimStart();
        if (!piece) break;
        continue;
      }
      parts.push(part);
      part = '';
    }
  }
  if (part) parts.push(part);
  return parts;
}
