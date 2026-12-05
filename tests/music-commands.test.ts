import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Queue, QueueSaver, type Player, type Track } from 'lavalink-client';
import type { Client } from 'discord.js';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
const world = vi.hoisted(() => ({ opts: { autoplay: true, voteSkip: false }, listeners: 2 as number | null, notes: [] as string[], spotify: [] as unknown[] }));
vi.mock('../src/music/musicSettings', () => ({
  musicOptions: vi.fn(async () => world.opts),
  cachedMusicOptions: () => world.opts,
  invalidateMusicOptions: vi.fn(),
}));
vi.mock('../src/music/manager', async (orig) => ({
  ...(await orig<object>()),
  listenersFor: () => world.listeners,
  postMusicNote: vi.fn(async (_c: unknown, _p: unknown, text: string) => { world.notes.push(text); }),
}));
vi.mock('../src/music/suggest', async (orig) => ({
  ...(await orig<object>()),
  spotifyEnabled: () => true,
  spotifySongs: vi.fn(async () => world.spotify),
}));

import { clearQueue, dedupe, duplicatePositions, jumpTo, moveTrack, playNow, removeAt, replay, skipAs } from '../src/music/actions';
import { clearHistory, recentHistory, recordStart } from '../src/music/history';
import { pendingTrack, isPending } from '../src/music/lazy';
import { enqueue } from '../src/music/play';
import { decideSkip, recountVotes, skipVotes, votesNeeded, clearVotes } from '../src/music/voteSkip';
import { autoplayNext, pickSimilar } from '../src/music/autoplay';
import { linkService, savedSong, savedSongCard } from '../src/music/panel';
import { endSession, karaokeRefusal, newSession, startSession } from '../src/music/karaoke';
import { changeSchema, CHANGE_LABELS, valueOf } from '../src/services/guildSettings';
import { getCommandList } from '../src/framework/commandList';
import { setMode } from '../src/tts/state';
import '../src/framework/registry';

const t = (title: string, o: { author?: string; requester?: string; match?: { title: string; author: string }; link?: string } = {}): Track => ({
  encoded: `enc:${title}`,
  info: { title, author: o.author ?? 'Lil Tjay', duration: 200_000, length: 200_000, identifier: `id:${title}`, uri: `https://soundcloud.com/x/${encodeURIComponent(title)}`, sourceName: 'soundcloud', isStream: false, isSeekable: true, artworkUrl: null },
  pluginInfo: {}, requester: o.requester ? { id: o.requester } : undefined,
  userData: o.match ? { match: { song: { ...o.match, duration: 200_000 }, link: o.link } } : {},
}) as unknown as Track;

/** A player around a real lavalink-client queue. */
function playerWith(current: string | null, upNext: string[]) {
  const queue = new Queue('g1', {}, new QueueSaver({}));
  queue.current = current ? t(current) : null;
  queue.tracks.push(...upNext.map((n) => t(n)));
  const data = new Map<string, unknown>();
  const p = {
    guildId: 'g1', queue, connected: true, playing: !!current, paused: false, repeatMode: 'off', position: 30_000, voiceChannelId: 'v1',
    seek: vi.fn(async () => undefined),
    skip: vi.fn(async (n = 0) => { queue.tracks.splice(0, Math.max(0, n - 1)); queue.current = (queue.tracks.shift() ?? null) as Track | null; }),
    stopPlaying: vi.fn(async () => { queue.current = null; }),
    play: vi.fn(), connect: vi.fn(),
    getData: (k: string) => data.get(k), setData: (k: string, v: unknown) => data.set(k, v),
    LavalinkManager: { utils: { getTransformedRequester: (u: { id: string }) => ({ id: u.id }) } },
    node: { info: { sourceManagers: ['youtube', 'soundcloud'] } },
    // Answers any search with the song it names (artist left out of the title)
    search: vi.fn(async ({ query }: { query: string }) => ({ loadType: 'search', tracks: [t(query.replace(/Lil Tjay/g, '').replace(/\s+/g, ' ').trim())] })),
  };
  return p as unknown as Player;
}
const titles = (p: Player) => p.queue.tracks.map((x) => x.info.title);

