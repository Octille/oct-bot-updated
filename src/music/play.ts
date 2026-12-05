import type { User } from 'discord.js';
import type { Player, Track } from 'lavalink-client';
import { env } from '../config/env';
import { musicRules } from '../content/music';
import { embed } from '../lib/embeds';
import { UserError } from '../lib/errors';
import { icon, titleIcon } from '../lib/icons';
import { logError, logInfo } from '../lib/logger';
import { escapeTitle, formatTime, linkedTitle } from './panel';
import { findText, lookupSong, YTM, type MatchSource, type Searcher } from './resolve';
import { NO_LIVE, NO_SPOTIFY, NO_YOUTUBE, SEARCH_DOWN, SUPPORTED, classifyQuery, isPreviewOnly, mirrorService, pickMatch, resolvesPublic, type SongInfo } from './sources';
import { EMBED_PLAYLIST_MAX, fetchSpotifyCollection, parseSpotifyCollection, SpotifyUnreadable } from './spotifyEmbed';
import { fillArtwork, pendingTrack } from './lazy';
import { lookAhead, noteInMusicChannel } from './manager';
import { parseSuggestion, resolveChoice, spotifyEnabled, spotifySongs } from './suggest';

/**
 * Finding and queueing music, shared by /play and the web dashboard ("Add a song"): the same
 * resolve path (Spotify/Apple matched on YouTube Music or SoundCloud, typed text, direct links)
 * and the same queue limit.
 */

/**
 * `note`: shown under the reply (e.g. the original wasn't found). `total`: the songs in the playlist,
 * when more than were queued. Playlist songs after the first can be waiting entries (music/lazy.ts).
 */
export type Found = {
  tracks: Track[]; name?: string; skipped?: number; total?: number; note?: string;
  /** More songs to add after these, in the background (a long Spotify playlist): resolves to the note for the music channel. */
  more?: (player: Player) => Promise<string | null>;
};

/**
 * The original song isn't on any source (music/strict.ts): nothing is played. Carries the closest
 * versions so /play can offer them as buttons (the dashboard shows the message only).
 */
export class NotOriginalError extends UserError {
  constructor(readonly songLabel: string, readonly choices: { track: Track; source: MatchSource }[]) {
    super(`Couldn't find the original of **${songLabel}**.${choices.length ? ' Pick one of the closest versions below, or try another search.' : ' Try another search.'}`);
  }
}

/** The song's own words for messages: "F.N by Lil Tjay". */
const label = (song: { title: string; author: string }) => `${escapeTitle(song.title)} by ${escapeTitle(song.author)}`;

export const MUSIC_DOWN = 'Music is unavailable right now. Try again in a minute.';

/**
 * `source`: Lavalink answered, but the music source itself failed (e.g. SoundCloud broke).
 * `client`: we couldn't talk to Lavalink at all (not connected, wrong password, timeout).
 * Either way the real error is logged.
 */
type Failure = 'source' | 'client' | null;

/**
 * Logs never carry what someone searched for or linked (docs/PRIVACY.md): the query, and its
 * URL-encoded forms (Lavalink errors can quote the request URL), become "[search]".
 */
export function scrubQuery(text: string, ...queries: string[]): string {
  let out = text;
  for (const q of queries) {
    for (const form of [q, encodeURIComponent(q), encodeURIComponent(q).replace(/%20/g, '+')]) {
      if (form.length >= 2) out = out.split(form).join('[search]');
    }
  }
  return out;
}

/** What a search was, for logs: the source, never the words. */
const searchKind = (source?: string) => (source ? `${source.replace(/\[.*$/, '')} search` : 'link');

