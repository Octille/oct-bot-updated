import type { Track } from 'lavalink-client';
import { isPreviewOnly, mainArtist, matchRules, rankSearch, type MatchQuality, type SongInfo } from './sources';
import { closestVersions, strictPick } from './strict';
import { noteLookup } from '../services/commandStats';
import { noteYouTubeError, noteYouTubeSearchOk, youtubeUsable } from './youtube';

/**
 * Turns a song (from Spotify/Apple, or typed text) into something playable: YouTube Music first
 * (ytmsearch), SoundCloud as the fallback when YouTube has no good match, fails or is blocked.
 * The search function is passed in, so /play (with the user as requester) and the playback-error
 * fallback (manager.ts) share this, and tests can feed recorded results.
 */

/** `source`: the source failed (logged by the searcher). `client`: Lavalink itself is unreachable. */
export type SearchFailure = 'source' | 'client' | null;
export type Searcher = (query: string, source: string) => Promise<{ tracks: Track[]; failure: SearchFailure; error?: string }>;

/** SoundCloud search with more results than the default 10 (lavaplayer's scsearch[offset,limit]). */
export const SC_MATCH = `scsearch[0,${matchRules.candidates}]`;
export const YTM = 'ytmsearch';

/** What a matched track remembers (Track.userData): the song it stands for, and the link players see. */
export interface MatchData { song: SongInfo; link?: string }

const playable = (tracks: Track[]) => tracks.filter((t) => !t.info.isStream && !isPreviewOnly(t));

function tag(track: Track, song: SongInfo, link?: string): Track {
  const match: MatchData = { song: { title: song.title, author: song.author, duration: song.duration }, ...(link ? { link } : {}) };
  track.userData = { ...(track.userData ?? {}), match: match as unknown as Record<string, string> };
  return track;
}

export const matchData = (t: Track): MatchData | undefined => (t.userData as { match?: MatchData } | undefined)?.match;

async function youtubeSearch(search: Searcher, query: string, source: string = YTM): Promise<Track[] | null> {
  if (!youtubeUsable()) return null;
  const res = await search(query, source);
  if (res.failure === 'source') {
    noteYouTubeError(res.error ?? 'search failed', Date.now(), 'search');
    return null;
  }
  if (!res.failure) noteYouTubeSearchOk();
  return res.failure ? null : playable(res.tracks);
}

/** Where a matched track came from (for the closest-version buttons and the daily lookup counts). */
export type MatchSource = 'isrc' | 'ytmusic' | 'youtube' | 'soundcloud';
export const YT = 'ytsearch';

export interface Lookup {
  /** The song itself, or null when no upload passed the strict rules (music/strict.ts). */
  match: { track: Track; source: MatchSource } | null;
  /** When there's no match: the closest versions (remixes, live takes…), for the user to pick from. */
  closest: { track: Track; source: MatchSource }[];
  /** Lavalink itself couldn't be reached. */
  unreachable: boolean;
}

/**
 * A song, strictly: its ISRC on YouTube Music, then "artist title" on YouTube Music, then YouTube,
 * then SoundCloud. A result counts only if it's the same song (same title, one of the artists, ±7 s,
 * no version nobody asked for: strict.ts). Nothing else is ever played silently: when no source has
 * it, the closest versions come back for the user to choose. `asked`: what the user typed (so a
 * search for "... remix" may get a remix).
 */
export async function lookupSong(search: Searcher, song: SongInfo, link?: string, opts: { youtube?: boolean; asked?: string } = {}): Promise<Lookup> {
  const asked = opts.asked ?? '';
  const query = `${mainArtist(song.author)} ${song.title}`;
  const pool: { track: Track; source: MatchSource }[] = [];
  const found = (track: Track, source: MatchSource): Lookup => {
    noteLookup(source);
    return { match: { track: tag(track, song, link), source }, closest: [], unreachable: false };
  };
  const steps: { source: MatchSource; run: () => Promise<Track[] | null> }[] = [];
  if (opts.youtube !== false) {
    if (song.isrc) steps.push({ source: 'isrc', run: () => youtubeSearch(search, `"${song.isrc}"`, YTM) });
    steps.push({ source: 'ytmusic', run: () => youtubeSearch(search, query, YTM) });
    steps.push({ source: 'youtube', run: () => youtubeSearch(search, query, YT) });
  }
  let unreachable = false;
  for (const step of steps) {
    const tracks = await step.run();
    if (!tracks) continue;
    const hit = strictPick(song, tracks, asked);
    if (hit) return found(hit, step.source);
    pool.push(...tracks.map((track) => ({ track, source: step.source })));
  }
  const sc = await search(query, SC_MATCH);
  if (sc.failure === 'client') unreachable = true;
  const scTracks = sc.failure ? [] : playable(sc.tracks);
  const scHit = strictPick(song, scTracks, asked);
  if (scHit) return found(scHit, 'soundcloud');
  pool.push(...scTracks.map((track) => ({ track, source: 'soundcloud' as const })));
  noteLookup('none');
  const closest = closestVersions(song, pool.map((p) => p.track)).map((t) => ({ track: tag(t, song, link), source: pool.find((p) => p.track === t)!.source }));
  return { match: null, closest, unreachable: unreachable && !pool.length };
}

/** The song itself or null (or 'client' when Lavalink is unreachable). For callers that never offer choices (the playback fallback). */
export async function findSong(search: Searcher, song: SongInfo, link?: string, opts: { youtube?: boolean; asked?: string } = {}): Promise<{ track: Track; quality: MatchQuality } | null | 'client'> {
  const r = await lookupSong(search, song, link, opts);
  if (r.match) return { track: r.match.track, quality: 'exact' };
  return r.unreachable ? 'client' : null;
}

/** Typed text without Spotify: YouTube Music's best-ranked result, else SoundCloud's. 'client' / 'source' when both fail. */
export async function findText(search: Searcher, query: string): Promise<Track | null | 'client' | 'source'> {
  const yt = await youtubeSearch(search, query);
  const ytTop = yt ? rankSearch(query, yt).ranked[0]?.track : undefined;
  if (ytTop) return ytTop;
  const sc = await search(query, 'scsearch');
  if (sc.failure) return sc.failure;
  return rankSearch(query, playable(sc.tracks)).ranked[0]?.track ?? null;
}
