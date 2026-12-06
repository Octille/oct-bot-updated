/**
 * TTS voices (docs/TTS.md, "Voices"). Keys match tts-engine/voices.json (tests/ttsVoices.test.ts): the
 * speech container maps each key to its voice.
 * - google: Google Translate's voices (fetched by the bot, tts/google.ts), one per language and accent; only
 *   offered while the speech container's default is google_translate (googleEnabled()).
 * - robot: eSpeak NG, the classic robotic text-to-speech, English styles plus one voice per language.
 * - natural: Piper voices (licences allowing commercial use). female, male and british are the first three,
 *   saved by members before more existed.
 */

export const TTS_LANGUAGES = {
  en: 'English', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', it: 'Italian',
  nl: 'Dutch', pl: 'Polish', ru: 'Russian', uk: 'Ukrainian', ar: 'Arabic', tr: 'Turkish',
  hi: 'Hindi', zh: 'Chinese', ko: 'Korean', vi: 'Vietnamese', id: 'Indonesian', sv: 'Swedish',
  cs: 'Czech', el: 'Greek', ro: 'Romanian', hu: 'Hungarian',
} as const;
export type TtsLanguage = keyof typeof TTS_LANGUAGES;

export interface TtsVoice {
  key: string;
  name: string;
  /** google: Google Translate; robot: eSpeak NG; natural: Piper. */
  group: 'google' | 'robot' | 'natural';
  /** Google Translate's language code and the Google domain that picks the accent. */
  google?: { lang: string; tld: string };
  gender?: 'female' | 'male';
  language: TtsLanguage;
  /** Country or accent, shown after the language. */
  accent?: string;
}

const robot = (key: string, name: string, gender?: 'female' | 'male'): TtsVoice => ({ key, name, group: 'robot', language: 'en', ...(gender ? { gender } : {}) });
const natural = (key: string, name: string, gender: 'female' | 'male', language: TtsLanguage, accent?: string): TtsVoice => ({ key, name, group: 'natural', gender, language, ...(accent ? { accent } : {}) });

const google = (key: string, language: TtsLanguage, lang: string, tld: string, accent?: string): TtsVoice => ({ key, name: TTS_LANGUAGES[language], group: 'google', language, google: { lang, tld }, ...(accent ? { accent } : {}) });

/** Google Translate: the accents it offers for English, Spanish, French and Portuguese, one voice for the rest. */
const GOOGLE_VOICES: TtsVoice[] = [
  google('gt-en-us', 'en', 'en', 'com', 'US'), google('gt-en-gb', 'en', 'en', 'co.uk', 'UK'), google('gt-en-au', 'en', 'en', 'com.au', 'Australia'),
  google('gt-en-in', 'en', 'en', 'co.in', 'India'), google('gt-en-ca', 'en', 'en', 'ca', 'Canada'), google('gt-en-ie', 'en', 'en', 'ie', 'Ireland'),
  google('gt-en-za', 'en', 'en', 'co.za', 'South Africa'),
  google('gt-es-es', 'es', 'es', 'es', 'Spain'), google('gt-es-mx', 'es', 'es', 'com.mx', 'Mexico'), google('gt-es-us', 'es', 'es', 'us', 'US'),
  google('gt-fr-fr', 'fr', 'fr', 'fr', 'France'), google('gt-fr-ca', 'fr', 'fr', 'ca', 'Canada'),
  google('gt-pt-br', 'pt', 'pt', 'com.br', 'Brazil'), google('gt-pt-pt', 'pt', 'pt', 'pt', 'Portugal'),
  ...(['de', 'it', 'nl', 'pl', 'ru', 'uk', 'ar', 'tr', 'hi', 'ko', 'vi', 'id', 'sv', 'cs', 'el', 'ro', 'hu'] as const).map((l) => google(`gt-${l}`, l, l, 'com')),
  google('gt-zh', 'zh', 'zh-CN', 'com'),
];

