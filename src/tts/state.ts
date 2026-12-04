import type { Player, Track, UnresolvedTrack } from 'lavalink-client';

/**
 * The server's one voice connection is playing music, reading chat aloud (TTS mode) or running
 * karaoke (music/karaoke.ts: music with a singer line). Kept on the player, so it goes away with it.
 * No imports from music/manager (it imports this).
 */
export type VoiceMode = 'music' | 'tts' | 'karaoke';

export function modeOf(player: Player): VoiceMode {
  const m = player.getData<VoiceMode>('mode');
  return m === 'tts' || m === 'karaoke' ? m : 'music';
}

export function setMode(player: Player, mode: VoiceMode): void {
  player.setData('mode', mode);
}

/** TTS clips carry `userData.tts`; music code ignores them (panel, history, status, error notes). */
export function isTtsTrack(track: Track | UnresolvedTrack | null | undefined): boolean {
  return !!(track?.userData as { tts?: number } | undefined)?.tts;
}

/**
 * Cancels lavalink-client's "leave N minutes after the queue ended" timer. TTS mode sits idle between
 * messages and stays as long as people are in the channel.
 */
export function clearEmptyQueueTimer(player: Player): void {
  const t = player.getData<NodeJS.Timeout | undefined>('internal_queueempty');
  if (t) clearTimeout(t);
  player.setData('internal_queueempty', undefined);
}