export async function search(player: Player, query: string, user: User, source?: string): Promise<{ tracks: Track[]; playlist?: string; failure: Failure; previews?: number; error?: string }> {
  const what = source ? `${source}:${query}` : query;
  // YouTube switched off in Lavalink (YOUTUBE_ENABLED=false): nothing to search, not an error
  if (source === YTM && !player.node.info?.sourceManagers?.includes('youtube')) return { tracks: [], failure: null };
  try {
    // lavalink-client passes an unknown source (scsearch[0,20]) through to Lavalink as the prefix
    const res = await player.search(source ? { query, source: source as 'scsearch' } : { query }, user);
    if (res.loadType === 'error') {
      const ex = (res as { exception?: { message?: string | null; cause?: string; severity?: string } | null }).exception;
      // The error type only: the words searched are blanked (it also feeds the YouTube-blocked note)
      const error = scrubQuery(`${ex?.message ?? 'unknown'}${ex?.cause ? ` (${ex.cause.split('\n')[0]})` : ''}`, query, what);
      logError('music search', new Error(`Lavalink couldn't load a ${searchKind(source)}: ${error}`));
      return { tracks: [], failure: 'source', error };
    }
    if (res.loadType === 'empty') return { tracks: [], failure: null };
    // SoundCloud previews report the full length but stop after 30 seconds: never queue them
    const all = res.tracks as Track[];
    const tracks = all.filter((t) => !isPreviewOnly(t));
    return { tracks, playlist: res.loadType === 'playlist' ? res.playlist?.name ?? undefined : undefined, failure: null, previews: all.length - tracks.length };
  } catch (err) {
    logError(`music search (${searchKind(source)})`, new Error(scrubQuery(err instanceof Error ? `${err.name}: ${err.message}` : String(err), query, what)));
    return { tracks: [], failure: 'client' };
  }
}

/** /play's searches, with the user as requester (resolve.ts). */
const searcher = (player: Player, user: User): Searcher => (query, source) => search(player, query, user, source);

/** The link players see for a Spotify song: the Spotify page (never a YouTube URL). */
const spotifyLink = (song: Track) => (song.info.sourceName === 'spotify' || /open\.spotify\.com/.test(song.info.uri ?? '') ? song.info.uri ?? undefined : undefined);

/**
 * Plain text submitted without picking a suggestion. With Spotify keys: the top suggestion, found on
 * YouTube Music or SoundCloud. Without (or if Spotify search fails): YouTube Music's top result, else SoundCloud's.
 */
export async function topResult(player: Player, query: string, user: User): Promise<Found> {
  // Our own suggestion text ("Title - Artist [m:ss]") typed or pasted without picking it: match on its parts
  const parsed = parseSuggestion(query);
  if (parsed) return fromParsed(player, parsed, user);
  if (spotifyEnabled()) {
    // The same order as the suggestions: Spotify re-ranked by popularity
    const song = (await spotifySongs(query, { deadlineMs: 6_000, log: true }))[0];
    if (song) {
      return { tracks: [await single(player, user, song.info, spotifyLink(song), query)] };
    }
  }
  if (spotifyEnabled()) logInfo('music ranking', 'Spotify found nothing in time for a search; searching YouTube Music / SoundCloud');
  const top = await findText(searcher(player, user), query);
  if (top === 'client') throw new UserError(MUSIC_DOWN);
  if (top === 'source') throw new UserError(SEARCH_DOWN);
  if (!top) throw new UserError(`Nothing found for **${escapeTitle(query.slice(0, 80))}**.`);
  return { tracks: [top] };
}

/**
 * A suggestion's text, parsed: the same song on Spotify (for its ISRC and link) when there's a close
 * match, then found on YouTube Music / SoundCloud. Never searches the literal "[3:25]".
 */
async function fromParsed(player: Player, song: SongInfo, user: User): Promise<Found> {
  const onSpotify = spotifyEnabled() ? pickMatch(song, await spotifySongs(`${song.title} ${song.author}`, { deadlineMs: 6_000 })) : null;
  const target = onSpotify && onSpotify.quality !== 'loose' ? onSpotify.track : null;
  return { tracks: [await single(player, user, target?.info ?? song, target ? spotifyLink(target) : undefined, song.title)] };
}

/** One song, strictly: the original, or a NotOriginalError with the closest versions to pick from. */
async function single(player: Player, user: User, song: SongInfo, link: string | undefined, asked: string): Promise<Track> {
  const r = await lookupSong(searcher(player, user), song, link, { asked });
  if (r.match) return r.match.track;
  if (r.unreachable) throw new UserError(MUSIC_DOWN);
  throw new NotOriginalError(label(song), r.closest);
}

/**
 * Connects if needed, queues the tracks and starts playing. Returns the reply, or null when a single
 * song starts right away with nothing to add (the now-playing panel says it all). `next`: to the
 * front of the queue, in order (/music playnext, the dashboard's "Play next").
 */