export const TTS_VOICES: readonly TtsVoice[] = [
  ...GOOGLE_VOICES,
  robot('robot', 'Male', 'male'),
  robot('robot-female', 'Female', 'female'),
  robot('robot-female2', 'Female 2', 'female'),
  robot('retro', 'Retro (Klatt)'),
  robot('retro2', 'Retro 2 (Klatt)'),
  robot('robosoft', 'Robosoft'),
  robot('croak', 'Croak'),
  robot('whisper', 'Whisper'),
  robot('deep', 'Deep and slow', 'male'),
  ...(Object.keys(TTS_LANGUAGES) as TtsLanguage[]).filter((l) => l !== 'en')
    .map((l): TtsVoice => ({ key: `robot-${l}`, name: TTS_LANGUAGES[l], group: 'robot', language: l })),
  natural('british', 'Cori', 'female', 'en', 'UK'),
  natural('female', 'Linda', 'female', 'en', 'US'),
  natural('male', 'Joe', 'male', 'en', 'US'),
  natural('kristin', 'Kristin', 'female', 'en', 'US'),
  natural('norman', 'Norman', 'male', 'en', 'US'),
  natural('alba', 'Alba', 'female', 'en', 'Scottish'),
  natural('northern', 'Northern', 'male', 'en', 'northern England'),
  natural('sharvard', 'Sharvard', 'female', 'es', 'Spain'),
  natural('davefx', 'Dave', 'male', 'es', 'Spain'),
  natural('ald', 'Ald', 'male', 'es', 'Mexico'),
  natural('siwis', 'Siwis', 'female', 'fr'),
  natural('pierre', 'Pierre', 'male', 'fr'),
  natural('kerstin', 'Kerstin', 'female', 'de'),
  natural('thorsten', 'Thorsten', 'male', 'de'),
  natural('faber', 'Faber', 'male', 'pt', 'Brazil'),
  natural('paola', 'Paola', 'female', 'it'),
  natural('nathalie', 'Nathalie', 'female', 'nl', 'Flemish'),
  natural('ronnie', 'Ronnie', 'male', 'nl', 'Netherlands'),
  natural('gosia', 'Gosia', 'female', 'pl'),
  natural('darkman', 'Darkman', 'male', 'pl'),
  natural('dmitri', 'Dmitri', 'male', 'ru'),
  natural('lada', 'Lada', 'female', 'uk'),
  natural('clartts', 'ClArTTS', 'male', 'ar', 'Classical'),
];

/** The built-in default: the classic robot voice. The speech container can report another (TTS_ENGINE). */
export const DEFAULT_VOICE = 'robot';
let builtIn = DEFAULT_VOICE;

/** Set from the speech container's default (tts/engine.ts), when it's a voice we know. */
export function setBuiltInVoice(key: string): void {
  if (findVoice(key)) builtIn = key;
}

/**
 * Google Translate voices are used only while the speech container's default is one of them
 * (TTS_ENGINE=google_translate): that's the switch, so message text never goes to Google otherwise.
 */
export function googleEnabled(): boolean {
  return builtIn.startsWith('gt-');
}

/** A voice that can be used now (Google ones only while enabled). */
export function usable(v: TtsVoice | undefined): TtsVoice | undefined {
  return v && (v.group !== 'google' || googleEnabled()) ? v : undefined;
}

/** The voices to offer: Google first (while enabled), then robot, then natural. */
export function offeredVoices(): TtsVoice[] {
  return TTS_VOICES.filter((v) => usable(v));
}

export function builtInVoice(): TtsVoice {
  return findVoice(builtIn) ?? findVoice(DEFAULT_VOICE)!;
}

/** "Standard · English (UK)" (the google group), "Robot · Male", "Robot · Spanish", "Natural · Spanish (Spain) · Dave (male)". */
export function voiceLabel(v: TtsVoice): string {
  // Users see "Standard voices", never the service's name (owner's decision, 2026-12-05)
  if (v.group === 'google') return `Standard · ${v.name}${v.accent ? ` (${v.accent})` : ''}`;
  if (v.group === 'robot') return `Robot · ${v.name}`;
  return `Natural · ${TTS_LANGUAGES[v.language]}${v.accent ? ` (${v.accent})` : ''} · ${v.name} (${v.gender})`;
}

export function findVoice(key: string | null | undefined): TtsVoice | undefined {
  return key ? TTS_VOICES.find((v) => v.key === key) : undefined;
}

export function voiceFor(key: string | null | undefined): TtsVoice {
  return usable(findVoice(key)) ?? builtInVoice();
}

/**
 * A voice for `lang` in the same group as `like`: Google's (its first accent), a natural one of the same
 * gender when there is one, else the robot voice for that language.
 */
export function voiceInLanguage(lang: TtsLanguage, like: TtsVoice): TtsVoice {
  if (like.group === 'google') {
    const g = usable(GOOGLE_VOICES.find((v) => v.language === lang));
    if (g) return g;
  }
  if (like.group === 'natural' || like.group === 'google') {
    const speakers = TTS_VOICES.filter((v) => v.group === 'natural' && v.language === lang);
    const match = speakers.find((v) => v.gender === like.gender) ?? speakers[0];
    if (match) return match;
  }
  return lang === 'en' ? findVoice('robot')! : findVoice(`robot-${lang}`)!;
}

