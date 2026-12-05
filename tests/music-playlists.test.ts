import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ManagerUtils, Queue, QueueSaver, type Player, type Track } from 'lavalink-client';
import type { User } from 'discord.js';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
vi.mock('../src/services/commandStats', () => ({ noteLookup: vi.fn() }));

import { artRules, clearArtCache, fillArtwork, isPending, pendingTrack, prefetch, SongNotFound } from '../src/music/lazy';
import type { Searcher } from '../src/music/resolve';
import { enqueue, FULL_PLAYLIST_TIMEOUT_MS, fromMirror, fullPlaylist, SPOTIFY_ONLY_100 } from '../src/music/play';
import { clearSpotifyToken, fetchAlbumFromApi, parseEmbedPage } from '../src/music/spotifyEmbed';
import { resetYouTube } from '../src/music/youtube';
import { env } from '../src/config/env';

const utils = new ManagerUtils();
const world = { full: 0 };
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
      // The whole playlist through LavaSrc (the partner API): `world.full` songs, or a failure
      if (query.startsWith('https://open.spotify.com/playlist/')) {
        if (!world.full) return { loadType: 'error', exception: { message: 'x' }, tracks: [] };
        return { loadType: 'playlist', playlist: { name: 'Big One' }, tracks: Array.from({ length: world.full }, (_, i) => ({ ...playable(`Song ${i + 1}`), info: { ...playable(`Song ${i + 1}`).info, uri: `https://open.spotify.com/track/t${i + 1}`, sourceName: 'spotify' } })) };
      }
      const m = /Song \d+/.exec(query);
      return m && !missing.has(m[0]) ? { loadType: 'search', tracks: [playable(m[0])] } : { loadType: 'empty', tracks: [] };
    },
    connect: vi.fn(), play: vi.fn(),
  } as unknown as Player;
  return { player, q, calls };
}