beforeEach(() => {
  world.opts = { autoplay: true, voteSkip: false };
  world.listeners = 2;
  world.notes = [];
  world.spotify = [];
  clearVotes('g1');
  endSession('g1');
});

describe('queue commands (positions as /music queue shows them)', () => {
  it('move: the track goes to #to and the rest shift', async () => {
    const p = playerWith('Now', ['A', 'B', 'C', 'D']);
    expect(await moveTrack(p, 4, 1)).toBe('Moved **D** to #1.');
    expect(titles(p)).toEqual(['D', 'A', 'B', 'C']);
    await moveTrack(p, 1, 4);
    expect(titles(p)).toEqual(['A', 'B', 'C', 'D']);
    await expect(moveTrack(p, 2, 2)).rejects.toThrow("It's already there.");
    await expect(moveTrack(p, 5, 1)).rejects.toThrow('The queue only has 4 tracks.');
  });

  it('clear empties up next and keeps the current song; remove and jump by position', async () => {
    const p = playerWith('Now', ['A', 'B', 'C']);
    expect(await removeAt(p, 2)).toBe('Removed **B**.');
    expect(titles(p)).toEqual(['A', 'C']);
    expect(await jumpTo(p, 2)).toBe('Playing **C** now.');
    expect(p.queue.current?.info.title).toBe('C');
    const q = playerWith('Now', ['A', 'B']);
    expect(await clearQueue(q)).toBe('Cleared the queue (2 tracks).');
    expect(titles(q)).toEqual([]);
    expect(q.queue.current?.info.title).toBe('Now');
    await expect(clearQueue(q)).rejects.toThrow('already empty');
  });

  it('play now keeps the rest: #4 plays, #1–#3 stay in order, the old song goes to history (jump drops them)', async () => {
    clearHistory('g1');
    const p = playerWith('Now', ['A', 'B', 'C', 'D', 'E']);
    recordStart('g1', p.queue.current as Track, false);
    // What the library and manager do on a skip: the next song starts and is recorded
    const skip = p.skip as unknown as ReturnType<typeof vi.fn>;
    skip.mockImplementation(async () => { p.queue.current = p.queue.tracks.shift() as Track; recordStart('g1', p.queue.current as Track, false); });
    expect(await playNow(p, 4)).toBe('Playing **D** now.');
    expect(p.queue.current?.info.title).toBe('D');
    expect(titles(p)).toEqual(['A', 'B', 'C', 'E']);
    expect(recentHistory('g1').map((x) => x.info.title)).toEqual(['Now']);
    // #1 is just a skip; out of range is refused like jump
    expect(await playNow(p, 1)).toBe('Playing **A** now.');
    expect(titles(p)).toEqual(['B', 'C', 'E']);
    await expect(playNow(p, 9)).rejects.toThrow('The queue only has 3 tracks.');
    // jump still drops the ones above
    const q = playerWith('Now', ['A', 'B', 'C', 'D']);
    await jumpTo(q, 3);
    expect(q.queue.current?.info.title).toBe('C');
    expect(titles(q)).toEqual(['D']);
  });

  it('play now works on a waiting playlist song (it\'s matched when it starts)', async () => {
    const p = playerWith('Now', ['A']);
    await p.queue.add(pendingTrack({ info: { title: 'Waiting', author: 'Lil Tjay', duration: 200_000 } }, { id: 'u1' }, async () => ({ tracks: [], failure: null }), 'spotify') as unknown as Track);
    expect(await playNow(p, 2)).toBe('Playing **Waiting** now.');
    expect(isPending(p.queue.current)).toBe(true); // the library resolves it as it starts (music/lazy.ts)
    expect(titles(p)).toEqual(['A']);
  });

  it('replay restarts the current song', async () => {
    const p = playerWith('Now', []);
    expect(await replay(p)).toBe('Restarted **Now**.');
    expect(p.seek).toHaveBeenCalledWith(0);
  });

  it('dedupe removes repeats of the same song (also the one playing), keeping the first', async () => {
    const p = playerWith('Now', ['A', 'B', 'A', 'Now', 'C', 'B']);
    expect(duplicatePositions(p.queue.current, p.queue.tracks)).toEqual([2, 3, 5]);
    expect(await dedupe(p)).toBe('Removed 3 duplicates from the queue.');
    expect(titles(p)).toEqual(['A', 'B', 'C']);
    expect(await dedupe(p)).toBe('No duplicates in the queue.');
    // The same song from two sources counts as one (matched tracks remember the song)
    const q = playerWith(null, []);
    q.queue.tracks.push(t('F.N (Official Audio)', { match: { title: 'F.N', author: 'Lil Tjay' } }), t('F.N', { match: { title: 'F.N', author: 'Lil Tjay' } }));
    expect(await dedupe(q)).toBe('Removed 1 duplicate from the queue.');
  });

  it('play next: to the front, playlists in order; nothing queued = the same as /play', async () => {
    const p = playerWith('Now', ['A', 'B']);
    const reply = await enqueue(p, { tracks: [t('X'), t('Y')], name: 'Mix' }, { next: true });
    expect(titles(p)).toEqual(['X', 'Y', 'A', 'B']);
    expect(reply!.data.description).toContain('Added **2** songs from **Mix** to play next.');
    const single = await enqueue(p, { tracks: [t('Z')] }, { next: true });
    expect(titles(p)[0]).toBe('Z');
    expect(single!.data.description).toContain('plays next');
    const empty = playerWith('Now', []);
    await enqueue(empty, { tracks: [t('Only')] }, { next: true });
    expect(titles(empty)).toEqual(['Only']);
  });
});

