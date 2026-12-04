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
      artworkUrl: null,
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

/** Turns the waiting entry into the real track, keeping who added it. */
function becomeTrack(t: UnresolvedTrack, real: Track): void {
  const requester = t.requester;
  pending.delete(t);
  for (const key of Object.keys(t)) delete (t as unknown as Record<string, unknown>)[key];
  for (const sym of Object.getOwnPropertySymbols(t)) delete (t as unknown as Record<symbol, unknown>)[sym];
  Object.assign(t, real, { requester: requester ?? real.requester });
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