export async function enqueue(player: Player, found: Found, opts: { next?: boolean } = {}) {
  const room = musicRules.maxQueue - player.queue.tracks.length;
  if (room <= 0) throw new UserError(`The queue is full (${musicRules.maxQueue} tracks).`);
  if (!player.connected) await player.connect();
  // Nothing playing yet: this starts right away and the panel says so
  const startsNow = !player.queue.current;
  const toAdd = found.tracks.slice(0, room);
  // Up front only when something is queued to go ahead of (otherwise it's the same as the end)
  const front = !!opts.next && player.queue.tracks.length > 0;
  await (front ? player.queue.add(toAdd, 0) : player.queue.add(toAdd));
  if (!player.playing && !player.paused) await player.play();
  // Waiting playlist songs: match the next ones now, so the next song doesn't wait for a search
  if (!startsNow) lookAhead(player);
  // The rest of a long playlist arrives later, with a line in the music channel
  if (found.more) void found.more(player).then((line) => (line ? noteInMusicChannel(player, line) : undefined)).catch((err: unknown) => logError('spotify playlist', err));

  const first = toAdd[0]!;
  // All the songs it had, when the queue's free space cut it short
  const total = Math.max(found.total ?? 0, found.tracks.length);
  const notes = [
    found.note ?? null,
    found.skipped ? `${found.skipped} song${found.skipped === 1 ? '' : 's'} couldn't be found (no original on any source) and ${found.skipped === 1 ? 'was' : 'were'} skipped.` : null,
  ].filter(Boolean);
  if (startsNow && toAdd.length === 1 && !notes.length) return null;
  const from = found.name ? ` from **${escapeTitle(found.name)}**` : '';
  const text = toAdd.length > 1
    ? total > toAdd.length
      ? `${icon('success')} Added **${toAdd.length}** of **${total}** songs${from}${front ? ' to play next' : ''} (the queue holds ${musicRules.maxQueue}).`
      : `${icon('success')} Added **${toAdd.length}** songs${from}${front ? ' to play next' : ''}.`
    : startsNow ? `${icon('success')} Playing **${escapeTitle(first.info.title)}**.`
      : `${icon('success')} Queued **${linkedTitle(first)}** · ${formatTime(first.info.duration ?? 0)} · ${front ? 'plays next' : `#${player.queue.tracks.length} in the queue`}.`;
  return embed('music').setTitle(`${titleIcon('music')} Play`).setDescription([text, ...notes.map((n) => `-# ${n}`)].join('\n'));
}

const UNREADABLE = "Couldn't read that Spotify link. Spotify doesn't let bots read private playlists, so try a public one (Spotify-made playlists like Today's Top Hits work too).";

export const SPOTIFY_ONLY_100 = `Spotify only lets OctBot read the first ${EMBED_PLAYLIST_MAX} songs of a playlist. For the whole thing, use an Apple Music or SoundCloud playlist (up to ${musicRules.maxQueue} songs).`;

export interface SongLink { title: string; author: string; duration: number; link?: string }

/** A full playlist can take Lavalink 15–45 s (pages of 100): longer than lavalink-client's 10 s request limit, so it gets its own. */
export const FULL_PLAYLIST_TIMEOUT_MS = 120_000;

/**
 * The whole playlist from Lavalink (LavaSrc's partner API), straight from its REST API with a long
 * timeout. null when it failed (logged without the link or its songs).
 */
export async function fullPlaylist(url: string, fetcher: typeof fetch = fetch): Promise<SongLink[] | null> {
  try {
    const res = await fetcher(`http://${env.LAVALINK_HOST}:${env.LAVALINK_PORT}/v4/loadtracks?identifier=${encodeURIComponent(url)}`, {
      headers: { Authorization: env.LAVALINK_PASSWORD },
      signal: AbortSignal.timeout(FULL_PLAYLIST_TIMEOUT_MS),
    });
    if (!res.ok) {
      logError('spotify playlist', new Error(`Lavalink answered ${res.status} loading a full playlist`));
      return null;
    }
    const body = (await res.json()) as { loadType?: string; data?: { tracks?: { info: { title: string; author: string; length: number; uri?: string | null } }[]; message?: string } };
    if (body.loadType !== 'playlist') {
      if (body.loadType === 'error') logInfo('spotify playlist', `full load failed: ${scrubQuery(body.data?.message ?? 'unknown', url)}`);
      return null;
    }
    return (body.data?.tracks ?? []).map((t) => ({ title: t.info.title, author: t.info.author, duration: t.info.length, link: t.info.uri ?? undefined }));
  } catch (err) {
    logInfo('spotify playlist', `full load failed (${(err as Error).name})`);
    return null;
  }
}

