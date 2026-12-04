import { getGuildSettings } from '../models/GuildSettings';

/**
 * A server's opt-in music features (/settings → Music, the dashboard): autoplay when the queue ends
 * (music/autoplay.ts) and vote skip (music/voteSkip.ts). Both off by default. Cached for a minute;
 * a change through services/guildSettings.ts clears it.
 */
export interface MusicOptions { autoplay: boolean; voteSkip: boolean }

const cache = new Map<string, { at: number; opts: MusicOptions }>();

export function invalidateMusicOptions(guildId: string): void {
  cache.delete(guildId);
}

export async function musicOptions(guildId: string): Promise<MusicOptions> {
  const hit = cache.get(guildId);
  if (hit && Date.now() - hit.at < 60_000) return hit.opts;
  const m = (await getGuildSettings(guildId))?.music;
  const opts = { autoplay: !!m?.autoplay, voteSkip: !!m?.voteSkip };
  cache.set(guildId, { at: Date.now(), opts });
  return opts;
}

/** The last known options, without waiting (panel and dashboard views); off until read once. */
export function cachedMusicOptions(guildId: string): MusicOptions {
  return cache.get(guildId)?.opts ?? { autoplay: false, voteSkip: false };
}
