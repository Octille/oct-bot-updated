import { describe, expect, it, vi } from 'vitest';
import type { Track } from 'lavalink-client';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
vi.mock('../src/services/commandStats', () => ({ noteLookup: vi.fn() }));

import { lookupSong, type Searcher } from '../src/music/resolve';
import { closestVersions, rejection, strictPick, versionsIn } from '../src/music/strict';
import { choiceLabel } from '../src/components/musicPick';
import { noteYouTubeError, noteYouTubeSearchOk, resetYouTube, youtubeTrouble } from '../src/music/youtube';
import { logError } from '../src/lib/logger';
import { healthResponse, setHealthSource } from '../src/services/monitor';

const t = (title: string, author: string, seconds: number, sourceName = 'youtube'): Track =>
  ({ info: { title, author, duration: seconds * 1000, length: seconds * 1000, identifier: `${title}|${author}`, sourceName, isStream: false } }) as unknown as Track;

// What Spotify and the sources returned for "/play Lil Tjay F.N" on 2026-12-02 (Lavalink, 15:28 UTC)
const FN = { title: 'F.N', author: 'Lil Tjay', duration: 224_000, isrc: 'USSM11904899' };
const ytm = [t('F.N', 'Lil Tjay', 224), t('F.N', 'Lil Tjay', 224), t('Told Ya', 'Lil Tjay', 169), t('Top of My Game', 'Lil Tjay', 148), t('Favorite Song', 'Toosii', 204), t('F-N', 'DariThePlug', 215)];
const sc = [t('Lil Tjay F.N (DEMIX)', 'dedagod', 225, 'soundcloud'), t('F.N (sped up)', 'speedz', 180, 'soundcloud'), t('F.N Remix', 'Lil Tjay', 230, 'soundcloud')];

/** A searcher over recorded results, remembering which sources were asked, in order. */
function recorded(results: Record<string, Track[]>) {
  const calls: string[] = [];
  const search: Searcher = async (query, source) => {
    calls.push(`${source}:${query}`);
    return { tracks: results[source] ?? [], failure: null };
  };
  return { search, calls };
}