/**
 * The rest of a long Spotify playlist, after the embed page's first `have` songs: the whole list through
 * Lavalink (LavaSrc's partner API with an anonymous token from the spotify-tokener container), then the
 * songs after `have` are queued as waiting songs (matched as they come up), up to the queue's free space.
 * Returns the line for the music channel: how many were added, or the 100-song note when it failed.
 * Playlist contents are never logged.
 */
export async function loadRestOfPlaylist(player: Player, url: string, user: User, have: number, name: string, load: (url: string) => Promise<SongLink[] | null> = fullPlaylist): Promise<string | null> {
  const songs = await load(url);
  // Stopped (or replaced) while it loaded: nothing to add to
  const live = player.LavalinkManager?.getPlayer as ((id: string) => Player | undefined) | undefined;
  if (live && live.call(player.LavalinkManager, player.guildId) !== player) return null;
  const list = songs ?? [];
  if (list.length <= have) return `-# ${SPOTIFY_ONLY_100.replace('a playlist', `**${escapeTitle(name)}**`)}`;
  const room = musicRules.maxQueue - player.queue.tracks.length;
  if (room <= 0) return `-# The queue is full (${musicRules.maxQueue}), so the rest of **${escapeTitle(name)}** wasn't added.`;
  const requester = player.LavalinkManager.utils.getTransformedRequester(user);
  const find = searcher(player, user);
  const extra = list.slice(have, have + room).map((t) => pendingTrack({ info: { title: t.title, author: t.author, duration: t.duration }, link: t.link }, requester, find, 'spotify') as unknown as Track);
  await player.queue.add(extra);
  const left = list.length - have - extra.length;
  return `-# Added **${extra.length}** more songs from **${escapeTitle(name)}** (${have + extra.length} in all${left > 0 ? `; ${left} didn't fit, the queue holds ${musicRules.maxQueue}` : ''}).`;
}

/** Songs tried for a playlist's first track before giving up (each one with no original is skipped). */
const FIRST_TRIES = 8;

/**
 * Spotify / Apple Music: read the songs, then find each one strictly (music/strict.ts). A single song
 * whose original isn't anywhere offers the closest versions to pick from (NotOriginalError). A playlist
 * or album fills the queue's free space: its first song is found now (so it plays at once), the rest
 * wait in the queue and are found just before they play (music/lazy.ts); songs with no original are
 * dropped then. Spotify playlists come from the embed page (at most 100 songs, spotifyEmbed.ts), Spotify
 * albums from the Web API, everything else through Lavalink (LavaSrc for Apple Music).
 */
