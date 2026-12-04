import { env } from '../config/env';
import { logInfo } from '../lib/logger';
import { normalize } from './sources';
import { rejection } from './strict';

/**
 * Lyrics from LRCLIB (https://lrclib.net), for /lyrics, the panel's Lyrics button and the dashboard.
 * Looked up by the track's metadata (/api/get), else a search (/api/search) checked with /play's
 * strict rules: same title, one of the artists, ±7 s. Synced lyrics preferred, plain otherwise.
 * Cached in memory for 30 minutes; lyric text is never stored or logged. LYRICS_ENABLED=false turns it off.
 */
export const lyricsRules = {
  base: 'https://lrclib.net/api',
  userAgent: 'OctBot/1.0 (https://octbot.xyz)',
  timeoutMs: 5_000,
  cacheMs: 30 * 60_000,
  cacheMax: 300,
} as const;

export interface SyncedLine { timeMs: number; text: string }
export interface Lyrics {
  trackName: string;
  artistName: string;
  synced: SyncedLine[] | null;
  plain: string | null;
  instrumental: boolean;
  source: 'LRCLIB';
}
/** found: lyrics (or an instrumental); none: no confident match; error: LRCLIB couldn't be reached. */
export type LyricsResult = { kind: 'found'; lyrics: Lyrics } | { kind: 'none' } | { kind: 'error' };

/** What we know about the song (duration in ms; 0 when unknown). */
export interface SongMeta { title: string; author: string; album?: string | null; duration: number }

interface LrclibTrack {
  trackName: string; artistName: string; albumName?: string | null; duration: number;
  instrumental: boolean; plainLyrics: string | null; syncedLyrics: string | null;
}

export const lyricsEnabled = () => env.LYRICS_ENABLED !== 'false';

/** "[01:02.34] line" → { timeMs: 62340, text: 'line' }; lines without a time are dropped. */
export function parseLrc(lrc: string): SyncedLine[] {
  const out: SyncedLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const m = /^\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]\s?(.*)$/.exec(raw.trim());
    if (!m) continue;
    const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
    out.push({ timeMs: (Number(m[1]) * 60 + Number(m[2])) * 1000 + frac, text: m[4]!.trim() });
  }
  return out;
}

function toLyrics(t: LrclibTrack): Lyrics {
  const synced = t.syncedLyrics ? parseLrc(t.syncedLyrics) : null;
  return {
    trackName: t.trackName,
    artistName: t.artistName,
    synced: synced?.length ? synced : null,
    plain: t.plainLyrics?.trim() || null,
    instrumental: !!t.instrumental,
    source: 'LRCLIB',
  };
}

/** The same song by /play's strict rules (title, an artist, ±7 s), and it has something to show. */
function confident(song: SongMeta, t: LrclibTrack): boolean {
  if (rejection(song, { title: t.trackName, author: t.artistName, duration: Math.round(t.duration * 1000) }, song.title) !== null) return false;
  return t.instrumental || !!t.syncedLyrics || !!t.plainLyrics;
}

/* ── Cache (LRU by insertion order) ───────────────────────────────────────────────────── */

const cache = new Map<string, { at: number; result: LyricsResult }>();
const keyOf = (s: SongMeta) => `${normalize(s.title)}|${normalize(s.author)}|${Math.round(s.duration / 1000)}`;

function cached(key: string, now: number): LyricsResult | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (now - hit.at > lyricsRules.cacheMs) {
    cache.delete(key);
    return undefined;
  }
  // Recently used goes to the back
  cache.delete(key);
  cache.set(key, hit);
  return hit.result;
}

function remember(key: string, result: LyricsResult, now: number): void {
  if (result.kind === 'error') return; // try again next time
  cache.set(key, { at: now, result });
  while (cache.size > lyricsRules.cacheMax) cache.delete(cache.keys().next().value!);
}

/** Tests only. */
export function clearLyricsCache(): void {
  cache.clear();
}

/* ── LRCLIB ───────────────────────────────────────────────────────────────────────────── */

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

async function call(path: string, params: Record<string, string>, fetcher: Fetch): Promise<unknown | null | 'error'> {
  const url = `${lyricsRules.base}${path}?${new URLSearchParams(params)}`;
  try {
    const res = await fetcher(url, { headers: { 'User-Agent': lyricsRules.userAgent }, signal: AbortSignal.timeout(lyricsRules.timeoutMs) });
    if (res.status === 404) return null;
    if (!res.ok) {
      logInfo('lyrics', `LRCLIB answered ${res.status}`);
      return 'error';
    }
    return await res.json();
  } catch (err) {
    logInfo('lyrics', `LRCLIB unreachable (${(err as Error).name})`);
    return 'error';
  }
}

