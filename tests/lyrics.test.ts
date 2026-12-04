import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from 'lavalink-client';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { clearLyricsCache, findLyrics, findLyricsByText, lyricsRules, pageLyrics, parseLrc } from '../src/music/lyrics';
import { lyricsPage, lyricsReply } from '../src/music/lyricsView';
import { lyricsFor } from '../src/music/lyricsLookup';
import { lyricsView, route } from '../src/services/dashboardApi';
import { env } from '../src/config/env';
import { logInfo } from '../src/lib/logger';

const FN = { title: 'F.N', author: 'Lil Tjay', duration: 224_000 };
const rec = (o: Partial<{ trackName: string; artistName: string; duration: number; instrumental: boolean; plainLyrics: string | null; syncedLyrics: string | null }>) =>
  ({ trackName: 'F.N', artistName: 'Lil Tjay', albumName: 'F.N', duration: 224, instrumental: false, plainLyrics: 'line one\nline two', syncedLyrics: '[00:00.30] line one\n[00:12.5] line two', ...o });

/** A fake LRCLIB: answers by path, records the URLs and headers asked. */
function lrclib(answers: { get?: unknown; search?: unknown; status?: number }) {
  const calls: { url: string; ua: string }[] = [];
  const fetcher = vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
    calls.push({ url, ua: init.headers['User-Agent']! });
    const body = url.includes('/api/get') ? answers.get : answers.search;
    const status = answers.status ?? (body === undefined ? 404 : 200);
    return { ok: status < 400, status, json: async () => body };
  });
  return { fetcher, calls };
}

beforeEach(() => clearLyricsCache());

