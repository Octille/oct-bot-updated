/** TTS mode settings (docs/TTS.md). */
export const ttsRules = {
  /** Longer messages are cut (at a word) to about this many characters. */
  maxChars: 200,
  /** One message per member this often; anything faster is dropped. */
  userCooldownMs: 3_000,
  /** Clips waiting per server; when full, the oldest waiting clip is dropped. */
  maxQueue: 5,
  /** A clip that waited longer than this is dropped, so reading never falls far behind. */
  maxWaitMs: 20_000,
  /** The speaker's name is said again after this much quiet. */
  speakerResetMs: 30_000,
  /** Clips synthesized at once, across all servers (Piper shares the VM's CPU). */
  maxSynthesizing: 2,
  /** A synthesized clip is kept in memory at most this long (normally until it finished playing). */
  clipTtlMs: 60_000,
  /** Piper must answer within this time, or the message is skipped. */
  synthTimeoutMs: 10_000,
  /** At most one "TTS unavailable" note per server this often. */
  downNoteMs: 10 * 60_000,
  /** Channels an admin can pick for TTS (besides the voice channel's own chat). */
  maxChannels: 5,
} as const;

/**
 * The voices players can pick. Only voices whose model and dataset licences allow commercial use
 * (the licence of each is in docs/TTS.md). `id` is the Piper model name baked into the piper image.
 */
export const TTS_VOICES = [
  { key: 'female', label: 'Female (US)', id: 'en_US-ljspeech-medium' },
  { key: 'male', label: 'Male (US)', id: 'en_US-joe-medium' },
  // CC BY 4.0: credited where players pick it (/tts voice)
  { key: 'british', label: 'British', id: 'en_GB-cori-medium', credit: 'Voice trained on the Hi-Fi Multi-Speaker English TTS Dataset (NVIDIA, CC BY 4.0).' },
] as const;
export type TtsVoiceKey = (typeof TTS_VOICES)[number]['key'];
export const DEFAULT_VOICE: TtsVoiceKey = 'female';

export function voiceFor(key: string | null | undefined): (typeof TTS_VOICES)[number] {
  return TTS_VOICES.find((v) => v.key === key) ?? TTS_VOICES[0];
}
