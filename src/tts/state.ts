import type { Player, Track, UnresolvedTrack } from 'lavalink-client';

/**
 * The server's one voice connection is either playing music or reading chat aloud (TTS mode).
 * Kept on the player, so it goes away with it. No imports from music/manager (it imports this).
 */
export type VoiceMode = 'music' | 'tts';

export function modeOf(player: Player): VoiceMode {
  return player.getData<VoiceMode>('mode') === 'tts' ? 'tts' : 'music';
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
