import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from 'lavalink-client';
import { coreTitle, pickMatch } from '../src/music/sources';
import { choiceName, parseSuggestion, rerankByPopularity } from '../src/music/suggest';
import { findSong, YTM, type Searcher } from '../src/music/resolve';
import { resetYouTube } from '../src/music/youtube';
import { fetchSpotifyCollection, parseEmbedPage, parseSpotifyCollection, SpotifyUnreadable } from '../src/music/spotifyEmbed';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const asTrack = (info: Record<string, unknown>) => ({ info: { isStream: false, ...info } }) as unknown as Track;

describe('Spotify playlists and albums (embed page)', () => {
  it('reads the links: playlist, album, /intl-xx/, spotify: URIs; not tracks', () => {
    expect(parseSpotifyCollection('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc')).toEqual({ kind: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' });
    expect(parseSpotifyCollection('https://open.spotify.com/intl-de/album/4yP0hdKOZPNshxUOjY0cZj')).toEqual({ kind: 'album', id: '4yP0hdKOZPNshxUOjY0cZj' });
    expect(parseSpotifyCollection('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')).toEqual({ kind: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' });
    expect(parseSpotifyCollection('https://open.spotify.com/track/4Td50xcLZQOrOHQeG0vULJ')).toBeNull();
  });

  it("real page (Today's Top Hits, a Spotify-made playlist): name, tracks with artist, length and link; unplayable skipped", () => {
    const c = parseEmbedPage(fixture('spotify-embed-playlist.html'));
    expect(c.name).toBe('Today’s Top Hits');
    expect(c.tracks).toHaveLength(3);
    expect(c.tracks[0]).toEqual({ title: 'Babydoll', author: 'Jamie Miller', duration: 178_822, uri: 'https://open.spotify.com/track/1o9mAOmNm3wT2NdyGV1Ard' });
    expect(c.tracks[1]!.author).toBe('KAROL G, Judeline, rusowsky'); // non-breaking spaces made normal
  });

  it('private or missing playlists are "unreadable"', async () => {
    const notFound = vi.fn(async () => new Response('nope', { status: 404 })) as unknown as typeof fetch;
    await expect(fetchSpotifyCollection('playlist', 'x', notFound)).rejects.toBeInstanceOf(SpotifyUnreadable);
    expect(() => parseEmbedPage('<html>no data</html>')).toThrow(SpotifyUnreadable);
  });
});

// Real results, captured 2026-12-02: Spotify search, then YouTube Music by ISRC and by artist + title
const lucky = JSON.parse(fixture('lucky-twice.json')) as { suggestion: string; spotify: Record<string, unknown>[]; ytmIsrc: Record<string, unknown>[]; ytmTitle: Record<string, unknown>[] };

describe('"Lucky - Lucky Twice [3:25]" (our suggestion text, submitted as text)', () => {
  beforeEach(() => resetYouTube());

  it('is parsed into title, artist and length, never searched literally', () => {
    expect(parseSuggestion(lucky.suggestion)).toEqual({ title: 'Lucky', author: 'Lucky Twice', duration: 205_000 });
    expect(parseSuggestion('Blinding Lights - Live - The Weeknd [4:13]')).toEqual({ title: 'Blinding Lights - Live', author: 'The Weeknd', duration: 253_000 });
    expect(parseSuggestion('lucky twice lucky')).toBeNull();
    // Round trip with how suggestions are written
    const t = asTrack(lucky.spotify[0]!);
    expect(parseSuggestion(choiceName(t))).toMatchObject({ title: 'Lucky', author: 'Lucky Twice' });
  });

  it('matches the right Spotify track, then finds it on YouTube Music by its ISRC first', async () => {
    const song = parseSuggestion(lucky.suggestion)!;
    const onSpotify = pickMatch(song, lucky.spotify.map(asTrack))!;
    expect(onSpotify.quality).toBe('exact');
    expect(onSpotify.track.info).toMatchObject({ title: 'Lucky', author: 'Lucky Twice', isrc: 'SEWBD0601701' });

    const search = vi.fn<Searcher>(async (query, source) => ({
      tracks: (source === YTM ? (query.startsWith('"') ? lucky.ytmIsrc : lucky.ytmTitle) : []).map(asTrack),
      failure: null,
    }));
    const m = await findSong(search, onSpotify.track.info, String(onSpotify.track.info.uri));
    expect(search.mock.calls[0]).toEqual(['"SEWBD0601701"', YTM]);
    expect(search).toHaveBeenCalledTimes(1); // the ISRC hit was enough
    expect(m).toMatchObject({ quality: 'exact', track: { info: { title: 'Lucky', author: 'Lucky Twice' } } });
  });

  it('an ISRC hit with the wrong length or artist is not trusted: falls through to artist + title', async () => {
    const wrong = [{ title: 'Lucky', author: 'Someone Else', duration: 150_000, sourceName: 'youtube' }];
    const search = vi.fn<Searcher>(async (query, source) => ({
      tracks: (source === YTM ? (query.startsWith('"') ? wrong : lucky.ytmTitle) : []).map(asTrack),
      failure: null,
    }));
    const m = await findSong(search, { title: 'Lucky', author: 'Lucky Twice', duration: 205_786, isrc: 'SEWBD0601701' });
    expect(search).toHaveBeenCalledTimes(2);
    expect(m).toMatchObject({ quality: 'exact', track: { info: { author: 'Lucky Twice' } } });
  });
});

describe('titles for matching', () => {
  it('drop credits and release tags unless they were typed', () => {
    expect(coreTitle('Fell In Luv (feat. Bryson Tiller)')).toBe('Fell In Luv');
    expect(coreTitle('Fell In Love (with Ken Carson)')).toBe('Fell In Love');
    expect(coreTitle('Lose Yourself [ft. Someone]')).toBe('Lose Yourself');
    expect(coreTitle('Song ft. Other Artist')).toBe('Song');
    expect(coreTitle('Bohemian Rhapsody - Remastered 2011')).toBe('Bohemian Rhapsody');
    expect(coreTitle('Closer - Radio Edit')).toBe('Closer');
    expect(coreTitle('Yellow (Live)')).toBe('Yellow');
    expect(coreTitle('Fell In Love With a Girl')).toBe('Fell In Love With a Girl');
    expect(coreTitle('Yellow (Live)', 'yellow live')).toBe('Yellow (Live)');
    expect(coreTitle('Fell In Luv (feat. Bryson Tiller)', 'fell in luv bryson tiller')).toBe('Fell In Luv (feat. Bryson Tiller)');
  });
});

describe('suggestions: popularity first among good matches', () => {
  const popularity = JSON.parse(fixture('spotify-popularity.json')) as Record<string, { spotify: Record<string, unknown>[]; deezer: { title: string; artist: string; rank: number }[] }>;
  const ranked = (q: string) => rerankByPopularity(popularity[q]!.spotify.map(asTrack), popularity[q]!.deezer, q).map((t) => `${t.info.title} - ${t.info.author}`);

  it('the most popular full-title match wins; a typed title beats a more popular "Pt. II"', () => {
    expect(ranked('closer')[0]).toBe('Closer - The Chainsmokers');
    expect(ranked('blinding')[0]).toBe('Blinding Lights - The Weeknd');
    expect(ranked('alone alan walker')[0]).toBe('Alone - Alan Walker');
    expect(ranked('alone alan walker').indexOf('Alone, Pt. II - Alan Walker')).toBeGreaterThan(0);
  });

  it('credits and release tags in a title don\'t lose to a bare title (live snapshots, 2026-12-02)', () => {
    expect(ranked('fell in luv')[0]).toBe('Fell In Luv (feat. Bryson Tiller) - Playboi Carti');
    expect(ranked('closer')[0]).toBe('Closer - The Chainsmokers');
    // The most popular "Lucky" and "Alone" on Deezer
    expect(ranked('lucky')[0]).toBe('Lucky - Jason Mraz');
    expect(ranked('alone')[0]).toBe('Alone - Alan Walker');
  });

  it('near-equal popularity is a tie: Spotify\'s order decides', () => {
    const t = (title: string, author: string) => asTrack({ title, author, duration: 200_000 });
    const songs = [t('Lucky', 'B'), t('Lucky', 'A')];
    const pop = (a: number, b: number) => [{ title: 'Lucky', artist: 'A', rank: a }, { title: 'Lucky', artist: 'B', rank: b }];
    expect(rerankByPopularity(songs, pop(800_000, 790_000), 'lucky').map((x) => x.info.author)).toEqual(['B', 'A']);
    expect(rerankByPopularity(songs, pop(800_000, 700_000), 'lucky').map((x) => x.info.author)).toEqual(['A', 'B']);
  });

  it("results that don't match the words come last, whatever their popularity", () => {
    const t = (title: string, author: string) => asTrack({ title, author, duration: 200_000 });
    const songs = [t('Lucky', 'Lucky Twice'), t('Starboy', 'The Weeknd')];
    const out = rerankByPopularity(songs, [{ title: 'Starboy', artist: 'The Weeknd', rank: 999_999 }], 'lucky');
    expect(out.map((s) => s.info.title)).toEqual(['Lucky', 'Starboy']);
  });
});
