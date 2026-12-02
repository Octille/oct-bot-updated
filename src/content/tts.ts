/** TTS mode settings (docs/TTS.md). */
export const ttsRules = {
  /** Longer messages are cut (at a word) to about this many characters. */
  maxChars: 200,
  /** Messages read per member within userWindowMs; more are dropped (a quick second message is still read). */
  userBurst: 3,
  userWindowMs: 10_000,
  /** Clips waiting per server; when full, the oldest waiting clip is dropped. */
  maxQueue: 5,
  /** A clip that waited longer than this is dropped, so reading never falls far behind. */
  maxWaitMs: 20_000,
  /** The speaker's name is said again after this much quiet. */
  speakerResetMs: 30_000,
  /** Clips synthesized at once, across all servers (the speech container shares the VM's CPU). */
  maxSynthesizing: 2,
  /** A synthesized clip is kept in memory at most this long (normally until it finished playing). */
  clipTtlMs: 60_000,
  /** The speech container must answer within this time, or the message is skipped. */
  synthTimeoutMs: 10_000,
  /** At most one "TTS unavailable" note per server this often. */
  downNoteMs: 10 * 60_000,
  /** Channels an admin can pick for TTS (instead of the default: the voice chat and the /join channel). */
  maxChannels: 5,
} as const;

/**
 * The voices players can pick: Kokoro-82M voices (Apache 2.0, licence notes in docs/TTS.md). `id` is
 * the Kokoro voice name; British voices (b…) are read with British pronunciation.
 */
export const TTS_VOICES = [
  { key: 'female', label: 'Female (US)', id: 'af_heart' },
  { key: 'male', label: 'Male (US)', id: 'am_michael' },
  { key: 'british', label: 'British', id: 'bf_emma' },
] as const;
export type TtsVoiceKey = (typeof TTS_VOICES)[number]['key'];
export const DEFAULT_VOICE: TtsVoiceKey = 'female';

export function voiceFor(key: string | null | undefined): (typeof TTS_VOICES)[number] {
  return TTS_VOICES.find((v) => v.key === key) ?? TTS_VOICES[0];
}
