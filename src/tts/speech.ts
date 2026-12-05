/**
 * Turning chat into words a speech engine says well (docs/TTS.md, "Cleanup"): pronunciations, slang,
 * numbers and symbols, shouting. Pure functions, the same for every engine. The English-only steps
 * (slang, numbers) are skipped for other languages.
 */

/* ── Pronunciations ─────────────────────────────────────────────────────────────────────── */

/** Built in; a server's own (/tts pronounce) win over these. Keys are lowercase. */
export const BUILT_IN_PRONUNCIATIONS: Record<string, string> = {
  octbot: 'ock bot',
};

/** A word or name, and how it should sound. */
export interface Pronunciation { word: string; as: string }

/** Words (or short phrases) people can add: letters, digits, spaces and ' . - _ */
export const PRONOUNCE_WORD = /^[\p{L}\p{N}][\p{L}\p{N} '._-]{0,39}$/u;
export const PRONOUNCE_AS = /^[\p{L}\p{N}][\p{L}\p{N} ',.-]{0,59}$/u;

/** How the word is stored and matched: trimmed, single spaces, lowercase. */
export function pronounceKey(word: string): string {
  return word.trim().replace(/\s+/g, ' ').toLowerCase();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replaces whole words (case-insensitive) with how they sound; built-ins plus `own` (which win). */
export function compilePronunciations(own: readonly Pronunciation[] = []): (text: string) => string {
  const map = new Map(Object.entries(BUILT_IN_PRONUNCIATIONS));
  for (const p of own) map.set(pronounceKey(p.word), p.as);
  // Longest first, so "oct bot" wins over "oct"
  const words = [...map.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words.map((w) => escape(w).replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  return (text) => text.replace(re, (m) => ` ${map.get(pronounceKey(m)) ?? m} `);
}

/* ── Stretched words and shouting ───────────────────────────────────────────────────────── */

/** Words that keep a double letter when someone stretches them ("goood" → "good", not "god"). */
const DOUBLES = new Set(['good', 'cool', 'too', 'soon', 'look', 'book', 'food', 'mood', 'noob', 'boo', 'see', 'need', 'feel', 'sleep', 'free', 'three', 'week', 'all', 'call', 'well', 'still', 'will', 'kill', 'hell', 'tell', 'yell', 'off', 'egg', 'add', 'odd', 'bruh']);

/** "sooo" → "so", "goood" → "good", "hmmm" → "hm", "!!!!" → "!", "------" → "-". */
export function squeezeRepeats(text: string): string {
  return text
    .replace(/\p{L}+/gu, (word) => {
      if (!/(\p{L})\1{2,}/u.test(word)) return word;
      const once = word.replace(/(\p{L})\1{2,}/gu, '$1');
      const twice = word.replace(/(\p{L})\1{2,}/gu, '$1$1');
      return DOUBLES.has(twice.toLowerCase()) ? twice : once;
    })
    .replace(/([^\p{L}\p{N}\s])\1{2,}/gu, '$1');
}

/** Short words that are words, not acronyms, when shouted ("WHY ARE YOU" → "why are you"). */
const SHOUTED_WORDS = new Set(['is', 'it', 'in', 'on', 'at', 'to', 'of', 'or', 'if', 'so', 'no', 'my', 'me', 'we', 'he', 'be', 'do', 'go', 'up', 'an', 'am', 'as', 'by', 'oh', 'hi',
  'are', 'you', 'the', 'and', 'but', 'not', 'for', 'why', 'how', 'who', 'can', 'yes', 'was', 'has', 'his', 'her', 'its', 'did', 'get', 'got', 'all', 'one', 'two', 'now', 'new', 'out', 'off', 'see', 'say', 'too', 'bad', 'big', 'let', 'man', 'way', 'wow', 'yay', 'hey', 'omg', 'she', 'him', 'our', 'own', 'any', 'had', 'what', 'stop', 'no']);

/** All-caps words read as words: 4+ letters, or short everyday words; acronyms (FBI, USA) stay. */
export function unshout(text: string): string {
  return text.replace(/\b\p{Lu}{2,}\b/gu, (w) => (w.length >= 4 || SHOUTED_WORDS.has(w.toLowerCase()) ? w.toLowerCase() : w));
}

/* ── Slang (English) ────────────────────────────────────────────────────────────────────── */

export const SLANG: Record<string, string> = {
  lol: 'L O L', lmao: 'L M A O', lmfao: 'L M A O', rofl: 'rofl', idk: "I don't know", idc: "I don't care", brb: 'be right back', ngl: 'not gonna lie',
  tbh: 'to be honest', omg: 'oh my god', gg: 'good game', ggs: 'good games', wdym: 'what do you mean', imo: 'in my opinion', imho: 'in my opinion',
  btw: 'by the way', irl: 'in real life', ty: 'thank you', tysm: 'thank you so much', thx: 'thanks', np: 'no problem', pls: 'please', plz: 'please',
  smh: 'shaking my head', afk: 'A F K', ikr: 'I know right', nvm: 'never mind', rn: 'right now', u: 'you', ur: 'your', gtg: 'got to go', g2g: 'got to go',
  ttyl: 'talk to you later', jk: 'just kidding', fr: 'for real', ofc: 'of course', tho: 'though', bc: 'because', cuz: 'because', gl: 'good luck',
  hf: 'have fun', wp: 'well played', ez: 'easy', ily: 'I love you', asap: 'as soon as possible', fyi: 'F Y I', lmk: 'let me know', hbu: 'how about you',
  wyd: 'what are you doing', ong: 'on god', istg: 'I swear to god', wtf: 'W T F', wth: 'what the heck', dm: 'D M', dms: 'D Ms', gn: 'good night',
  gm: 'good morning', ppl: 'people', msg: 'message', abt: 'about', w: 'with', 'w/': 'with', 'w/o': 'without', bday: 'birthday', tmr: 'tomorrow', tmrw: 'tomorrow',
};
const SLANG_RE = new RegExp(`(?<![\\p{L}\\p{N}_/])(${Object.keys(SLANG).sort((a, b) => b.length - a.length).map(escape).join('|')})(?![\\p{L}\\p{N}_/])`, 'giu');

export function expandSlang(text: string): string {
  // "w" alone only in "w/" form or before a word ("w friends"), never a lone letter at the end
  return text.replace(SLANG_RE, (m, _w, at: number, all: string) => {
    const key = m.toLowerCase();
    if (key === 'w' && !/^\s+\p{L}/u.test(all.slice(at + 1))) return m;
    return SLANG[key] ?? m;
  });
}

/* ── Numbers and symbols (English) ──────────────────────────────────────────────────────── */

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: [number, string][] = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];

/** 0 to 999,999,999,999 in words ("one thousand two hundred five"). */
export function numberWords(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberWords(n % 100)}` : ''}`;
  for (const [size, name] of SCALES) {
    if (n >= size) return `${numberWords(Math.floor(n / size))} ${name}${n % size ? ` ${numberWords(n % size)}` : ''}`;
  }
  return String(n);
}

const ORDINAL_ENDS: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

/** 1 → "first", 22 → "twenty-second", 100 → "one hundredth". */
export function ordinalWords(n: number): string {
  const words = numberWords(n);
  return words.replace(/(\w+)$/, (last) => ORDINAL_ENDS[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`));
}

/** A whole number as it's said: years as years, long ones (IDs, phone numbers) digit by digit. */
function integerWords(digits: string): string {
  if (digits.length > 1 && digits.startsWith('0')) return digitWords(digits);
  if (digits.length > 12) return digitWords(digits);
  const n = Number(digits);
  if (digits.length === 4 && n >= 1900 && n <= 2099 && n % 100 !== 0 && !(n >= 2000 && n < 2010)) {
    const tail = n % 100;
    return `${numberWords(Math.floor(n / 100))} ${tail < 10 ? `oh ${ONES[tail]}` : numberWords(tail)}`;
  }
  return numberWords(n);
}

const digitWords = (digits: string) => [...digits].map((d) => ONES[Number(d)]).join(' ');

/** "3.75" → "three point seven five". */
function decimalWords(s: string): string {
  const [whole, frac] = s.split('.');
  return frac ? `${integerWords(whole!)} point ${digitWords(frac)}` : integerWords(whole!);
}

const SUFFIX: Record<string, string> = { k: 'thousand', m: 'million', b: 'billion' };
const CURRENCY: Record<string, [string, string]> = { $: ['dollar', 'dollars'], '€': ['euro', 'euros'], '£': ['pound', 'pounds'] };

/** "$5" → "five dollars", "$2.50" → "two dollars fifty", "$10k" → "ten thousand dollars". */
function money(symbol: string, amount: string, suffix: string | undefined): string {
  const [one, many] = CURRENCY[symbol]!;
  if (suffix) return `${decimalWords(amount)} ${SUFFIX[suffix.toLowerCase()]} ${many}`;
  const [whole, cents] = amount.split('.');
  const unit = whole === '1' ? one : many;
  return cents && cents.length === 2 && cents !== '00' ? `${integerWords(whole!)} ${unit} ${integerWords(cents.replace(/^0/, ''))}` : `${integerWords(whole!)} ${unit}`;
}

/** Times: "3:00" → "three o'clock", "3:05" → "three oh five", "13:30" → "thirteen thirty". */
function timeWords(h: string, m: string): string {
  const hour = numberWords(Number(h));
  const min = Number(m);
  return min === 0 ? `${hour} o'clock` : `${hour} ${min < 10 ? `oh ${ONES[min]}` : numberWords(min)}`;
}

/** Numbers, money, times, ordinals, "x2" and symbols as words. */
export function sayNumbers(text: string): string {
  return text
    // 1,000,000 → 1000000
    .replace(/\b\d{1,3}(?:,\d{3})+\b/g, (m) => m.replace(/,/g, ''))
    .replace(/([$€£])\s?(\d+(?:\.\d+)?)\s?([kmb])?\b/gi, (_, sym: string, n: string, k?: string) => ` ${money(sym, n, k)} `)
    .replace(/\b(\d+(?:\.\d+)?)\s?([$€£])/g, (_, n: string, sym: string) => ` ${money(sym, n, undefined)} `)
    .replace(/\b(\d+(?:\.\d+)?)([kmb])\b/gi, (_, n: string, k: string) => ` ${decimalWords(n)} ${SUFFIX[k.toLowerCase()]} `)
    .replace(/(\d+(?:\.\d+)?)\s?%/g, (_, n: string) => ` ${decimalWords(n)} percent `)
    .replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_, h: string, m: string) => ` ${timeWords(h, m)} `)
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, (_, n: string) => ` ${n.length <= 9 ? ordinalWords(Number(n)) : n} `)
    .replace(/\bx(\d+)\b/gi, (_, n: string) => ` times ${integerWords(n)} `)
    .replace(/\b(\d+)x\b/gi, (_, n: string) => ` ${integerWords(n)} times `)
    .replace(/#(\d+)\b/g, (_, n: string) => ` number ${integerWords(n)} `)
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s*\+\s*/g, ' plus ')
    .replace(/\s+=\s+/g, ' equals ')
    .replace(/\b(\d+)\.(\d+)\b/g, (m) => ` ${decimalWords(m)} `)
    .replace(/\d+/g, (m) => ` ${integerWords(m)} `);
}
