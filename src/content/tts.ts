/** TTS mode settings (docs/TTS.md). */
export const ttsRules = {
  /** Longer messages are cut (at a word) to about this many characters, then "and more". */
  maxChars: 300,
  /** Pronunciations a server can add (/tts pronounce). */
  maxPronunciations: 100,
  /** A server's own limit on the length read (/settings → TTS reading), between these. */
  minMaxChars: 100,
  maxMaxChars: 500,
  /** Roles a server can limit TTS to (empty: everyone). */
  maxRoles: 5,
  /** Prefixes a server can ignore (on top of the built-in skips), each this long at most. */
  maxPrefixes: 5,
  prefixChars: 5,
  /** A server's own queue limit, between 1 and this. */
  maxQueueLimit: 20,
  /** Messages read per member within userWindowMs; more are dropped (a quick second message is still read). */
  userBurst: 3,
  userWindowMs: 10_000,
  /** Clips waiting per server; when full, the oldest waiting clip is dropped. */
  maxQueue: 5,
  /** A clip that waited longer than this is dropped, so reading never falls far behind. */
  maxWaitMs: 20_000,
  /** The speaker's name is said again after this much quiet. */
  speakerResetMs: 30_000,
  /**
   * Speech is made and played in parts (sentences, long ones cut at a comma), so the bot starts talking
   * once the first part is ready. The first part is short: it decides how soon that is.
   */
  firstPartChars: 80,
  partChars: 160,
  /**
   * Parts synthesized at once, across all servers. One: the speech container makes one at a time anyway,
   * and waiting here (in order) keeps a message's parts in order.
   */
  maxSynthesizing: 1,
  /**
   * Short phrases (up to cacheChars) are kept in memory, the most recent cacheEntries of them, and said
   * again without the engine. Off (0) until the privacy policy mentions it: it says message text is
   * discarded straight after it's spoken.
   */
  cacheChars: 60,
  cacheEntries: 0,
  /** A synthesized clip is kept in memory at most this long (normally until it finished playing). */
  clipTtlMs: 60_000,
  /**
   * The speech container must answer within synthTimeoutMs plus synthMsPerChar for each character, or
   * the part is skipped (Kokoro on the VM takes about 85 ms a character, about 180 when the shared CPU is
   * throttled; an aborted request still keeps the engine busy, so this is generous).
   */
  synthTimeoutMs: 5_000,
  synthMsPerChar: 300,
  /** Silence before speech that starts from quiet (Discord drops the first moment of audio after silence), and after a message's last part. */
  leadMs: 200,
  tailMs: 250,
  /** At most one "TTS unavailable" note per server this often. */
  downNoteMs: 10 * 60_000,
  /** One /tts voice Preview per member this often. */
  previewMs: 4_000,
  /** Channels an admin can pick for TTS (instead of the default: the voice chat and the /join channel). */
  maxChannels: 5,
} as const;

export { DEFAULT_VOICE, TTS_VOICES, voiceFor } from './ttsVoices';

/** How a server reads names: before every message, when the speaker changes (or after a quiet spell), or never. */
export const ANNOUNCE_NAMES = ['always', 'change', 'never'] as const;
export type AnnounceNames = (typeof ANNOUNCE_NAMES)[number];

/** Reading speed. The standard voices only have normal and slow; fast reads them at normal speed. */
export const TTS_SPEEDS = ['slow', 'normal', 'fast'] as const;
export type TtsSpeed = (typeof TTS_SPEEDS)[number];