/** What Preview says, per language ({name} is the voice's name). Made up, short. */
export const PREVIEW_TEXT: Record<TtsLanguage, string> = {
  en: "Hi, I'm {name}. This is how I sound when I read your messages.",
  es: 'Hola, soy {name}. Así sueno cuando leo tus mensajes.',
  fr: 'Bonjour, je suis {name}. Voici ma voix quand je lis vos messages.',
  de: 'Hallo, ich bin {name}. So klinge ich, wenn ich deine Nachrichten vorlese.',
  pt: 'Olá, eu sou {name}. É assim que eu falo quando leio suas mensagens.',
  it: 'Ciao, sono {name}. Ecco come suono quando leggo i tuoi messaggi.',
  nl: 'Hoi, ik ben {name}. Zo klink ik als ik je berichten voorlees.',
  pl: 'Cześć, jestem {name}. Tak brzmię, kiedy czytam twoje wiadomości.',
  ru: 'Привет, я {name}. Вот так я звучу, когда читаю ваши сообщения.',
  uk: 'Привіт, я {name}. Ось так я звучу, коли читаю ваші повідомлення.',
  ar: 'مرحبا، أنا {name}. هكذا يبدو صوتي عندما أقرأ رسائلك.',
  tr: 'Merhaba, ben {name}. Mesajlarını okurken sesim böyle çıkıyor.',
  hi: 'नमस्ते, मैं {name} हूँ। जब मैं आपके संदेश पढ़ता हूँ तो मेरी आवाज़ ऐसी होती है।',
  zh: '你好，我是{name}。我读你的消息时就是这个声音。',
  ko: '안녕하세요, 저는 {name}입니다. 메시지를 읽을 때 이런 목소리예요.',
  vi: 'Xin chào, tôi là {name}. Đây là giọng của tôi khi đọc tin nhắn của bạn.',
  id: 'Halo, saya {name}. Beginilah suara saya saat membaca pesanmu.',
  sv: 'Hej, jag är {name}. Så här låter jag när jag läser dina meddelanden.',
  cs: 'Ahoj, jsem {name}. Takhle zním, když čtu tvoje zprávy.',
  el: 'Γεια σου, είμαι το {name}. Έτσι ακούγομαι όταν διαβάζω τα μηνύματά σου.',
  ro: 'Salut, sunt {name}. Așa sun când îți citesc mesajele.',
  hu: 'Szia, {name} vagyok. Így hangzom, amikor felolvasom az üzeneteidet.',
};

/** What Preview says in a voice: robot voices introduce themselves as OctBot ("Hi, I'm Male" would sound odd). */
export function previewText(v: TtsVoice): string {
  return PREVIEW_TEXT[v.language].replace('{name}', v.group === 'robot' ? 'OctBot' : v.name);
}

/** "oct said, …" in each language. */
export const SAID: Record<TtsLanguage, string> = {
  en: 'said', es: 'dijo', fr: 'a dit', de: 'sagt', pt: 'disse', it: 'dice', nl: 'zegt', pl: 'mówi', ru: 'говорит', uk: 'каже', ar: 'يقول',
  tr: 'diyor ki', hi: 'ने कहा', zh: '说', ko: '님의 말', vi: 'nói', id: 'bilang', sv: 'säger', cs: 'říká', el: 'λέει', ro: 'spune', hu: 'mondja',
};

export const TTS_CREDITS = [
  'Text-to-speech: the Standard voices (the default) come from an outside text-to-speech service. The robot and natural voices run on OctBot\'s own server: robot voices are [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (GPL-3.0, run as a separate program); natural voices are [Piper](https://github.com/OHF-Voice/piper1-gpl) (GPL-3.0) with voices from [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) (models: MIT).',
  'Many voices are trained from the **Hi-Fi Multi-Speaker English TTS Dataset** (Bakhturina, Lavrukhin, Ginsburg and Zhang, NVIDIA; [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)): Cori, Alba, Siwis, Kerstin, Faber, Paola, Nathalie, Gosia, Dmitri and Lada.',
  '**Alba**: voice data from the University of Edinburgh DataShare ([dataset](https://datashare.ed.ac.uk/handle/10283/3270), CC BY 4.0). **Siwis**: SIWIS French Speech Synthesis Database ([dataset](https://datashare.is.ed.ac.uk/handle/10283/2353), CC BY 4.0).',
  '**Northern** (male): the [Crowdsourced UK and Ireland English Dialect speech data set](https://www.openslr.org/83/) (OpenSLR 83, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). **Pierre**: UPMC Pierre French data, MaryTTS ([dataset](https://github.com/marytts/upmc-pierre-data), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)).',
  '**Sharvard**: the Sharvard Corpus, Spanish Harvard sentences (Aubanel, García Lecumberri and Cooke; [dataset](https://datashare.ed.ac.uk/handle/10283/574), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)). **ClArTTS**: Classical Arabic TTS corpus ([dataset](https://www.clartts.com/), CC BY 4.0). **Lada**: Apache 2.0.',
  'Other voices are public domain, CC0 or Unlicense: Linda (LJ Speech), Joe, Kristin, Norman, Dave, Ald, Thorsten, Ronnie, Darkman.',
];