/** fetch for both Spotify's embed page (n songs) and Lavalink's full load (world.full songs, 0 = it fails). */
function spotifyFetch(n: number) {
  return vi.fn(async (url: string) => {
    if (String(url).includes('/v4/loadtracks')) {
      if (!world.full) return new Response(JSON.stringify({ loadType: 'error', data: { message: 'x' } }));
      const tracks = Array.from({ length: world.full }, (_, i) => ({ info: { title: `Song ${i + 1}`, author: 'Lil Tjay', length: 200_000, uri: `https://open.spotify.com/track/t${i + 1}` } }));
      return new Response(JSON.stringify({ loadType: 'playlist', data: { info: { name: 'Big One' }, tracks } }));
    }
    return new Response(embedPage(n));
  });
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
    expect(found.note).toBe('Adding the rest of the playlist in the background.');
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

describe('long Spotify playlists: the first 100 now, the rest in the background (LavaSrc partner API)', () => {
  afterEach(() => { vi.unstubAllGlobals(); world.full = 0; Object.assign(env, { SPOTIFY_FULL_PLAYLISTS: 'true' }); });

  it('the rest is queued after the first 100, waiting to be matched, with a line saying how many', async () => {
    vi.stubGlobal('fetch', spotifyFetch(100));
    world.full = 300;
    const { player, q } = fakePlayer();
    const found = await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user);
    await q.add(found.tracks);
    const line = await found.more!(player);
    expect(q.tracks).toHaveLength(300);
    expect(q.tracks.slice(100).every(isPending)).toBe(true);
    expect(q.tracks.map((t) => t.info.title).slice(98, 102)).toEqual(['Song 99', 'Song 100', 'Song 101', 'Song 102']);
    expect(line).toBe('-# Added **200** more songs from **Big One** (300 in all).');
  });

  it('only what fits in the queue (500)', async () => {
    vi.stubGlobal('fetch', spotifyFetch(100));
    world.full = 700;
    const { player, q } = fakePlayer(150);
    const found = await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user);
    await q.add(found.tracks);
    const line = await found.more!(player);
    expect(q.tracks).toHaveLength(500);
    expect(line).toContain('(350 in all; 350 didn\'t fit, the queue holds 500)');
  });

  it('falls back to the 100 when the full list fails, and says so', async () => {
    vi.stubGlobal('fetch', spotifyFetch(100));
    world.full = 0;
    const { player, q } = fakePlayer();
    const found = await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user);
    await q.add(found.tracks);
    expect(await found.more!(player)).toBe('-# Spotify only lets OctBot read the first 100 songs of **Big One**. For the whole thing, use an Apple Music or SoundCloud playlist (up to 500 songs).');
    expect(q.tracks).toHaveLength(100);
  });

  it('the full load has its own long timeout (a 165-song playlist took 13 s, past lavalink-client\'s 10 s); errors and timeouts fall back', async () => {
    expect(FULL_PLAYLIST_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);
    const seen: (AbortSignal | undefined)[] = [];
    const slow = vi.fn(async (_u: string, init?: RequestInit) => { seen.push(init?.signal ?? undefined); throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); }) as unknown as typeof fetch;
    expect(await fullPlaylist('https://open.spotify.com/playlist/x', slow)).toBeNull();
    expect(seen[0]).toBeInstanceOf(AbortSignal);
    const notFound = vi.fn(async () => new Response(JSON.stringify({ loadType: 'empty', data: {} }))) as unknown as typeof fetch;
    expect(await fullPlaylist('https://open.spotify.com/playlist/x', notFound)).toBeNull();
  });

  it('SPOTIFY_FULL_PLAYLISTS=false: the 100 only, with the note right away; shorter playlists never try', async () => {
    Object.assign(env, { SPOTIFY_FULL_PLAYLISTS: 'false' });
    vi.stubGlobal('fetch', spotifyFetch(100));
    const { player } = fakePlayer();
    const off = await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user);
    expect(off.more).toBeUndefined();
    expect(off.note).toBe(SPOTIFY_ONLY_100);
    Object.assign(env, { SPOTIFY_FULL_PLAYLISTS: 'true' });
    vi.stubGlobal('fetch', spotifyFetch(40));
    const short = await fromMirror(player, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', user);
    expect(short.more).toBeUndefined();
    expect(short.note).toBeUndefined();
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

describe('cover art for waiting songs', () => {
  beforeEach(() => clearArtCache());
  const link = (i: number) => `https://open.spotify.com/track/t${i}`;
  const art = (id: string) => `https://image-cdn-ak.spotifycdn.com/image/${id}`;
  /** Spotify's oEmbed: a cover per track; counts calls and the most at once. */
  function oembed(opts: { status?: number } = {}) {
    let now = 0;
    const seen = { calls: 0, most: 0, ids: [] as string[] };
    const fetcher = vi.fn(async (url: string) => {
      seen.calls++;
      now++;
      seen.most = Math.max(seen.most, now);
      await new Promise((r) => setTimeout(r, 2));
      now--;
      const id = /track%2F([A-Za-z0-9]+)/.exec(url)![1]!;
      seen.ids.push(id);
      if (opts.status) return new Response('', { status: opts.status });
      return new Response(JSON.stringify({ thumbnail_url: art(id) }));
    }) as unknown as typeof fetch;
    return { fetcher, seen };
  }

  it('waiting Spotify songs get their cover in place, a few at a time; others and matched songs are left alone', async () => {
    const q = realQueue();
    const { search } = sources();
    await q.add([1, 2, 3, 4, 5, 6].map((i) => pendingTrack({ info: song(i), link: link(i) }, { id: 'u1' }, search, 'spotify')));
    await q.add(pendingTrack({ info: song(7) }, { id: 'u1' }, search, 'applemusic')); // no Spotify link
    await (q.tracks[0] as unknown as { resolve(): Promise<Track> }).resolve(); // matched first: has its own cover
    const { fetcher, seen } = oembed();
    expect(await fillArtwork(q.tracks, fetcher)).toBe(5);
    expect(q.tracks.slice(1, 6).map((t) => t.info.artworkUrl)).toEqual([2, 3, 4, 5, 6].map((i) => art(`t${i}`)));
    expect(q.tracks[6]!.info.artworkUrl).toBeNull();
    expect(seen.most).toBeLessThanOrEqual(artRules.concurrency);
    expect(isPending(q.tracks[1])).toBe(true); // still waiting, same object
    // Asked again (next song starts): nothing left to fetch
    expect(await fillArtwork(q.tracks, fetcher)).toBe(0);
    expect(seen.calls).toBe(5);
  });

  it("at most 100 a call (what the dashboard lists); covers are cached; Spotify being down isn't cached", async () => {
    const { search } = sources();
    const many = Array.from({ length: 105 }, (_, i) => pendingTrack({ info: song(i), link: link(i) }, { id: 'u1' }, search, 'spotify'));
    const { fetcher, seen } = oembed();
    expect(await fillArtwork(many, fetcher)).toBe(100);
    expect(seen.calls).toBe(100);
    const again = pendingTrack({ info: song(3), link: link(3) }, { id: 'u1' }, search, 'spotify');
    expect(await fillArtwork([again], fetcher)).toBe(1);
    expect(seen.calls).toBe(100); // from the cache

    const down = oembed({ status: 503 });
    const t = pendingTrack({ info: song(200), link: link(200) }, { id: 'u1' }, search, 'spotify');
    expect(await fillArtwork([t], down.fetcher)).toBe(0);
    expect(await fillArtwork([t], oembed().fetcher)).toBe(1); // tried again later
  });

  it('a cover from the source (Apple Music, Spotify albums) is used at once and kept once the song is matched', async () => {
    const q = realQueue();
    await q.add(pendingTrack({ info: { ...song(1), artworkUrl: 'https://is1-ssl.mzstatic.com/cover.jpg' } }, { id: 'u1' }, sources().search, 'applemusic'));
    expect(q.tracks[0]!.info.artworkUrl).toBe('https://is1-ssl.mzstatic.com/cover.jpg');
    await (q.tracks[0] as unknown as { resolve(): Promise<Track> }).resolve();
    expect(q.tracks[0]!.encoded).toBe('enc:Song 1');
    expect(q.tracks[0]!.info.artworkUrl).toBe('https://is1-ssl.mzstatic.com/cover.jpg');
  });

  it("albums: the embed page's cover and the Web API's images go on every song; a playlist's cover doesn't", () => {
    const page = (type: string) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { name: 'X', type, coverArt: { sources: [{ url: 'https://i.scdn.co/image/big', width: 640 }, { url: 'https://i.scdn.co/image/mid', width: 300 }] }, trackList: [{ uri: 'spotify:track:a1', title: 'Song 1', subtitle: 'A', duration: 1000 }] } } } } } })}</script>`;
    expect(parseEmbedPage(page('album')).tracks[0]!.artworkUrl).toBe('https://i.scdn.co/image/mid');
    expect(parseEmbedPage(page('playlist')).tracks[0]!.artworkUrl).toBeUndefined();
  });

  it("albums through the Web API carry the album's cover", async () => {
    const before = { id: env.SPOTIFY_CLIENT_ID, secret: env.SPOTIFY_CLIENT_SECRET };
    Object.assign(env, { SPOTIFY_CLIENT_ID: 'id', SPOTIFY_CLIENT_SECRET: 'secret' });
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('accounts.spotify.com')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
      return new Response(JSON.stringify({ name: 'Album', images: [{ url: 'https://i.scdn.co/image/640', width: 640 }, { url: 'https://i.scdn.co/image/300', width: 300 }, { url: 'https://i.scdn.co/image/64', width: 64 }], tracks: { items: [{ name: 'Song 1', uri: 'spotify:track:a1', duration_ms: 1000, artists: [{ name: 'A' }] }], next: null } }));
    }) as unknown as typeof fetch;
    try {
      expect((await fetchAlbumFromApi('al2', 500, fetcher))!.tracks[0]!.artworkUrl).toBe('https://i.scdn.co/image/300');
    } finally {
      clearSpotifyToken();
      Object.assign(env, { SPOTIFY_CLIENT_ID: before.id, SPOTIFY_CLIENT_SECRET: before.secret });
    }
  });
});
