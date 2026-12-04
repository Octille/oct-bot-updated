import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ManagerUtils, Queue, QueueSaver, type LavalinkManager, type LavalinkNode, type Player, type Track } from 'lavalink-client';
import type { Client, Guild } from 'discord.js';
import { useTestDatabase } from './helpers/db';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
vi.mock('../src/music/voiceStatus', async (orig) => ({ ...(await orig<object>()), clearNowPlaying: vi.fn(async () => undefined), showStatus: vi.fn(async () => undefined) }));

import { buildSnapshot, deleteSnapshot, loadKaraoke, readSnapshot, readSnapshots, resumeAt, saveKaraoke, savedSessionId, saveSessionId, snapshotRules, writeSnapshot, type Snapshot } from '../src/music/snapshot';
import { PlayerSnapshot } from '../src/models/PlayerSnapshot';
import { pendingTrack, isPending } from '../src/music/lazy';
import { endSession, karaokeSession, newSession, signUp, startSession } from '../src/music/karaoke';
import { humansIn, keepSessionAlive, restoreFromSnapshots, resumePlayers, shouldRestore } from '../src/music/restore';
import { holdPlayers, leaveWithNote, onPlayerDestroy } from '../src/music/manager';
import { recentHistory, recordStart, clearHistory } from '../src/music/history';
import { setMode, modeOf } from '../src/tts/state';
import { clearNowPlaying } from '../src/music/voiceStatus';

useTestDatabase();

const utils = new ManagerUtils();
const t = (title: string, requester = 'u1'): Track => ({
  encoded: `QAAA${Buffer.from(title).toString('base64')}`,
  info: { title, author: 'Lil Tjay', duration: 200_000, length: 200_000, identifier: `id:${title}`, uri: `https://soundcloud.com/x/${title}`, sourceName: 'soundcloud', isStream: false, isSeekable: true, artworkUrl: null },
  pluginInfo: {}, requester: { id: requester }, userData: { match: { song: { title, author: 'Lil Tjay', duration: 200_000 }, link: `https://open.spotify.com/track/${title}` } },
}) as unknown as Track;

/** A fake player with a real queue (what the snapshot reads, what restore fills). */
function fakePlayer(guildId = 'g1', vc = 'vc1') {
  const queue = new Queue(guildId, {}, new QueueSaver({}));
  const data = new Map<string, unknown>();
  const p = {
    guildId, voiceChannelId: vc, textChannelId: 'text1', volume: 70, repeatMode: 'queue', paused: false, position: 42_000, playing: true,
    queue, getData: (k: string) => data.get(k), setData: (k: string, v: unknown) => data.set(k, v),
    connect: vi.fn(async () => undefined), play: vi.fn(async (o: { clientTrack: Track }) => { queue.current = o.clientTrack; }),
    destroy: vi.fn(async () => undefined),
    filterManager: { data: {}, filters: { karaoke: false }, toggleKaraoke: vi.fn(async () => undefined) },
    lastPosition: 0, lastPositionChange: 0,
  };
  return p as unknown as Player & typeof p;
}

/** A fake manager that creates fake players, and a client whose voice channels have `humans` people. */
function world(humans: Record<string, number>) {
  const created: (Player & ReturnType<typeof fakePlayer>)[] = [];
  const manager = {
    utils: { ...utils, getTransformedRequester: (u: { id: string }) => ({ id: u.id }), buildTrack: (d: Track, r: unknown) => ({ ...d, requester: r }) },
    createPlayer: vi.fn((o: { guildId: string; voiceChannelId: string; volume: number }) => { const p = fakePlayer(o.guildId, o.voiceChannelId); p.volume = o.volume; created.push(p); return p; }),
    getPlayer: () => undefined,
    players: new Map(),
  } as unknown as LavalinkManager;
  const guildOf = (id: string) => ({
    id,
    channels: { cache: { get: (ch: string) => (ch in humans ? { isVoiceBased: () => true, members: { filter: () => ({ size: humans[ch] }) } } : undefined) } },
  }) as unknown as Guild;
  const client = {
    guilds: { cache: { get: (id: string) => (id === 'gone' ? undefined : guildOf(id)) } },
    users: { cache: { get: (id: string) => ({ id }) }, fetch: async (id: string) => ({ id }) },
    user: { id: 'bot' },
    channels: { cache: { get: () => undefined } },
  } as unknown as Client;
  return { manager, client, created };
}