describe('lyrics from LRCLIB', () => {
  it('synced lyrics by exact lookup, with the User-Agent and the track\'s metadata', async () => {
    const { fetcher, calls } = lrclib({ get: rec({}) });
    const r = await findLyrics({ ...FN, album: 'F.N' }, fetcher);
    expect(r.kind).toBe('found');
    if (r.kind !== 'found') return;
    expect(r.lyrics.synced).toEqual([{ timeMs: 300, text: 'line one' }, { timeMs: 12_500, text: 'line two' }]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://lrclib.net/api/get?track_name=F.N&artist_name=Lil+Tjay&album_name=F.N&duration=224');
    expect(calls[0]!.ua).toBe(lyricsRules.userAgent);
  });

  it('plain only: synced is null, plain is the text', async () => {
    const { fetcher } = lrclib({ get: rec({ syncedLyrics: null }) });
    const r = await findLyrics(FN, fetcher);
    expect(r).toMatchObject({ kind: 'found', lyrics: { synced: null, plain: 'line one\nline two' } });
  });

  it('instrumental', async () => {
    const { fetcher } = lrclib({ get: rec({ instrumental: true, plainLyrics: null, syncedLyrics: null }) });
    const r = await findLyrics(FN, fetcher);
    expect(r).toMatchObject({ kind: 'found', lyrics: { instrumental: true } });
    const reply = lyricsReply(r, { ...FN, artwork: null }, { owner: 'u1', guildId: 'g1', playingHere: true });
    expect(reply).toMatch(/this one's instrumental/);
  });

  it('no exact hit: the search, synced first; nothing confident → no match', async () => {
    const { fetcher, calls } = lrclib({ search: [rec({ syncedLyrics: null }), rec({ duration: 225 }), rec({ trackName: 'F.N (Remix)' })] });
    const r = await findLyrics(FN, fetcher);
    expect(calls.map((c) => c.url.split('?')[0])).toEqual(['https://lrclib.net/api/get', 'https://lrclib.net/api/search']);
    expect(r).toMatchObject({ kind: 'found', lyrics: { synced: expect.any(Array) } });

    clearLyricsCache();
    const none = await findLyrics(FN, lrclib({ search: [rec({ artistName: 'DariThePlug', trackName: 'F-N' })] }).fetcher);
    expect(none.kind).toBe('none');
    expect(lyricsReply(none, { ...FN, artwork: null }, { owner: 'u1', guildId: null, playingHere: false })).toBe("Couldn't find lyrics for **F.N** by Lil Tjay.");
  });

  it('duration more than 7 s off is not the song (exact hit or search)', async () => {
    const { fetcher } = lrclib({ get: rec({ duration: 240 }), search: [rec({ duration: 232 })] });
    expect((await findLyrics(FN, fetcher)).kind).toBe('none');
    clearLyricsCache();
    expect((await findLyrics(FN, lrclib({ search: [rec({ duration: 231 })] }).fetcher)).kind).toBe('found');
  });

  it('cached for 30 minutes (one LRCLIB call); errors aren\'t cached; lyric text never logged', async () => {
    const { fetcher } = lrclib({ get: rec({}) });
    const t0 = 1_800_000_000_000;
    await findLyrics(FN, fetcher, t0);
    await findLyrics(FN, fetcher, t0 + 29 * 60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await findLyrics(FN, fetcher, t0 + 31 * 60_000 + 29 * 60_000 + 1);
    expect(fetcher).toHaveBeenCalledTimes(2);

    clearLyricsCache();
    const down = lrclib({ status: 500 });
    expect((await findLyrics(FN, down.fetcher)).kind).toBe('error');
    await findLyrics(FN, down.fetcher);
    expect(down.fetcher).toHaveBeenCalledTimes(2); // one call per lookup, not cached, no retry loop
    expect(JSON.stringify(vi.mocked(logInfo).mock.calls)).not.toMatch(/line one|F\.N/);
  });

  it('free text: a result whose title (and artist words) were typed', async () => {
    const { fetcher } = lrclib({ search: [rec({ trackName: 'Lose Control', artistName: 'Teddy Swims' }), rec({ trackName: 'Lose Yourself', artistName: 'Eminem' })] });
    const r = await findLyricsByText('lose yourself eminem', fetcher);
    expect(r).toMatchObject({ kind: 'found', lyrics: { trackName: 'Lose Yourself' } });
    // No artist typed: the most-listed artist, not a cover listed first
    clearLyricsCache();
    const bl = (artistName: string) => rec({ trackName: 'Blinding Lights', artistName });
    const r2 = await findLyricsByText('blinding lights', lrclib({ search: [bl('Teddy Swims'), bl('The Weeknd'), bl('The Weeknd'), bl('The Weeknd')] }).fetcher);
    expect(r2).toMatchObject({ kind: 'found', lyrics: { artistName: 'The Weeknd' } });
  });

  it('pages fit Discord: whole lines, at most 1800 characters, Back/Next', () => {
    const text = Array.from({ length: 200 }, (_, i) => `line ${i} ${'la '.repeat(10)}`).join('\n');
    const pages = pageLyrics(text);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every((p) => p.length <= 1800)).toBe(true);
    expect(pages.join('\n')).toBe(text);
    expect(parseLrc('[01:02.34] hi\nno time\n[00:05] x')).toEqual([{ timeMs: 62_340, text: 'hi' }, { timeMs: 5000, text: 'x' }]);

    const r = { kind: 'found' as const, lyrics: { trackName: 'F.N', artistName: 'Lil Tjay', synced: null, plain: text, instrumental: false, source: 'LRCLIB' as const } };
    const reply = lyricsReply(r, { ...FN, artwork: 'https://i.scdn.co/x.jpg' }, { owner: 'u1', guildId: 'g1', playingHere: true });
    const json = JSON.stringify(typeof reply === 'string' ? reply : reply.components);
    expect(json).toContain('F.N · Lil Tjay');
    expect(json).toContain('Lyrics from LRCLIB');
    expect(json).toContain('Live lyrics on the dashboard');
    expect(json).toContain(`${env.SITE_URL}/dashboard/g1#music`);
    const key = /"ly:u1:pg:([a-z0-9]+):1"/.exec(json)?.[1];
    expect(key).toBeTruthy();
    expect(JSON.stringify(lyricsPage(key!, 1)!.components)).toContain(`page 2 of ${pages.length}`);
  });

  it('kill switch: /lyrics says so, the dashboard API answers 404', async () => {
    const before = env.LYRICS_ENABLED;
    (env as { LYRICS_ENABLED: string }).LYRICS_ENABLED = 'false';
    try {
      const reply = await lyricsFor({} as never, null, 'u1', 'F.N');
      expect(JSON.stringify(reply.components)).toContain('Lyrics are turned off right now');
      await expect(route(null, '/internal/music/lyrics', { session: 'x'.repeat(43), guildId: '1353180874295873637' })).rejects.toMatchObject({ status: 404 });
    } finally {
      (env as { LYRICS_ENABLED: string }).LYRICS_ENABLED = before;
    }
  });

  it('nothing playing and no song', async () => {
    const reply = await lyricsFor({} as never, null, 'u1', null);
    expect(JSON.stringify(reply.components)).toContain("Nothing's playing. Try `/lyrics song:<name>`.");
  });

  it('the dashboard\'s shape, keyed by track', async () => {
    expect(await lyricsView(null)).toEqual({ trackId: null, synced: null, plain: null, instrumental: false, source: 'LRCLIB' });
    vi.stubGlobal('fetch', lrclib({ get: rec({}) }).fetcher);
    try {
      const track = { encoded: 'enc', info: { identifier: 'abc', title: 'F.N', author: 'Lil Tjay', duration: 224_000 } } as unknown as Track;
      expect(await lyricsView(track)).toEqual({ trackId: 'abc', synced: [{ timeMs: 300, text: 'line one' }, { timeMs: 12_500, text: 'line two' }], plain: 'line one\nline two', instrumental: false, source: 'LRCLIB' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