describe('strict matching: the original or nothing', () => {
  it('F.N by Lil Tjay: the YouTube Music original, not the SoundCloud DEMIX (the 2026-12-02 bug)', async () => {
    resetYouTube();
    const { search, calls } = recorded({ ytmsearch: ytm, scsearch: sc });
    const r = await lookupSong(search, FN);
    expect(r.match?.track.info).toMatchObject({ title: 'F.N', author: 'Lil Tjay' });
    expect(r.match?.source).toBe('isrc');
    expect(calls).toEqual(['ytmsearch:"USSM11904899"']); // the ISRC lookup was enough
    expect(rejection(FN, ytm[0]!.info)).toBeNull(); // titles made of single letters still match
  });

  it('order: ISRC → YouTube Music → YouTube → SoundCloud; nothing passes → closest versions, nothing played', async () => {
    resetYouTube();
    const { search, calls } = recorded({ ytmsearch: [], ytsearch: [], 'scsearch[0,20]': sc });
    const r = await lookupSong(search, FN);
    expect(calls.map((c) => c.split(':')[0])).toEqual(['ytmsearch', 'ytmsearch', 'ytsearch', 'scsearch[0,20]']);
    expect(r.match).toBeNull();
    // Naming the artist and the title, closest length first; never the other artist's "F-N" or the uploader-only sped-up copy
    expect(r.closest.map((c) => c.track.info.title)).toEqual(['Lil Tjay F.N (DEMIX)', 'F.N Remix']);
    expect(r.closest.every((c) => c.source === 'soundcloud')).toBe(true);
  });

  it('a version nobody asked for is rejected; asking for it allows it', () => {
    const remix = t('F.N (Remix)', 'Lil Tjay', 226).info;
    expect(rejection(FN, remix)).toBe('version');
    expect(rejection(FN, remix, 'lil tjay f.n remix')).toBeNull();
    expect(rejection({ ...FN, title: 'F.N (Remix)' }, remix)).toBeNull(); // the Spotify track itself is the remix
    for (const v of ['DEMIX', 'Sped Up', 'slowed + reverb', 'Nightcore', '8D Audio', 'Live', 'Cover', 'Karaoke', 'Instrumental', 'Acapella', 'Extended Mix', 'Clean', 'Radio Edit']) {
      expect(rejection(FN, t(`F.N (${v})`, 'Lil Tjay', 224).info), v).toBe('version');
    }
    expect(versionsIn('Alive (Official Audio)')).toEqual([]); // "live" only as a word
  });

  it('length must be within ±7 s when both are known', () => {
    expect(rejection(FN, t('F.N', 'Lil Tjay', 231).info)).toBeNull();
    expect(rejection(FN, t('F.N', 'Lil Tjay', 232).info)).toBe('duration');
    expect(rejection({ ...FN, duration: 0 }, t('F.N', 'Lil Tjay', 300).info)).toBeNull(); // unknown length: not checked
    // Lose Yourself: YouTube Music's upload is 5 s shorter than Spotify's: the same song
    expect(rejection({ title: 'Lose Yourself', author: 'Eminem', duration: 326_000 }, t('Lose Yourself', 'Eminem', 321).info)).toBeNull();
  });

  it('the artist must match one of the listed artists', () => {
    expect(rejection(FN, t('F-N', 'DariThePlug', 224).info)).toBe('artist');
    expect(rejection(FN, t('F.N', 'Lil Tjay - Topic', 224).info)).toBeNull();
    const duet = { title: 'Unforgettable', author: 'French Montana, Swae Lee', duration: 233_000 };
    expect(rejection(duet, t('Unforgettable', 'Swae Lee', 233).info)).toBeNull(); // any listed artist
    expect(rejection(duet, t('Unforgettable', 'Nat King Cole', 233).info)).toBe('artist');
  });

  it('the title must be the song, not a part two or a medley; "Artist - Title (Official Audio)" is fine', () => {
    const alone = { title: 'Alone', author: 'Alan Walker', duration: 161_000 };
    expect(rejection(alone, t('Alone, Pt. II', 'Alan Walker', 161).info)).toBe('title');
    expect(rejection(alone, t('Alan Walker - Alone (Official Audio)', 'Alan Walker', 161).info)).toBeNull();
    expect(strictPick(alone, [t('Alone, Pt. II', 'Alan Walker', 161), t('Alone', 'Alan Walker', 162)])?.info.title).toBe('Alone');
  });

  it('closest-version buttons: title and source, within Discord\'s 80 characters', () => {
    expect(choiceLabel('Lil Tjay F.N (DEMIX)', 'soundcloud')).toBe('Lil Tjay F.N (DEMIX) · SoundCloud');
    expect(choiceLabel('x'.repeat(200), 'ytmusic').length).toBeLessThanOrEqual(80);
    expect(closestVersions(FN, [t('Totally Different', 'Someone', 200)])).toEqual([]);
  });
});

describe('YouTube trouble: one alert, and /health says so', () => {
  it('5 failed searches in a row: one alert with no search words; a working search ends the streak', () => {
    resetYouTube();
    vi.mocked(logError).mockClear();
    const now = 1_800_000_000_000;
    // Failures far apart, so the playback "3 in 10 minutes" block doesn't kick in: only the search streak counts
    for (let i = 0; i < 5; i++) noteYouTubeError('HTTP 500 while loading "Lil Tjay F.N"', now + i * 11 * 60_000, 'search');
    expect(youtubeTrouble(now + 50 * 60_000)).toBe(true);
    const alerts = vi.mocked(logError).mock.calls.filter(([ctx]: unknown[]) => ctx === 'YouTube searches');
    expect(alerts).toHaveLength(1);
    expect(String(alerts[0]![1])).not.toMatch(/Tjay|F\.N/); // never the query
    noteYouTubeError('HTTP 500', now + 60 * 60_000, 'search');
    expect(vi.mocked(logError).mock.calls.filter(([ctx]: unknown[]) => ctx === 'YouTube searches')).toHaveLength(1); // not again in the same streak

    setHealthSource(() => ({ isReady: () => true, ws: { status: 0, ping: 40 }, guilds: { cache: { size: 90 } } }) as never);
    expect(healthResponse()).toMatchObject({ status: 200, body: expect.stringContaining('YouTube is having trouble') });
    noteYouTubeSearchOk();
    expect(healthResponse().body).not.toContain('YouTube');
  });
});
