import type { Client, Guild } from 'discord.js';
import { findLyrics, findLyricsByText, lyricsEnabled } from './lyrics';
import { lyricsNotice, lyricsReply, songOfTrack } from './lyricsView';
import { lavalink } from './manager';
import { parseSuggestion, suggest } from './suggest';
import { isTtsTrack } from '../tts/state';
import type { InteractionReplyOptions } from 'discord.js';

/** The song playing in a server (music only, never a TTS clip), or null. */
export function playingTrack(guildId: string | null) {
  const t = guildId ? lavalink()?.getPlayer(guildId)?.queue.current : null;
  return t && !isTtsTrack(t) ? t : null;
}

/**
 * The /lyrics answer (and the panel's Lyrics button): the given song, else what's playing here.
 * `song`: a picked suggestion ("Title - Artist [m:ss]") or free text.
 */
export async function lyricsFor(_client: Client, guild: Guild | null, owner: string, song: string | null): Promise<InteractionReplyOptions> {
  if (!lyricsEnabled()) return lyricsNotice('Lyrics are turned off right now.');
  const playing = playingTrack(guild?.id ?? null);
  if (!song) {
    if (!playing) return lyricsNotice("Nothing's playing. Try `/lyrics song:<name>`.");
    const meta = songOfTrack(playing);
    const r = lyricsReply(await findLyrics(meta), meta, { owner, guildId: guild?.id ?? null, playingHere: true });
    return typeof r === 'string' ? lyricsNotice(r) : r;
  }
  // Free text: the top /play suggestion names the song (popularity-ranked); LRCLIB's own search is the fallback
  const parsed = parseSuggestion(song) ?? await topSuggestion(song);
  const meta = parsed ? { ...parsed, artwork: null } : null;
  let result = meta ? await findLyrics(meta) : await findLyricsByText(song);
  if (result.kind === 'none' && meta && !parseSuggestion(song)) result = await findLyricsByText(song);
  // The dashboard link only when that song is the one playing here
  const here = !!playing && !!meta && songOfTrack(playing).title.toLowerCase() === meta.title.toLowerCase();
  const r = lyricsReply(result, meta ?? { title: song, author: '?', artwork: null }, { owner, guildId: guild?.id ?? null, playingHere: here });
  return typeof r === 'string' ? lyricsNotice(r.replace(' by ?', '')) : r;
}

/** The first /play suggestion for free text, as a song (null when there's none or it fails). */
async function topSuggestion(text: string) {
  const first = (await suggest(text, { deadlineMs: 2_500 }).catch(() => []))[0];
  return first ? parseSuggestion(first.name) : null;
}
