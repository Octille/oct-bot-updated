import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ManagerUtils, Queue, QueueSaver, type Player, type Track } from 'lavalink-client';
import type { User } from 'discord.js';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
vi.mock('../src/services/commandStats', () => ({ noteLookup: vi.fn() }));

import { isPending, pendingTrack, prefetch, SongNotFound } from '../src/music/lazy';
import type { Searcher } from '../src/music/resolve';
import { enqueue, fromMirror } from '../src/music/play';
import { clearSpotifyToken, fetchAlbumFromApi } from '../src/music/spotifyEmbed';
import { resetYouTube } from '../src/music/youtube';
import { env } from '../src/config/env';

const utils = new ManagerUtils();
const song = (i: number) => ({ title: `Song ${i}`, author: 'Lil Tjay', duration: 200_000 });
/** A playable YouTube Music result for a song (what the sources return when it exists). */
const playable = (title: string, author = 'Lil Tjay', ms = 200_000): Track => ({
  encoded: `enc:${title}`,
  info: { title, author, duration: ms, length: ms, identifier: `id:${title}`, uri: `https://music.youtube.com/watch?v=${encodeURIComponent(title)}`, sourceName: 'youtube', isStream: false, isSeekable: true, artworkUrl: null },
  pluginInfo: {}, userData: {}, requester: undefined,
}) as unknown as Track;

/** A searcher where every "Song N" exists except those in `missing`; `down` = sources unreachable. Counts calls. */
function sources(missing: Set<string> = new Set(), opts: { down?: boolean } = {}) {
  const calls: string[] = [];
  const search: Searcher = async (query, source) => {
    calls.push(`${source}:${query}`);
    if (opts.down) return { tracks: [], failure: 'client' };
    const m = /Song \d+/.exec(query);
    return { tracks: m && !missing.has(m[0]) ? [playable(m[0])] : [], failure: null };
  };
  return { search, calls };
}

const realQueue = () => new Queue('g1', {}, new QueueSaver({}));

beforeEach(() => resetYouTube());

describe('waiting playlist songs (lavalink-client unresolved tracks)', () => {
  it('the real queue accepts them; once matched they are real tracks, same object, requester kept', async () => {
    const q = realQueue();
    const t = pendingTrack({ info: song(1), link: 'https://open.spotify.com/track/abc' }, { id: 'u1' }, sources().search, 'spotify');
    await q.add(t);
    expect(q.tracks).toHaveLength(1);
    expect(utils.isUnresolvedTrack(q.tracks[0]!)).toBe(true);
    expect(q.tracks[0]!.info).toMatchObject({ title: 'Song 1', author: 'Lil Tjay', duration: 200_000, uri: 'https://open.spotify.com/track/abc' });

    await (q.tracks[0] as unknown as { resolve(): Promise<Track> }).resolve();
    expect(q.tracks[0]).toBe(t); // same object: moves/shuffles keep pointing at it
    expect(utils.isTrack(q.tracks[0]!)).toBe(true);
    expect(utils.isUnresolvedTrack(q.tracks[0]!)).toBe(false);
    expect(isPending(t)).toBe(false);
    expect(q.tracks[0]!.encoded).toBe('enc:Song 1');
    expect(q.tracks[0]!.requester).toEqual({ id: 'u1' });
  });

  it('prefetch matches the next two, drops songs with no original, keeps unreachable ones, searches each once', async () => {
    const { search, calls } = sources(new Set(['Song 2']));
    const q = realQueue();
    await q.add([1, 2, 3, 4].map((i) => pendingTrack({ info: song(i) }, { id: 'u1' }, search, 'spotify')));
    const player = { queue: q } as unknown as Player;
    expect(await prefetch(player)).toBe(1); // Song 2 had no original
    expect(q.tracks.map((t) => t.info.title)).toEqual(['Song 1', 'Song 3', 'Song 4']);
    expect(utils.isTrack(q.tracks[0]!)).toBe(true);
    expect(isPending(q.tracks[1])).toBe(true); // not reached yet
    const before = calls.length;
    await (q.tracks[0] as unknown as { resolve?: () => void }).resolve?.(); // already a track: nothing to do
    expect(calls.length).toBe(before);

    const down = sources(new Set(), { down: true });
    const q2 = realQueue();
    await q2.add(pendingTrack({ info: song(9) }, { id: 'u1' }, down.search, 'spotify'));
    expect(await prefetch({ queue: q2 } as unknown as Player)).toBe(0);
    expect(q2.tracks).toHaveLength(1); // unreachable isn't "not found": tried again later
    expect(isPending(q2.tracks[0])).toBe(true);
  });

  it('a song removed from the queue while it was being matched is left alone', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const search: Searcher = async (query) => { await gate; return { tracks: [playable(/Song \d+/.exec(query)![0])], failure: null }; };
    const q = realQueue();
    await q.add([pendingTrack({ info: song(1) }, { id: 'u1' }, search, 'spotify')]);
    const run = prefetch({ queue: q } as unknown as Player);
    await q.splice(0, 1);
    release();
    expect(await run).toBe(0);
    expect(q.tracks).toHaveLength(0);
  });

  it('the dashboard\'s move (read, splice, add at index) keeps a waiting song, which still resolves', async () => {
    const q = realQueue();
    await q.add([1, 2, 3].map((i) => pendingTrack({ info: song(i) }, { id: 'u1' }, sources().search, 'spotify')));
    const moved = q.tracks[2]!;
    await q.splice(2, 1);
    await q.add(moved, 0);
    expect(q.tracks.map((t) => t.info.title)).toEqual(['Song 3', 'Song 1', 'Song 2']);
    await (q.tracks[0] as unknown as { resolve(): Promise<Track> }).resolve();
    expect(utils.isTrack(q.tracks[0]!)).toBe(true);
  });

  it('the library resolving a song with no original gets an error (and auto-skips)', async () => {
    const t = pendingTrack({ info: song(5) }, { id: 'u1' }, sources(new Set(['Song 5'])).search, 'spotify');
    await expect((t as unknown as { resolve(): Promise<Track> }).resolve()).rejects.toBeInstanceOf(SongNotFound);
  });
});

