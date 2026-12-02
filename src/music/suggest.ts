import type { Track } from 'lavalink-client';
import { formatTime } from './panel';
import { coreTitle, isPreviewOnly, mainArtist, normalize, rankSearch, type SongInfo } from './sources';
import { logInfo } from '../lib/logger';
import { lavalink, nodeReady } from './manager';
import { env } from '../config/env';

/** Spotify search and links need the app keys (Lavalink's LavaSrc reads the same ones). */
export const spotifyEnabled = () => !!(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET);

/**
 * /play autocomplete. With Spotify keys: Spotify's catalog, re-ranked by popularity (Deezer's public
 * rank, since Spotify no longer gives apps one); picking one finds that exact song on SoundCloud (play.ts). Without them, or when
 * Spotify search fails: SoundCloud results, ranked like a submitted search.
 * Discord drops an autocomplete reply after ~3 s, so results are cached per query, the same query
 * is never searched twice at once, and a slow search answers with what's cached instead of failing.
 */
export const suggestRules = {
  minChars: 2,
  max: 10,
  cacheMs: 60_000,
  /** Answer by then; the search keeps going and fills the cache for the next keystroke. */
  deadlineMs: 2_200,
  /** Suggestion values longer than Discord's 100 characters become a short key, valid this long. */
  keyMs: 10 * 60_000,
  /** A search still running after this is abandoned, so a hung request can't block its query. */
  giveUpMs: 10_000,
  maxCached: 500,
} as const;

export type SuggestSource = 'spsearch' | 'scsearch';
type Search = (query: string, source: SuggestSource) => Promise<Track[]>;

const cache = new Map<string, { at: number; tracks: Track[] }>();
const inflight = new Map<string, Promise<Track[]>>();
const keys = new Map<string, { uri: string; at: number }>();
let keySeq = 0;

export const normalizeQuery = (q: string) => q.trim().toLowerCase().replace(/\s+/g, ' ');

/** A search on any connected node, without a player (nobody is in voice yet). */
const nodeSearch: Search = async (query, source) => {
  const node = lavalink()?.nodeManager.leastUsedNodes()[0];
  if (!node || !nodeReady()) return [];
  const res = await node.search({ query, source }, null);
  if (res.loadType !== 'search' && res.loadType !== 'track') return [];
  return (res.tracks as Track[]).filter((t) => !t.info.isStream && !isPreviewOnly(t));
};

function prune(now: number): void {
  if (cache.size > suggestRules.maxCached) for (const [k, v] of cache) if (now - v.at > suggestRules.cacheMs) cache.delete(k);
  for (const [k, v] of keys) if (now - v.at > suggestRules.keyMs) keys.delete(k);
}

