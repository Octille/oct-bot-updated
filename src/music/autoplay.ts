import type { Client } from 'discord.js';
import type { Player, Track } from 'lavalink-client';
import { logError } from '../lib/logger';
import { modeOf } from '../tts/state';
import { songKey } from './actions';
import { recentHistory } from './history';
import { karaokeSession } from './karaoke';
import { pendingTrack } from './lazy';
import { musicOptions } from './musicSettings';
import { search } from './play';
import { lookupSong, matchData, type Searcher } from './resolve';
import { artistsOf } from './strict';
import { spotifyEnabled, spotifySongs } from './suggest';

/**
 * Autoplay (opt-in per server, music/musicSettings.ts): when the queue ends, a few more songs by the
 * last song's artist (Spotify's search, most popular first), skipping anything played recently or
 * already queued. Found with /play's strict matching; the first now, the rest just before they play
 * (music/lazy.ts). Nothing happens in TTS or karaoke mode, or with nobody listening (the normal idle
 * rules then take over). Called by lavalink-client at the end of the queue (manager.ts).
 */
export const autoplayRules = { songs: 3, deadlineMs: 6_000 } as const;

/**
 * The songs to queue after `last`: popular songs by its artist, not the same as anything in `avoid`
 * (recent history, the queue), at most `count` (pure: tests/music-commands.test.ts).
 */
export function pickSimilar<T extends { info: { title: string; author: string }; userData?: unknown }>(candidates: readonly T[], avoid: readonly { info: { title: string; author?: string | null }; userData?: unknown }[], count: number = autoplayRules.songs): T[] {
  const seen = new Set(avoid.map(songKey));
  const out: T[] = [];
  for (const c of candidates) {
    const k = songKey(c);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
    if (out.length >= count) break;
  }
  return out;
}

/** `listeners`: people in the voice channel (bots aside); `note`: posts a line in the music channel. */
export async function autoplayNext(client: Client, player: Player, last: Track | null | undefined, ctx: { listeners: number; note: (text: string) => Promise<void> }): Promise<void> {
  try {
    if (!last || modeOf(player) !== 'music' || karaokeSession(player.guildId)) return;
    if (!spotifyEnabled() || !(await musicOptions(player.guildId)).autoplay) return;
    // Nobody listening: let the normal idle rules end it
    if (!ctx.listeners) return;
    const seed = matchData(last)?.song ?? last.info;
    const artist = artistsOf(seed.author)[0];
    if (!artist) return;
    const candidates = await spotifySongs(artist, { deadlineMs: autoplayRules.deadlineMs });
    const picks = pickSimilar(candidates, [last, ...recentHistory(player.guildId), ...player.queue.tracks]);
    if (!picks.length) return;

    const me = client.user!;
    const find: Searcher = (q, source) => search(player, q, me, source);
    const requester = player.LavalinkManager.utils.getTransformedRequester(me);
    // The first that has an original plays now; the rest wait their turn
    for (let i = 0; i < picks.length; i++) {
      const song = picks[i]!;
      const link = song.info.uri ?? undefined;
      const r = await lookupSong(find, { title: song.info.title, author: song.info.author, duration: song.info.duration }, link, { asked: song.info.title });
      if (!r.match) continue;
      const rest = picks.slice(i + 1).map((p) => pendingTrack({ info: { title: p.info.title, author: p.info.author, duration: p.info.duration }, link: p.info.uri ?? undefined }, requester, find, 'spotify') as unknown as Track);
      r.match.track.requester = requester as Track["requester"];
      await player.queue.add([r.match.track, ...rest]);
      await ctx.note(`-# Autoplay: queued ${1 + rest.length} song${rest.length ? 's' : ''} like **${seed.title.replace(/[*_~`|]/g, '')}**. Turn it off in \`/settings\` → Music.`);
      return;
    }
  } catch (err) {
    logError('music autoplay', err);
  }
}