beforeEach(() => {
  endSession('g1');
  clearHistory('g1');
});

describe('snapshots', () => {
  it('round trip: current + position, up next (real and waiting songs), history, volume, loop, panel, requesters; no lyrics', async () => {
    const p = fakePlayer();
    recordStart('g1', t('Old 1'), false);
    recordStart('g1', t('Old 2'), false);
    recordStart('g1', t('Now'), false);
    p.queue.current = t('Now');
    p.setData('startedBy', 'u1');
    await p.queue.add([t('Next', 'u2'), pendingTrack({ info: { title: 'Waiting', author: 'Lil Tjay', duration: 180_000 }, link: 'https://open.spotify.com/track/w' }, { id: 'u3' }, async () => ({ tracks: [], failure: null }), 'spotify') as unknown as Track]);
    const snap = buildSnapshot(p, { channelId: 'text1', messageId: 'm1' })!;
    expect(snap).toMatchObject({ guildId: 'g1', voiceChannelId: 'vc1', textChannelId: 'text1', mode: 'music', startedBy: 'u1', volume: 70, repeatMode: 'queue', position: 42_000, panel: { channelId: 'text1', messageId: 'm1' } });
    expect(snap.history.map((x) => x.info.title)).toEqual(['Old 2', 'Old 1']);
    expect(snap.tracks[1]).toMatchObject({ pending: { link: 'https://open.spotify.com/track/w', sourceName: 'spotify' }, requesterId: 'u3' });
    expect(JSON.stringify(snap)).not.toMatch(/lyrics|syncedLyrics/i);

    await writeSnapshot(JSON.parse(JSON.stringify(snap)) as Snapshot);
    const { client, manager, created } = world({ vc1: 2 });
    await restoreFromSnapshots(client, manager);
    const r = created[0]!;
    expect(r.volume).toBe(70);
    expect(r.repeatMode).toBe('queue');
    expect(r.getData('startedBy')).toBe('u1');
    expect(r.connect).toHaveBeenCalled();
    expect(r.queue.current?.info.title).toBe('Now');
    expect((r.queue.current!.userData as { match: { link: string } }).match.link).toBe('https://open.spotify.com/track/Now');
    const position = (r.play.mock.calls[0]![0] as unknown as { position: number }).position;
    expect(position).toBeGreaterThanOrEqual(42_000); // where it was, plus the time since
    expect(r.queue.tracks.map((x) => x.info.title)).toEqual(['Next', 'Waiting']);
    expect(isPending(r.queue.tracks[1])).toBe(true); // matched again when it comes up
    expect((r.queue.tracks[0]!.requester as { id: string }).id).toBe('u2');
    expect(recentHistory('g1').map((x) => x.info.title)).toEqual(['Old 2', 'Old 1']);
  });

  it('nobody left in the voice channel (or the server is gone): not rejoined, the snapshot is dropped', async () => {
    const p = fakePlayer('g1', 'empty');
    p.queue.current = t('Now');
    await writeSnapshot(buildSnapshot(p, null)!);
    const q = fakePlayer('gone', 'vc1');
    q.queue.current = t('Now');
    await writeSnapshot(buildSnapshot(q, null)!);
    const { client, manager, created } = world({ empty: 0, vc1: 3 });
    await restoreFromSnapshots(client, manager);
    expect(created).toHaveLength(0);
    expect(await readSnapshots()).toEqual([]);
    expect(humansIn(undefined, 'x')).toBe(0);
    expect(shouldRestore(client.guilds.cache.get('g1'), { voiceChannelId: 'empty' })).toBe(false);
  });

  it('karaoke comes back: singers, the one singing, scores and the panel (a vote in progress becomes the lobby)', async () => {
    const p = fakePlayer();
    setMode(p, 'karaoke');
    const s = newSession({ guildId: 'g1', textChannelId: 'text1', voiceChannelId: 'vc1', starterId: 'host', lyricsOff: true });
    s.messageId = 'panel1';
    const entry = (u: string) => ({ userId: u, name: `N ${u}`, song: { title: `S ${u}`, author: 'A', duration: 200_000 }, track: t(`S ${u}`), backing: false, synced: false });
    signUp(s, entry('b'));
    s.current = entry('a');
    s.phase = 'singing';
    s.scores.set('c', { name: 'N c', points: 6, songs: 1 });
    startSession(s);
    p.queue.current = { ...t('S a'), userData: { karaoke: 'a' } } as Track;
    const snap = JSON.parse(JSON.stringify(buildSnapshot(p, null))) as Snapshot;
    endSession('g1');
    await writeSnapshot(snap);
    const { client, manager, created } = world({ vc1: 3 });
    await restoreFromSnapshots(client, manager);
    const k = karaokeSession('g1')!;
    expect(modeOf(created[0]!)).toBe('karaoke');
    expect(k).toMatchObject({ phase: 'singing', messageId: 'panel1', starterId: 'host' });
    expect(k.current?.userId).toBe('a');
    expect(k.line.map((e) => e.userId)).toEqual(['b']);
    expect(k.scores.get('c')).toEqual({ name: 'N c', points: 6, songs: 1 });
    expect((created[0]!.queue.current!.userData as { karaoke?: string }).karaoke).toBe('a');
    // Voting: its 20 seconds are over after a restart
    const voting = loadKaraoke('g1', { ...saveKaraoke(k), phase: 'voting', current: null }, (x) => ({ info: x.info }) as Track);
    expect(voting.phase).toBe('lobby');
  });

  it('a resumed session: the running track and position come from Lavalink, the queue from the snapshot; no snapshot = ended', async () => {
    const p = fakePlayer();
    p.queue.current = t('Now');
    await p.queue.add([t('Next')]);
    await writeSnapshot(buildSnapshot(p, { channelId: 'text1', messageId: 'm1' })!);
    const { client, manager, created } = world({ vc1: 2 });
    const node = { id: 'main', destroyPlayer: vi.fn(async () => undefined) } as unknown as LavalinkNode;
    const lp = (guildId: string) => ({ guildId, track: { encoded: t('Now').encoded, info: t('Now').info, pluginInfo: {} }, volume: 70, paused: false, state: { position: 95_000, connected: true, time: 0, ping: 0 }, voice: {}, filters: {} });
    const done = await resumePlayers(client, manager, node, [lp('g1'), lp('nosnap')] as never);
    expect([...done]).toEqual(['g1']);
    const r = created[0]!;
    expect(r.play).not.toHaveBeenCalled(); // it never stopped: no replay
    expect(r.lastPosition).toBe(95_000);
    expect(r.queue.current?.info.title).toBe('Now');
    expect(r.queue.tracks.map((x) => x.info.title)).toEqual(['Next']);
    expect(r.connect).toHaveBeenCalled(); // rejoins voice with the new Discord session
    expect(node.destroyPlayer).toHaveBeenCalledWith('nosnap');
  });

  it('TTL: an hour after the last save (refreshed on each save); the Lavalink session is kept too', async () => {
    const p = fakePlayer();
    p.queue.current = t('Now');
    const before = Date.now();
    await writeSnapshot(buildSnapshot(p, null)!);
    const doc = await PlayerSnapshot.findById('g1').lean();
    expect(doc!.expiresAt.getTime()).toBeGreaterThanOrEqual(before + snapshotRules.ttlMs);
    const indexes = await PlayerSnapshot.collection.indexes();
    expect(indexes.find((i) => i.key.expiresAt)?.expireAfterSeconds).toBe(0);
    await saveSessionId('abc123');
    expect(await savedSessionId()).toBe('abc123');
    expect((await readSnapshots()).map((s) => s.guildId)).toEqual(['g1']); // the session isn't a player
    await deleteSnapshot('g1');
    expect(await readSnapshot('g1')).toBeNull();
    // TTS mode and an empty player aren't saved
    const tts = fakePlayer();
    setMode(tts, 'tts');
    tts.queue.current = t('clip');
    expect(buildSnapshot(tts, null)).toBeNull();
    expect(buildSnapshot(fakePlayer(), null)).toBeNull();
  });

  it('the saved Lavalink session stays while Lavalink is connected (refreshed), and a new session replaces it', async () => {
    await saveSessionId('old-session');
    // An hour minus a minute later: about to expire
    await PlayerSnapshot.updateOne({ _id: 'lavalink-session' }, { $set: { expiresAt: new Date(Date.now() + 60_000) } });
    const nodes = new Map([['main', { connected: true, sessionId: 'old-session' }]]);
    await keepSessionAlive({ nodeManager: { nodes } } as never);
    const doc = await PlayerSnapshot.findById('lavalink-session').lean();
    expect(doc!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
    expect(await savedSessionId()).toBe('old-session');
    // Not connected: left alone (it expires if Lavalink never comes back)
    await keepSessionAlive({ nodeManager: { nodes: new Map([['main', { connected: false, sessionId: 'x' }]]) } } as never);
    expect(await savedSessionId()).toBe('old-session');
    // Lavalink restarted: the new session replaces the old one
    await saveSessionId('new-session');
    expect(await savedSessionId()).toBe('new-session');
    expect(await PlayerSnapshot.countDocuments({ _id: 'lavalink-session' })).toBe(1);
  });

  it('resumes from the saved position plus the time since, but not past the end; paused stays put', () => {
    const cur = { info: { duration: 200_000 } } as never;
    expect(resumeAt({ position: 60_000, savedAt: 1_000, paused: false, current: cur }, 11_000)).toBe(70_000);
    expect(resumeAt({ position: 60_000, savedAt: 1_000, paused: true, current: cur }, 11_000)).toBe(60_000);
    expect(resumeAt({ position: 190_000, savedAt: 0, paused: false, current: cur }, 9_000)).toBe(0);
  });

  it('everyone leaving: "Left because everyone left" is posted once, even when the bot\'s own leave re-checks', async () => {
    const sent: string[] = [];
    const client = { channels: { cache: { get: () => ({ isSendable: () => true, send: async (t: string) => { sent.push(t); } }) } } } as unknown as Client;
    let finish!: () => void;
    const p = fakePlayer();
    p.destroy = vi.fn(() => new Promise<undefined>((r) => { finish = () => r(undefined); })) as never;
    // The last person leaves, then the bot's own leave triggers the check again before the player is gone
    const first = leaveWithNote(client, p, 'Left because everyone left the voice channel.', 'alone');
    const second = leaveWithNote(client, p, 'Left because everyone left the voice channel.', 'alone');
    finish();
    await Promise.all([first, second]);
    expect(sent).toEqual(['Left because everyone left the voice channel.']);
    expect(p.destroy).toHaveBeenCalledTimes(1);
  });

  it('shutdown: players are left alone (no "Stopped." panel, status kept, snapshot kept)', async () => {
    const p = fakePlayer();
    p.queue.current = t('Now');
    await writeSnapshot(buildSnapshot(p, null)!);
    holdPlayers();
    onPlayerDestroy({} as Client, p);
    await new Promise((r) => setTimeout(r, 50));
    expect(await readSnapshot('g1')).not.toBeNull();
    expect(vi.mocked(clearNowPlaying)).not.toHaveBeenCalled();
  });
});
