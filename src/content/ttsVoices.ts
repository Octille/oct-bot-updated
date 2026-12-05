/**
 * TTS voices (docs/TTS.md, "Voices"): Piper medium voices whose licences allow commercial use. Keys
 * match tts-engine/voices.json (tests/ttsVoices.test.ts): the speech container maps each key to its
 * voice file. female, male and british are the first three (saved by members before more existed).
 */

export const TTS_LANGUAGES = {
  en: 'English', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', it: 'Italian',
  nl: 'Dutch', pl: 'Polish', ru: 'Russian', uk: 'Ukrainian', ar: 'Arabic',
} as const;
export type TtsLanguage = keyof typeof TTS_LANGUAGES;

export interface TtsVoice {
  key: string;
  name: string;
  gender: 'female' | 'male';
  language: TtsLanguage;
  /** Country or accent, shown after the language. */
  accent?: string;
}

export const TTS_VOICES: readonly TtsVoice[] = [
  { key: 'british', name: 'Cori', gender: 'female', language: 'en', accent: 'UK' },
  { key: 'female', name: 'Linda', gender: 'female', language: 'en', accent: 'US' },
  { key: 'male', name: 'Joe', gender: 'male', language: 'en', accent: 'US' },
  { key: 'kristin', name: 'Kristin', gender: 'female', language: 'en', accent: 'US' },
  { key: 'norman', name: 'Norman', gender: 'male', language: 'en', accent: 'US' },
  { key: 'alba', name: 'Alba', gender: 'female', language: 'en', accent: 'Scottish' },
  { key: 'northern', name: 'Northern', gender: 'male', language: 'en', accent: 'northern England' },
  { key: 'sharvard', name: 'Sharvard', gender: 'female', language: 'es', accent: 'Spain' },
  { key: 'davefx', name: 'Dave', gender: 'male', language: 'es', accent: 'Spain' },
  { key: 'ald', name: 'Ald', gender: 'male', language: 'es', accent: 'Mexico' },
  { key: 'siwis', name: 'Siwis', gender: 'female', language: 'fr' },
  { key: 'pierre', name: 'Pierre', gender: 'male', language: 'fr' },
  { key: 'kerstin', name: 'Kerstin', gender: 'female', language: 'de' },
  { key: 'thorsten', name: 'Thorsten', gender: 'male', language: 'de' },
  { key: 'faber', name: 'Faber', gender: 'male', language: 'pt', accent: 'Brazil' },
  { key: 'paola', name: 'Paola', gender: 'female', language: 'it' },
  { key: 'nathalie', name: 'Nathalie', gender: 'female', language: 'nl', accent: 'Flemish' },
  { key: 'ronnie', name: 'Ronnie', gender: 'male', language: 'nl', accent: 'Netherlands' },
  { key: 'gosia', name: 'Gosia', gender: 'female', language: 'pl' },
  { key: 'darkman', name: 'Darkman', gender: 'male', language: 'pl' },
  { key: 'dmitri', name: 'Dmitri', gender: 'male', language: 'ru' },
  { key: 'lada', name: 'Lada', gender: 'female', language: 'uk' },
  { key: 'clartts', name: 'ClArTTS', gender: 'male', language: 'ar', accent: 'Classical' },
];

/** For members and servers that haven't picked one: Cori starts speaking fastest (docs/TTS.md, "Speed"). */
export const DEFAULT_VOICE = 'british';

/** "Spanish (Spain) · Dave (male)". */
export function voiceLabel(v: TtsVoice): string {
  return `${TTS_LANGUAGES[v.language]}${v.accent ? ` (${v.accent})` : ''} · ${v.name} (${v.gender})`;
}

export function findVoice(key: string | null | undefined): TtsVoice | undefined {
  return key ? TTS_VOICES.find((v) => v.key === key) : undefined;
}

export function voiceFor(key: string | null | undefined): TtsVoice {
  return findVoice(key) ?? findVoice(DEFAULT_VOICE)!;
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
};

/** "oct said, …" in each language. */
export const SAID: Record<TtsLanguage, string> = {
  en: 'said', es: 'dijo', fr: 'a dit', de: 'sagt', pt: 'disse', it: 'dice', nl: 'zegt', pl: 'mówi', ru: 'говорит', uk: 'каже', ar: 'يقول',
};

/** Credits the voice licences ask for (shown in /help → About and on the website). */
export const TTS_CREDITS = [
  'Text-to-speech runs on OctBot\'s own server with [Piper](https://github.com/OHF-Voice/piper1-gpl) (GPL-3.0) and voices from [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) (models: MIT).',
  'Many voices are trained from the **Hi-Fi Multi-Speaker English TTS Dataset** (Bakhturina, Lavrukhin, Ginsburg and Zhang, NVIDIA; [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)): Cori, Alba, Siwis, Kerstin, Faber, Paola, Nathalie, Gosia, Dmitri and Lada.',
  '**Alba**: voice data from the University of Edinburgh DataShare ([dataset](https://datashare.ed.ac.uk/handle/10283/3270), CC BY 4.0). **Siwis**: SIWIS French Speech Synthesis Database ([dataset](https://datashare.is.ed.ac.uk/handle/10283/2353), CC BY 4.0).',
  '**Northern** (male): Google crowdsourced English accents, OpenSLR 83 ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). **Pierre**: UPMC Pierre French data, MaryTTS ([dataset](https://github.com/marytts/upmc-pierre-data), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)).',
  '**Sharvard**: the Sharvard Corpus, Spanish Harvard sentences (Aubanel, García Lecumberri and Cooke; [dataset](https://datashare.ed.ac.uk/handle/10283/574), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)). **ClArTTS**: Classical Arabic TTS corpus ([dataset](https://www.clartts.com/), CC BY 4.0). **Lada**: Apache 2.0.',
  'Other voices are public domain, CC0 or Unlicense: Linda (LJ Speech), Joe, Kristin, Norman, Dave, Ald, Thorsten, Ronnie, Darkman.',
];