describe('vote skip', () => {
  const base = { enabled: true, listeners: 4, requester: false, manageChannels: false, voters: new Set<string>(), voterId: 'v1' };

  it('half the listeners, rounded up; off, under 3 listening, the requester and Manage Channels skip at once', () => {
    expect([3, 4, 5, 6, 7].map(votesNeeded)).toEqual([2, 2, 3, 3, 4]);
    expect(decideSkip(base)).toEqual({ kind: 'vote', votes: 1, needed: 2, already: false });
    expect(decideSkip({ ...base, voters: new Set(['v0']) })).toEqual({ kind: 'skip' });
    expect(decideSkip({ ...base, voters: new Set(['v1']) })).toMatchObject({ kind: 'vote', already: true, votes: 1 });
    expect(decideSkip({ ...base, enabled: false })).toEqual({ kind: 'skip' });
    expect(decideSkip({ ...base, listeners: 2 })).toEqual({ kind: 'skip' });
    expect(decideSkip({ ...base, requester: true })).toEqual({ kind: 'skip' });
    expect(decideSkip({ ...base, manageChannels: true })).toEqual({ kind: 'skip' });
  });

  it('skipAs counts votes per song, shows them for the panel ("Skip (1/3)"), then skips', async () => {
    world.opts.voteSkip = true;
    const p = playerWith('Now', ['Next']);
    const five = new Set(['a', 'b', 'c', 'd', 'e']);
    const r1 = await skipAs(p, { id: 'a', manageChannels: false }, five);
    expect(r1).toEqual({ text: 'Voted to skip **Now** (1/3).', voted: true });
    expect(skipVotes('g1', 'enc:Now')).toEqual({ votes: 1, needed: 3 });
    expect((await skipAs(p, { id: 'a', manageChannels: false }, five)).text).toBe('You already voted to skip (1/3).');
    await skipAs(p, { id: 'b', manageChannels: false }, five);
    const r3 = await skipAs(p, { id: 'c', manageChannels: false }, five);
    expect(r3.voted).toBe(false);
    expect(r3.text).toContain('Skipped **Now**');
    expect(p.queue.current?.info.title).toBe('Next');
    expect(skipVotes('g1', 'enc:Now')).toBeNull();
  });

  it('only people still listening count: a voter who left no longer counts, and the needed number follows', async () => {
    world.opts.voteSkip = true;
    const p = playerWith('Now', ['Next']);
    await skipAs(p, { id: 'a', manageChannels: false }, new Set(['a', 'b', 'c', 'd', 'e']));
    await skipAs(p, { id: 'b', manageChannels: false }, new Set(['a', 'b', 'c', 'd', 'e']));
    expect(skipVotes('g1', 'enc:Now')).toEqual({ votes: 2, needed: 3 });
    // b leaves (4 left): their vote goes, 2 are needed now
    expect(recountVotes('g1', 'enc:Now', new Set(['a', 'c', 'd', 'e']))).toEqual({ votes: 1, needed: 2 });
    expect(skipVotes('g1', 'enc:Now')).toEqual({ votes: 1, needed: 2 });
    // b's earlier vote doesn't count when c votes: 2 of 2 → skips
    const r = await skipAs(p, { id: 'c', manageChannels: false }, new Set(['a', 'c', 'd', 'e']));
    expect(r.voted).toBe(false);
    expect(p.queue.current?.info.title).toBe('Next');
    // Down to 2 listening: vote skip no longer applies, the badge goes
    const q = playerWith('Now', ['Next']);
    await skipAs(q, { id: 'a', manageChannels: false }, new Set(['a', 'b', 'c']));
    expect(recountVotes('g1', 'enc:Now', new Set(['a', 'b']))).toBeNull();
    expect(skipVotes('g1', 'enc:Now')).toBeNull();
  });
});