/** Cached results for a query (fresh within cacheMs), sharing one search between concurrent callers. */
export async function cachedSearch(query: string, source: SuggestSource, search: Search = nodeSearch, now = Date.now()): Promise<Track[]> {
  const key = `${source}|${normalizeQuery(query)}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < suggestRules.cacheMs) return hit.tracks;
  let pending = inflight.get(key);
  if (!pending) {
    let timer: NodeJS.Timeout | undefined;
    pending = Promise.race([
      search(query, source),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('search timed out')), suggestRules.giveUpMs); }),
    ])
      .then((tracks) => {
        cache.set(key, { at: Date.now(), tracks });
        prune(Date.now());
        return tracks;
      })
      .finally(() => {
        clearTimeout(timer);
        inflight.delete(key);
      });
    inflight.set(key, pending);
  }
  return pending;
}

/** The best cached results while a search is slow: this query (even stale), else the longest cached prefix of it. */
function fallback(query: string, source: SuggestSource): Track[] {
  const key = `${source}|${normalizeQuery(query)}`;
  const exact = cache.get(key);
  if (exact) return exact.tracks;
  let best: { len: number; tracks: Track[] } | null = null;
  for (const [k, v] of cache) if (key.startsWith(k) && k.length > (best?.len ?? 0)) best = { len: k.length, tracks: v.tracks };
  return best?.tracks ?? [];
}

/** A suggestion's value: the track's URL, or a short key when the URL is too long for Discord. */
export function choiceValue(uri: string, now = Date.now()): string {
  if (uri.length <= 100) return uri;
  const key = `sc:${(++keySeq).toString(36)}`;
  keys.set(key, { uri, at: now });
  return key;
}

/** The URL behind a short key; undefined when the value isn't a key, null when the key expired. */
export function resolveChoice(value: string, now = Date.now()): string | null | undefined {
  if (!/^sc:[0-9a-z]+$/.test(value)) return undefined;
  const k = keys.get(value);
  return k && now - k.at <= suggestRules.keyMs ? k.uri : null;
}

/**
 * Reads our own suggestion text back ("Title - Artist [m:ss]", see choiceName), for when it's
 * submitted as text instead of picked. The last " - " splits title from artist (titles can contain one).
 */
export function parseSuggestion(text: string): SongInfo | null {
  const m = /^(.+) - (.+?) \[(\d{1,3}):([0-5]\d)\]$/.exec(text.trim());
  if (!m) return null;
  const title = m[1]!.replace(/…$/, '').trim();
  const author = m[2]!.trim();
  if (!title || !author) return null;
  return { title, author, duration: (Number(m[3]) * 60 + Number(m[4])) * 1000 };
}

/** "Title - Artist [m:ss]" (artist = uploader for SoundCloud), shortening the title to fit Discord's 100 characters. */
export function choiceName(t: Track): string {
  const tail = ` - ${t.info.author} [${t.info.duration ? formatTime(t.info.duration) : '?'}]`.slice(0, 60);
  const room = 100 - tail.length;
  const title = t.info.title.length > room ? `${t.info.title.slice(0, room - 1)}…` : t.info.title;
  return title + tail;
}

/** Results for one source within `deadlineMs`: fresh or shared search, else what's cached. Never throws. */
async function within(q: string, source: SuggestSource, search: Search, deadlineMs: number): Promise<Track[]> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      cachedSearch(q, source, search),
      new Promise<Track[]>((resolve) => { timer = setTimeout(() => resolve(fallback(q, source)), deadlineMs); }),
    ]);
  } catch {
    return fallback(q, source);
  } finally {
    clearTimeout(timer);
  }
}

/** The same song listed twice by Spotify (single and album release): same title, artist and length to the second. */
function dedupe(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  return tracks.filter((t) => {
    const k = `${normalizeQuery(t.info.title)}|${normalizeQuery(t.info.author)}|${Math.round((t.info.duration ?? 0) / 1000)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* ── Popularity: Deezer's public search has a `rank` per track (no key needed) ─────────────────── */

export interface Popularity { title: string; artist: string; rank: number }
type Ranker = (query: string) => Promise<Popularity[]>;

const deezerRanks: Ranker = async (query) => {
  const res = await fetch(`https://api.deezer.com/search?${new URLSearchParams({ q: query, limit: '25' })}`, { signal: AbortSignal.timeout(suggestRules.giveUpMs) });
  if (!res.ok) return [];
  const body = (await res.json()) as { data?: { title?: string; artist?: { name?: string }; rank?: number }[] };
  return (body.data ?? [])
    .filter((d) => d.title && d.artist?.name && typeof d.rank === 'number')
    .map((d) => ({ title: d.title!, artist: d.artist!.name!, rank: d.rank! }));
};

const rankCache = new Map<string, { at: number; ranks: Popularity[] }>();
const rankInflight = new Map<string, Promise<Popularity[]>>();

/** Popularity for a query within `deadlineMs` (cached 60 s, one lookup per query at a time); [] when slow or down. */
async function ranksWithin(query: string, ranker: Ranker, deadlineMs: number): Promise<Popularity[]> {
  const key = normalizeQuery(query);
  const now = Date.now();
  const hit = rankCache.get(key);
  if (hit && now - hit.at < suggestRules.cacheMs) return hit.ranks;
  let pending = rankInflight.get(key);
  if (!pending) {
    pending = ranker(query)
      .then((ranks) => {
        rankCache.set(key, { at: Date.now(), ranks });
        if (rankCache.size > suggestRules.maxCached) for (const [k, v] of rankCache) if (Date.now() - v.at > suggestRules.cacheMs) rankCache.delete(k);
        return ranks;
      })
      .finally(() => rankInflight.delete(key));
    rankInflight.set(key, pending);
  }
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([pending, new Promise<Popularity[]>((resolve) => { timer = setTimeout(() => resolve(hit?.ranks ?? []), deadlineMs); })]);
  } catch {
    return hit?.ranks ?? [];
  } finally {
    clearTimeout(timer);
  }
}

/** Popularity this close (as a share of the higher one) counts as a tie, and Spotify's order decides. */
export const POPULARITY_TIE = 0.03;

export interface Ranking { track: Track; tier: number; popularity: number }

/**
 * Spotify's results, most popular first among those that match the query. Spotify no longer gives
 * apps its popularity number, so popularity is the song's rank on Deezer (same title and main
 * artist; titles compared without credits or release tags, see coreTitle). How well a result
 * matches, best first: its whole title was typed ("alone alan walker" → "Alone", not "Alone, Pt. II";
 * "fell in luv" → "Fell In Luv (feat. Bryson Tiller)"); at least half the typed words are in its title
 * or artist; neither. Within each group, most popular first; popularity within POPULARITY_TIE of the
 * leader is a tie, settled by Spotify's order (as are songs Deezer doesn't know). Without popularity
 * data: Spotify's order.
 */
export function rankByPopularity(tracks: Track[], ranks: Popularity[], query = ''): Ranking[] {
  const key = (title: string, artist: string) => `${normalize(coreTitle(title, query))}|${normalize(mainArtist(artist))}`;
  const best = new Map<string, number>();
  for (const r of ranks) {
    const k = key(r.title, r.artist);
    best.set(k, Math.max(best.get(k) ?? 0, r.rank));
  }
  const words = normalize(query).split(' ').filter((w) => w.length > 1 || /\d/.test(w));
  const typed = new Set(words);
  const tier = (t: Track) => {
    if (!words.length) return 1;
    const hay = new Set(normalize(`${t.info.title} ${t.info.author}`).split(' '));
    if (words.filter((w) => hay.has(w)).length / words.length < 0.5) return 0;
    const titleWords = normalize(coreTitle(t.info.title, query)).split(' ').filter(Boolean);
    return titleWords.length && titleWords.every((w) => typed.has(w)) ? 2 : 1;
  };
  const scored = tracks.map((track, i) => ({ track, i, tier: tier(track), popularity: best.get(key(track.info.title, track.info.author)) ?? 0 }));
  if (!ranks.length) return scored.map(({ track, tier: t, popularity }) => ({ track, tier: t, popularity }));
  const out: Ranking[] = [];
  for (const t of [2, 1, 0]) {
    // Non-matches keep Spotify's order; matches go by popularity, near-ties by Spotify's order
    const group = scored.filter((x) => x.tier === t).sort((a, b) => (t ? b.popularity - a.popularity : 0) || a.i - b.i);
    while (group.length) {
      const lead = group[0]!.popularity;
      const tied = t && lead > 0 ? group.filter((x) => x.popularity >= lead * (1 - POPULARITY_TIE)) : [group[0]!];
      for (const x of tied.sort((a, b) => a.i - b.i)) {
        out.push({ track: x.track, tier: x.tier, popularity: x.popularity });
        group.splice(group.indexOf(x), 1);
      }
    }
  }
  return out;
}

export function rerankByPopularity(tracks: Track[], ranks: Popularity[], query = ''): Track[] {
  if (!ranks.length || !tracks.length) return tracks;
  return rankByPopularity(tracks, ranks, query).map((r) => r.track);
}

/** One line for the log: where results came from and why the top ones are on top. */
/** How a submitted search was ranked, for tuning: the source, result count and top tiers; never the words or the songs (docs/PRIVACY.md). */
export function describeRanking(source: string, ranked: Ranking[]): string {
  const top = ranked.slice(0, 3).map((r) => `tier ${r.tier}/popularity ${r.popularity || '?'}`);
  return `via ${source}: ${ranked.length} result${ranked.length === 1 ? '' : 's'}${top.length ? ` (top: ${top.join(', ')})` : ''}`;
}

/**
 * Spotify songs for a query, deduplicated and re-ranked by popularity, within `deadlineMs`. Never throws.
 * `log`: note the source and the top results' scores (for submitted searches, not every keystroke).
 */
export async function spotifySongs(query: string, opts: { search?: Search; ranker?: Ranker; deadlineMs?: number; log?: boolean } = {}): Promise<Track[]> {
  const { search = nodeSearch, ranker = deezerRanks, deadlineMs = suggestRules.deadlineMs } = opts;
  const [songs, ranks] = await Promise.all([within(query, 'spsearch', search, deadlineMs), ranksWithin(query, ranker, deadlineMs)]);
  const ranked = rankByPopularity(dedupe(songs), ranks, query);
  if (opts.log) logInfo('music ranking', describeRanking(ranks.length ? 'Spotify + Deezer popularity' : 'Spotify (no popularity in time)', ranked));
  return ranked.map((r) => r.track);
}

/** Autocomplete choices for what the user has typed so far. Never throws. */
export async function suggest(
  input: string,
  opts: { search?: Search; ranker?: Ranker; spotify?: boolean; deadlineMs?: number } = {},
): Promise<{ name: string; value: string }[]> {
  const { search = nodeSearch, ranker = deezerRanks, spotify = spotifyEnabled(), deadlineMs = suggestRules.deadlineMs } = opts;
  const q = input.trim();
  if (q.length < suggestRules.minChars || /^https?:\/\//i.test(q) || /^spotify:/i.test(q)) return [];
  const started = Date.now();
  let tracks: Track[] = [];
  if (spotify) tracks = (await spotifySongs(q, { search, ranker, deadlineMs })).slice(0, suggestRules.max);
  if (!tracks.length) {
    // No Spotify keys, or Spotify found nothing / failed in time: SoundCloud with whatever time is left
    const left = deadlineMs - (Date.now() - started);
    const sc = left > 200 ? await within(q, 'scsearch', search, left) : fallback(q, 'scsearch');
    tracks = rankSearch(q, sc).ranked.slice(0, suggestRules.max).map((r) => r.track);
    if (spotify) logInfo('music ranking', `autocomplete fell back to SoundCloud (Spotify gave nothing within ${deadlineMs} ms)`);
  }
  return tracks.filter((t) => t.info.uri).map((t) => ({ name: choiceName(t), value: choiceValue(t.info.uri!) }));
}

/** Tests only. */
export function clearSuggestCache(): void {
  cache.clear();
  inflight.clear();
  rankCache.clear();
  rankInflight.clear();
  keys.clear();
}