/** A player around a real queue: search answers "Song N"; Spotify embed pages come from `fetch`. */
function fakePlayer(queued = 0, missing: Set<string> = new Set()) {
  const q = realQueue();
  for (let i = 0; i < queued; i++) q.tracks.push(playable(`Old ${i}`));
  const calls: string[] = [];
  const player = {
    guildId: 'g1', queue: q, connected: true, playing: true, paused: false,
    node: { info: { sourceManagers: ['youtube', 'soundcloud'] } },
    LavalinkManager: { utils: { getTransformedRequester: (u: { id: string }) => ({ id: u.id }) } },
    async search({ query }: { query: string }) {
      calls.push(query);
      const m = /Song \d+/.exec(query);
      return m && !missing.has(m[0]) ? { loadType: 'search', tracks: [playable(m[0])] } : { loadType: 'empty', tracks: [] };
    },
    connect: vi.fn(), play: vi.fn(),
  } as unknown as Player;
  return { player, q, calls };
}

/** Spotify's embed page for a playlist of n songs. */
function embedPage(n: number) {
  const trackList = Array.from({ length: n }, (_, i) => ({ uri: `spotify:track:t${i + 1}`, title: `Song ${i + 1}`, subtitle: 'Lil Tjay', duration: 200_000, isPlayable: true }));
  const data = { props: { pageProps: { state: { data: { entity: { name: 'Big One', trackList } } } } } };
  return `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`;
}

const user = { id: 'u1' } as User;

describe('playlists fill the free queue space, start at once, and say what happened', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Spotify playlist: the first song is matched now, the rest wait; at most 100 (Spotify\'s limit), and the reply says so', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(embedPage(100))));
    const { player, calls } = fakePlayer();
    const found = await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user);
    expect(found.tracks).toHaveLength(100);
    expect(utils.isTrack(found.tracks[0]!)).toBe(true);
    expect(found.tracks.slice(1).every(isPending)).toBe(true);
    expect(calls.length).toBeLessThanOrEqual(3); // only the first song was searched
    expect(found.note).toBe('Spotify only lets OctBot read the first 100 songs of a playlist.');
  });

  it('the queue holds 500: a long list fills what\'s free ("Added 50 of 100 songs")', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(embedPage(100))));
    const { player, q } = fakePlayer(450);
    const found = await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user);
    expect(found.tracks).toHaveLength(50);
    const reply = await enqueue(player, found);
    expect(q.tracks).toHaveLength(500);
    expect(reply!.data.description).toContain('Added **50** of **100** songs from **Big One** (the queue holds 500).');
  });

  it('a first song with no original is skipped; the next one plays', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(embedPage(5))));
    const { player } = fakePlayer(0, new Set(['Song 1']));
    const found = await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user);
    expect(found.tracks[0]!.info.title).toBe('Song 2');
    expect(found.tracks).toHaveLength(4);
    expect(found.skipped).toBe(1);
    expect(found.note).toBeUndefined(); // 5 songs: all of it
  });

  it('a short playlist: "Added 4 songs"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(embedPage(4))));
    const { player } = fakePlayer(1);
    const reply = await enqueue(player, await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user));
    expect(reply!.data.description).toContain('Added **4** songs from **Big One**.');
  });
});

describe('Spotify albums through the Web API, every page', () => {
  afterEach(() => clearSpotifyToken());

  it('follows `next` (50 a page) up to the cap', async () => {
    const before = { id: env.SPOTIFY_CLIENT_ID, secret: env.SPOTIFY_CLIENT_SECRET };
    Object.assign(env, { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' });
    const page = (from: number, n: number, next: string | null) => ({ items: Array.from({ length: n }, (_, i) => ({ name: `Song ${from + i}`, uri: `spotify:track:a${from + i}`, duration_ms: 1000, artists: [{ name: 'A' }, { name: 'B' }] })), next });
    const urls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes('accounts.spotify.com')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
      if (url.endsWith('/albums/al1')) return new Response(JSON.stringify({ name: 'Long Album', tracks: page(1, 50, 'https://api.spotify.com/v1/albums/al1/tracks?offset=50&limit=50') }));
      if (url.includes('offset=50')) return new Response(JSON.stringify(page(51, 50, 'https://api.spotify.com/v1/albums/al1/tracks?offset=100&limit=50')));
      return new Response(JSON.stringify(page(101, 20, null)));
    }) as unknown as typeof fetch;
    try {
      const all = await fetchAlbumFromApi('al1', 500, fetcher);
      expect(all!.tracks).toHaveLength(120);
      expect(all!.tracks[119]).toEqual({ title: 'Song 120', author: 'A, B', duration: 1000, uri: 'https://open.spotify.com/track/a120' });
      const capped = await fetchAlbumFromApi('al1', 60, fetcher);
      expect(capped!.tracks).toHaveLength(60);
      expect(urls.filter((u) => u.includes('accounts.spotify.com'))).toHaveLength(1); // token reused
    } finally {
      Object.assign(env, { SPOTIFY_CLIENT_ID: before.id, SPOTIFY_CLIENT_SECRET: before.secret });
    }
  });
});