describe('autoplay', () => {
  const songs = ['Calling My Phone', 'F.N', 'Leaving Today', 'Zoo York'].map((n) => t(n, { author: 'Lil Tjay' }));
  const client = { user: { id: 'bot' } } as unknown as Client;
  const ctx = () => ({ listeners: world.listeners ?? 0, note: async (text: string) => { world.notes.push(text); } });

  it('picks popular songs by the same artist that weren\'t played or queued', () => {
    expect(pickSimilar(songs, [t('F.N'), t('Calling My Phone')]).map((x) => x.info.title)).toEqual(['Leaving Today', 'Zoo York']);
    expect(pickSimilar(songs, [], 2)).toHaveLength(2);
  });

  it('queues similar songs at the end of the queue (the first matched now, the rest waiting)', async () => {
    world.spotify = songs;
    const p = playerWith(null, []);
    await autoplayNext(client, p, t('F.N'), ctx());
    expect(titles(p)).toEqual(['Calling My Phone', 'Leaving Today', 'Zoo York']);
    expect(world.notes[0]).toMatch(/^-# Autoplay: queued 3 songs like \*\*F\.N\*\*/);
  });

  it('stops: off, nobody listening, TTS or karaoke mode', async () => {
    world.spotify = songs;
    const cases: [string, () => Player][] = [
      ['off', () => { world.opts.autoplay = false; return playerWith(null, []); }],
      ['nobody listening', () => { world.listeners = 0; return playerWith(null, []); }],
      ['tts', () => { const p = playerWith(null, []); setMode(p, 'tts'); return p; }],
      ['karaoke', () => { startSession(newSession({ guildId: 'g1', textChannelId: 't', voiceChannelId: 'v1', starterId: 'h', lyricsOff: false })); return playerWith(null, []); }],
    ];
    for (const [name, make] of cases) {
      world.opts.autoplay = true;
      world.listeners = 2;
      endSession('g1');
      const p = make();
      await autoplayNext(client, p, t('F.N'), ctx());
      expect(titles(p), name).toEqual([]);
    }
  });
});

describe('Save, karaoke, settings, the command', () => {
  it('Save sends "Title · Artist" and the link players see (Spotify, never YouTube)', () => {
    const matched = t('F.N (Official Audio)', { match: { title: 'F.N', author: 'Lil Tjay' }, link: 'https://open.spotify.com/track/abc' });
    expect(savedSong(matched)).toBe('🎵 **F.N** · Lil Tjay\nhttps://open.spotify.com/track/abc');
  });

  it('the Save card: the song\'s own title and artist, length, server, artwork and an "Open in Spotify" button', () => {
    const matched = { ...t('F.N (Official Audio)', { match: { title: 'F.N', author: 'Lil Tjay' }, link: 'https://open.spotify.com/track/abc' }), info: { ...t('x').info, title: 'F.N (Official Audio)', sourceName: 'youtube', artworkUrl: 'https://i.scdn.co/image/abc' } } as Track;
    const card = JSON.stringify(savedSongCard(matched, 'Test Server').components);
    expect(card).toContain('### F.N');
    expect(card).not.toContain('Official Audio');
    expect(card).toContain('3:20 · from **Test Server**');
    expect(card).toContain('https://i.scdn.co/image/abc');
    expect(card).toContain('"label":"Open in Spotify","url":"https://open.spotify.com/track/abc"');
    expect(card).not.toContain('youtube');
    const closed = JSON.stringify(savedSongCard(matched, 'S', 'Your DMs are closed, so here it is (only you can see this).').components);
    expect(closed).toContain('Your DMs are closed');
    expect([linkService('https://soundcloud.com/a/b'), linkService('https://music.apple.com/x'), linkService('https://x.bandcamp.com/track/y')]).toEqual(['SoundCloud', 'Apple Music', 'Bandcamp']);
  });

  it('during karaoke: playnext and dedupe are refused like the other queue changes; replay and history are fine', () => {
    const s = newSession({ guildId: 'g1', textChannelId: 't', voiceChannelId: 'v', starterId: 'h', lyricsOff: false });
    for (const a of ['playnext', 'dedupe', 'move', 'clear', 'back', 'playnow']) expect(karaokeRefusal(s, a, 'h', true), a).toMatch(/Karaoke is on/);
    for (const a of ['replay', 'history', 'queue']) expect(karaokeRefusal(s, a, 'x', false), a).toBeNull();
  });

  it('autoplay and vote skip are settings: off by default, labelled for the audit log', () => {
    expect(changeSchema.parse({ key: 'music.autoplay', value: true })).toEqual({ key: 'music.autoplay', value: true });
    expect(changeSchema.parse({ key: 'music.voteSkip', value: false })).toEqual({ key: 'music.voteSkip', value: false });
    expect(valueOf(null as never, { key: 'music.autoplay', value: true })).toBe(false);
    expect(valueOf(null as never, { key: 'music.voteSkip', value: true })).toBe(false);
    expect([CHANGE_LABELS['music.autoplay'], CHANGE_LABELS['music.voteSkip']]).toEqual(['Autoplay', 'Vote skip']);
  });

  it('/music has every dashboard action; /play keeps exactly one option', () => {
    const music = getCommandList().find((c) => c.data.name === 'music')!.data.toJSON();
    const subs = music.options!.map((o) => o.name);
    for (const s of ['move', 'clear', 'back', 'history', 'playnext', 'playnow', 'replay', 'dedupe', 'autoplay', 'skip', 'pause', 'stop', 'loop', 'volume', 'seek', 'shuffle', 'remove', 'jump', 'queue']) expect(subs, s).toContain(s);
    expect(subs.length).toBeLessThanOrEqual(25);
    const play = getCommandList().find((c) => c.data.name === 'play')!.data.toJSON();
    expect(play.options!.map((o) => o.name)).toEqual(['query']);
  });
});