/** Lyrics for a song: exact lookup first, then a checked search. One try each, never a retry loop. */
export async function findLyrics(song: SongMeta, fetcher: Fetch = fetch as unknown as Fetch, now = Date.now()): Promise<LyricsResult> {
  const key = keyOf(song);
  const hit = cached(key, now);
  if (hit) return hit;

  const params: Record<string, string> = { track_name: song.title, artist_name: song.author };
  if (song.album) params.album_name = song.album;
  if (song.duration > 0) params.duration = String(Math.round(song.duration / 1000));
  const exact = await call('/get', params, fetcher);
  let result: LyricsResult;
  if (exact === 'error') {
    result = { kind: 'error' };
  } else if (exact && confident(song, exact as LrclibTrack)) {
    result = { kind: 'found', lyrics: toLyrics(exact as LrclibTrack) };
  } else {
    const found = await call('/search', { track_name: song.title, artist_name: song.author }, fetcher);
    if (found === 'error') result = { kind: 'error' };
    else {
      const list = Array.isArray(found) ? (found as LrclibTrack[]) : [];
      // Synced first, then the closest length
      const best = list.filter((t) => confident(song, t))
        .sort((a, b) => Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics) || Math.abs(a.duration * 1000 - song.duration) - Math.abs(b.duration * 1000 - song.duration))[0];
      result = best ? { kind: 'found', lyrics: toLyrics(best) } : { kind: 'none' };
    }
  }
  remember(key, result, now);
  return result;
}

/** The lyric text to page through: synced lines without their times, else the plain text. */
export function lyricText(l: Lyrics): string {
  return l.synced ? l.synced.map((x) => x.text).join('\n') : (l.plain ?? '');
}

/** Pages of whole lines, each at most `max` characters (Discord's text limits). */
export function pageLyrics(text: string, max = 1_800): string[] {
  const pages: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    const piece = line.length > max ? `${line.slice(0, max - 1)}…` : line;
    if (cur && cur.length + 1 + piece.length > max) {
      pages.push(cur);
      cur = piece;
    } else cur = cur ? `${cur}\n${piece}` : piece;
  }
  if (cur.trim()) pages.push(cur);
  return pages.length ? pages : [''];
}

/**
 * Free text without a picked suggestion ("lose yourself"): LRCLIB's search, taking the first result
 * whose whole title was typed (and, when the text names more than the title, its artist too).
 */
export async function findLyricsByText(text: string, fetcher: Fetch = fetch as unknown as Fetch, now = Date.now()): Promise<LyricsResult> {
  const key = `q:${normalize(text)}`;
  const hit = cached(key, now);
  if (hit) return hit;
  const found = await call('/search', { q: text }, fetcher);
  let result: LyricsResult;
  if (found === 'error') result = { kind: 'error' };
  else {
    const typed = new Set(normalize(text).split(' ').filter(Boolean));
    const matches = (Array.isArray(found) ? (found as LrclibTrack[]) : []).filter((t) => {
      const title = normalize(t.trackName).split(' ').filter(Boolean);
      if (!title.length || !title.every((w) => typed.has(w))) return false;
      if (normalize(t.artistName) === normalize(t.trackName)) return false; // junk entries: the title as the artist
      const rest = [...typed].filter((w) => !title.includes(w));
      const artist = new Set(normalize(t.artistName).split(' '));
      return (!rest.length || rest.every((w) => artist.has(w))) && (t.instrumental || !!t.syncedLyrics || !!t.plainLyrics);
    });
    // No artist typed: the artist listed most often is the original (covers appear once or twice); synced first
    const count = new Map<string, number>();
    for (const t of matches) count.set(normalize(t.artistName), (count.get(normalize(t.artistName)) ?? 0) + 1);
    const top = [...count.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
    const pick = matches.filter((t) => normalize(t.artistName) === top).sort((x, y) => Number(!!y.syncedLyrics) - Number(!!x.syncedLyrics))[0];
    result = pick ? { kind: 'found', lyrics: toLyrics(pick) } : { kind: 'none' };
  }
  remember(key, result, now);
  return result;
}
