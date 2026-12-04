import type { Player, Track, UnresolvedTrack } from 'lavalink-client';
import { lookupSong, type Searcher } from './resolve';
import type { SongInfo } from './sources';

/**
 * Playlist songs wait in the queue unmatched and are found (strictly, music/strict.ts) shortly before
 * they play: the songs after the current one are matched when each song starts (prefetch, from
 * manager.ts), so a 500-song playlist starts at once and doesn't run 500 searches up front.
 *
 * A waiting song is an "unresolved track" for lavalink-client: info (title, artist, length, the
 * Spotify/Apple link) and the requester, plus resolve(). Once matched it turns into the real track in
 * place (same object: shuffles, moves and the dashboard's queue keep pointing at it). If the
 * library reaches one before prefetch did (fast skipping), it calls the same resolve().
 */

/** Songs matched ahead of the one playing. */
export const lazyRules = { lookahead: 2 } as const;

export interface PendingSong { info: SongInfo; link?: string }

/** The song wasn't found anywhere (no original): dropped from the queue. */
export class SongNotFound extends Error {}
/** The sources couldn't be reached (YouTube blocked, Lavalink down): kept, tried again later. */
export class SourcesUnreachable extends Error {}

const pending = new WeakMap<object, { song: PendingSong; search: Searcher; inflight?: Promise<Track> }>();

/** A queue entry for a song that's matched later. `search` runs as the person who added it. */
export function pendingTrack(song: PendingSong, requester: unknown, search: Searcher, sourceName: string): UnresolvedTrack {
  const track = {
    info: {
      title: song.info.title,
      author: song.info.author,
      duration: song.info.duration,
      uri: song.link ?? null,
      sourceName,
      artworkUrl: song.info.artworkUrl ?? null,
      isStream: false,
      isSeekable: true,
      identifier: '',
    },
    pluginInfo: {},
    requester,
    userData: {},
    async resolve(this: UnresolvedTrack): Promise<Track> {
      const real = await matchPending(this);
      becomeTrack(this, real);
      return this as unknown as Track;
    },
  } as unknown as UnresolvedTrack;
  pending.set(track, { song, search });
  return track;
}

export const isPending = (t: unknown): t is UnresolvedTrack => !!t && pending.has(t as object);

/** A waiting song's song and link (music/snapshot.ts saves them; pendingTrack rebuilds it). */
export function pendingInfo(t: unknown): PendingSong | null {
  return t ? pending.get(t as object)?.song ?? null : null;
}

/** Finds the song (once: prefetch and the library share the search). */
export function matchPending(t: UnresolvedTrack): Promise<Track> {
  const p = pending.get(t);
  if (!p) return Promise.reject(new SongNotFound('not a pending song'));
  p.inflight ??= lookupSong(p.search, p.song.info, p.song.link, { asked: p.song.info.title }).then((r) => {
    if (r.match) return r.match.track;
    if (r.unreachable) throw new SourcesUnreachable('sources unreachable');
    throw new SongNotFound('no original');
  });
  // A failed lookup can be tried again (sources back up); a found or not-found answer stays
  p.inflight.catch((err: unknown) => {
    if (err instanceof SourcesUnreachable) delete p.inflight;
  });
  return p.inflight;
}

/** Turns the waiting entry into the real track, keeping who added it and the Spotify/Apple cover. */
function becomeTrack(t: UnresolvedTrack, real: Track): void {
  const requester = t.requester;
  const art = t.info?.artworkUrl ?? null;
  pending.delete(t);
  for (const key of Object.keys(t)) delete (t as unknown as Record<string, unknown>)[key];
  for (const sym of Object.getOwnPropertySymbols(t)) delete (t as unknown as Record<symbol, unknown>)[sym];
  // A copy of info: the matched track's own object isn't changed
  Object.assign(t, real, { requester: requester ?? real.requester, info: { ...real.info, artworkUrl: art ?? real.info.artworkUrl ?? null } });
}

/* ── Cover art for waiting Spotify songs ──────────────────────────────────────────────────── */

/**
 * Spotify's embed page has no per-song images and Spotify refuses our app's batch look-ups (403), so
 * each waiting song's cover is read from Spotify's oEmbed (no key, only the track's link is sent), a
 * few at a time in the background. Never blocks playback or matching; at most `max` songs a call (the
 * dashboard lists 100), more as songs start (manager.lookAhead).
 */
export const artRules = { max: 100, concurrency: 4, timeoutMs: 4_000, cacheMax: 2_000 } as const;

const artCache = new Map<string, string | null>();
const artBusy = new WeakSet<object>();
const spotifyTrackId = (link: string | null | undefined) => /^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]+)/.exec(link ?? '')?.[1] ?? null;

/** A Spotify track's cover (about 300 px), null when it has none; undefined when Spotify couldn't be reached (not cached). */
export async function spotifyArtwork(link: string, fetcher: typeof fetch = fetch): Promise<string | null | undefined> {
  const id = spotifyTrackId(link);
  if (!id) return null;
  if (artCache.has(id)) return artCache.get(id)!;
  let url: string | null = null;
  try {
    const res = await fetcher(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`, { signal: AbortSignal.timeout(artRules.timeoutMs) });
    if (!res.ok) {
      if (res.status !== 404) return undefined;
    } else {
      const j = (await res.json()) as { thumbnail_url?: unknown };
      if (typeof j.thumbnail_url === 'string' && j.thumbnail_url.startsWith('https://')) url = j.thumbnail_url;
    }
  } catch {
    return undefined;
  }
  if (artCache.size >= artRules.cacheMax) artCache.delete(artCache.keys().next().value!);
  artCache.set(id, url);
  return url;
}

/**
 * Fills in the cover of waiting Spotify songs among `tracks` (the first `max` that need one). Sets
 * info.artworkUrl on the same object, and only while the song is still waiting: a matched song has
 * its cover already (becomeTrack), and a dropped one doesn't matter. Returns how many were filled.
 */
export async function fillArtwork(tracks: readonly unknown[], fetcher: typeof fetch = fetch): Promise<number> {
  const todo = tracks
    .filter((t): t is UnresolvedTrack => isPending(t) && !t.info.artworkUrl && !artBusy.has(t) && !!spotifyTrackId(t.info.uri))
    .slice(0, artRules.max);
  for (const t of todo) artBusy.add(t);
  let next = 0;
  let filled = 0;
  const worker = async () => {
    while (next < todo.length) {
      const t = todo[next++]!;
      const url = await spotifyArtwork(t.info.uri!, fetcher);
      artBusy.delete(t);
      if (url && isPending(t)) {
        t.info.artworkUrl = url;
        filled++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(artRules.concurrency, todo.length) }, worker));
  return filled;
}

/** Tests only. */
export function clearArtCache(): void {
  artCache.clear();
}

/**
 * Matches the next waiting songs (up to `lookahead` of them). Songs with no original anywhere are
 * removed from the queue; returns how many. Songs moved or removed meanwhile are left alone.
 */
export async function prefetch(player: Player, lookahead: number = lazyRules.lookahead): Promise<number> {
  const next = player.queue.tracks.slice(0, lookahead).filter(isPending);
  let dropped = 0;
  await Promise.all(next.map(async (t) => {
    try {
      const real = await matchPending(t);
      if (isPending(t)) becomeTrack(t, real);
    } catch (err) {
      if (!(err instanceof SongNotFound)) return; // unreachable: stays, tried again when it comes up
      const at = player.queue.tracks.indexOf(t as unknown as Track);
      if (at >= 0) {
        await player.queue.splice(at, 1);
        dropped++;
      }
    }
  }));
  return dropped;
}