export async function fromMirror(player: Player, url: string, user: User): Promise<Found> {
  const service = mirrorService(url);
  let songs: { info: SongInfo; link?: string }[];
  let name: string | undefined;
  let spotifyCut = false;
  const collection = parseSpotifyCollection(url);
  if (collection) {
    let c;
    try {
      c = await fetchSpotifyCollection(collection.kind, collection.id, fetch, musicRules.maxQueue);
    } catch (err) {
      if (err instanceof SpotifyUnreadable) throw new UserError(UNREADABLE);
      logError('spotify embed', new Error(scrubQuery(err instanceof Error ? `${err.name}: ${err.message}` : String(err), url, collection.id)));
      throw new UserError("Couldn't reach Spotify just now. Try again in a minute.");
    }
    if (!c.tracks.length) throw new UserError(`That ${collection.kind} has no songs that can be played.`);
    songs = c.tracks.map((t) => ({ info: t, link: t.uri }));
    name = c.name;
    if (collection.kind === 'playlist' && c.tracks.length >= EMBED_PLAYLIST_MAX) spotifyCut = true;
  } else {
    const res = await search(player, url, user);
    if (res.failure === 'client') throw new UserError(MUSIC_DOWN);
    if (!res.tracks.length) throw new UserError(`Couldn't read that ${service} link. Check that it's a song, album or public playlist.`);
    songs = res.tracks.map((t) => ({ info: t.info, link: spotifyLink(t) }));
    name = res.playlist;
  }
  if (songs.length === 1 && !name) return { tracks: [await single(player, user, songs[0]!.info, songs[0]!.link, songs[0]!.info.title)] };
  const total = songs.length;
  const room = musicRules.maxQueue - player.queue.tracks.length;
  if (room <= 0) throw new UserError(`The queue is full (${musicRules.maxQueue} tracks).`);
  songs = songs.slice(0, room);

  // The first song that has an original plays now; the ones before it without one are skipped
  const find = searcher(player, user);
  let first: Track | null = null;
  let skipped = 0;
  let unreachable = 0;
  let at = 0;
  for (; at < Math.min(songs.length, FIRST_TRIES) && !first; at++) {
    const r = await lookupSong(find, songs[at]!.info, songs[at]!.link, { asked: songs[at]!.info.title });
    if (r.match) first = r.match.track;
    else if (r.unreachable) unreachable++;
    else skipped++;
  }
  if (!first) throw new UserError(unreachable ? MUSIC_DOWN : `Couldn't find the original of the first ${at} songs in that ${service} link.`);

  const requester = player.LavalinkManager.utils.getTransformedRequester(user);
  const source = service === 'Spotify' ? 'spotify' : 'applemusic';
  const rest = songs.slice(at).map((song) => pendingTrack(song, requester, find, source) as unknown as Track);
  // Covers for the waiting Spotify songs arrive in the background (the dashboard's queue shows them)
  void fillArtwork(rest).catch(() => {});
  // YouTube links are refused (NO_YOUTUBE): Apple Music and SoundCloud playlists load up to the queue's 500
  // A long Spotify playlist: the embed page's 100 play now; the rest comes in the background (or the note says why not)
  const full = spotifyCut && env.SPOTIFY_FULL_PLAYLISTS !== 'false';
  const note = spotifyCut ? (full ? 'Adding the rest of the playlist in the background.' : SPOTIFY_ONLY_100) : undefined;
  const more = full ? (p: Player) => loadRestOfPlaylist(p, url, user, songs.length, name ?? 'the playlist') : undefined;
  return { tracks: [first, ...rest], name, skipped: skipped || undefined, total: total > songs.length ? total : undefined, note, more };
}

/**
 * A typed query or a link, resolved the way /play does (YouTube links refused, Spotify needs keys,
 * only public https links). Used by /play and the web dashboard's "Add a song".
 */
export async function resolveQuery(player: Player, query: string, user: User): Promise<Found> {
  const picked = resolveChoice(query);
  if (picked === null) throw new UserError('That suggestion expired. Search for the song again.');
  if (picked) query = picked;
  const kind = classifyQuery(query);
  if (kind === 'youtube') throw new UserError(NO_YOUTUBE);
  if (kind === 'mirror' && mirrorService(query) === 'Spotify' && !(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET)) throw new UserError(NO_SPOTIFY);
  if (kind === 'unsafe' || (kind === 'direct' && !(await resolvesPublic(query)))) throw new UserError(`That link can't be played. Links must be public https addresses. ${SUPPORTED}`);
  if (kind === 'mirror') return fromMirror(player, query, user);
  if (kind === 'search') return topResult(player, query, user);
  const res = await search(player, query, user);
  if (res.failure === 'client') throw new UserError(MUSIC_DOWN);
  if (!res.tracks.length && res.previews) throw new UserError(`SoundCloud only allows a 30-second preview of that track, so it can't be played here. Try searching the song name for another version.`);
  if (!res.tracks.length) throw new UserError(`Couldn't play that link. ${SUPPORTED}`);
  const found: Found = { tracks: res.playlist ? res.tracks : [res.tracks[0]!], name: res.playlist };
  if (found.tracks.every((t) => t.info.isStream)) throw new UserError(NO_LIVE);
  found.tracks = found.tracks.filter((t) => !t.info.isStream);
  return found;
}
