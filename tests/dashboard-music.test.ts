import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
// The real voiceCheck / leaveCheck rules, with a stand-in player and nothing sent to Discord
const world = vi.hoisted(() => ({ player: null as unknown, notes: [] as string[], refreshed: 0, seat: 'in-channel' as string }));
const covers = vi.hoisted(() => ({ asked: [] as unknown[][] }));
vi.mock('../src/music/lazy', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/music/lazy')>()),
  fillArtwork: vi.fn(async (tracks: unknown[]) => { covers.asked.push([...tracks]); return 0; }),
}));
vi.mock('../src/music/manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/music/manager')>()),
  lavalink: () => ({ getPlayer: () => world.player }),
  nodeReady: () => true,
  postMusicNote: vi.fn(async (_c: unknown, _p: unknown, text: string) => void world.notes.push(text)),
  refreshPanel: vi.fn(async () => void world.refreshed++),
}));

import { createHash } from 'node:crypto';
import { DiscordAPIError, PermissionFlagsBits, PermissionsBitField, type Client } from 'discord.js';
import { useTestDatabase } from './helpers/db';
import { HttpError, route } from '../src/services/dashboardApi';
import { DashboardSession } from '../src/models/DashboardSession';

const USER = '460509056487129090';
const GUILD = '111111111111111111';
const VC = '222222222222222222';
const sid = (t: string) => createHash('sha256').update(t).digest('hex');

type Seat = 'in-channel' | 'elsewhere' | 'moderator-elsewhere' | 'not-member';
const track = (title: string) => ({ info: { title, author: 'Artist', duration: 180_000, isSeekable: true, isStream: false, artworkUrl: null, sourceName: 'soundcloud' }, requester: { id: USER, username: 'oct' }, userData: {} });

function fakePlayer(opts: { tts?: boolean } = {}) {
  const tracks = [track('Second'), track('Third')];
  return {
    guildId: GUILD,
    connected: true,
    voiceChannelId: VC,
    position: 30_000,
    paused: false,
    repeatMode: 'off',
    volume: 80,
    getData: (k: string) => (k === 'mode' ? (opts.tts ? 'tts' : 'music') : k === 'startedBy' ? 'someone-else' : undefined),
    queue: {
      current: track('First'),
      tracks,
      add: vi.fn(async (t: unknown, i?: number) => void (i === undefined ? tracks.push(t as never) : tracks.splice(i, 0, t as never))),
      remove: vi.fn(async (i: number) => tracks.splice(i, 1)),
      // Like lavalink-client: one removed track comes back on its own, not in an array
      splice: vi.fn(async (i: number, n: number) => {
        const out = tracks.splice(i, n);
        return out.length === 1 ? out[0] : out;
      }),
    },
    skip: vi.fn(async () => {}),
    destroy: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
  };
}

function fakeClient(seat: Seat): Client {
  world.seat = seat;
  // Like discord.js: a member's voice state is read live (from the voice states cache), so a cached member still sees where they are now
  const member = {
    id: USER,
    displayName: 'oct',
    user: { id: USER, username: 'oct' },
    get permissions() {
      return world.seat === 'moderator-elsewhere' ? new PermissionsBitField([PermissionFlagsBits.ManageChannels]) : new PermissionsBitField([]);
    },
    get voice() {
      const id = world.seat === 'in-channel' ? VC : world.seat === 'not-member' ? null : '333333333333333333';
      return { channelId: id, channel: id ? { id } : null };
    },
  };
  const guild = {
    id: GUILD,
    name: 'Octopolis',
    icon: null,
    channels: { cache: new Map([[VC, { id: VC, name: 'Chill Lounge' }]]) },
    roles: { cache: new Map() },
    // Someone else is listening too, so the user isn't "alone with OctBot" (the /leave rule)
    voiceStates: { cache: new Map([[USER, { id: USER, channelId: seat === 'in-channel' ? VC : null, member: { user: { bot: false } } }], ['friend', { id: 'friend', channelId: VC, member: { user: { bot: false } } }]]) },
    members: {
      me: { permissions: new PermissionsBitField([]) },
      fetch: vi.fn(async () => {
        if (seat === 'not-member') throw Object.assign(Object.create(DiscordAPIError.prototype), { code: 10007 });
        return member;
      }),
    },
  };
  return { isReady: () => true, user: { id: 'bot' }, guilds: { cache: new Map([[GUILD, guild]]) }, users: { cache: new Map() } } as unknown as Client;
}

const status = async (p: Promise<[number, unknown?]>) => p.then(([code]) => code, (e) => (e instanceof HttpError ? e.status : e?.name));

describe('dashboard music: who can control it', () => {
  useTestDatabase();
  let session: string;
  beforeEach(async () => {
    world.player = fakePlayer();
    world.notes.length = 0;
    session = sid('t'.repeat(43));
    // A music-only session: the user manages nothing
    await route(null, '/internal/sessions', { id: session, userId: USER, username: 'oct', avatar: null, guildIds: [], csrf: 'c'.repeat(43) });
  });
  const act = (seat: Seat, action: unknown) => route(fakeClient(seat), '/internal/music/action', { session, guildId: GUILD, action });

  it('in OctBot\'s voice channel: the action runs and is posted in the music channel', async () => {
    const [code, body] = (await act('in-channel', { type: 'skip' })) as [number, { line: string }];
    expect(code).toBe(200);
    expect(body.line).toBe('oct skipped First from the dashboard.');
    expect(world.notes).toEqual(['<@460509056487129090> skipped **First** from the dashboard.']);
  });

  it('not in the voice channel: 403 with "join the channel", nothing happens', async () => {
    const [code, body] = (await act('elsewhere', { type: 'skip' })) as [number, { error: string }];
    expect(code).toBe(403);
    expect(body.error).toMatch(/Join that channel/);
    expect(body.error).toContain('#Chill Lounge');
    expect((world.player as ReturnType<typeof fakePlayer>).skip).not.toHaveBeenCalled();
    expect(world.notes).toEqual([]);
  });

  it('duplicates over the whole queue; the queue past #100 a page at a time (absolute positions, member only)', async () => {
    const p = world.player as ReturnType<typeof fakePlayer>;
    // 150 songs, where #120 repeats #3 and #149 repeats what's playing
    p.queue.tracks.splice(0, p.queue.tracks.length, ...Array.from({ length: 150 }, (_, i) => track(`Song ${i + 1}`)));
    p.queue.tracks[119] = track('Song 3');
    p.queue.tracks[148] = track('First');
    const [, state] = (await route(fakeClient('in-channel'), '/internal/music/state', { session, guildId: GUILD })) as [number, { duplicates: number; queue: unknown[]; queueCount: number }];
    expect(state.duplicates).toBe(2);
    expect(state.queue).toHaveLength(100);
    expect(state.queueCount).toBe(150);
    const [code, page] = (await route(fakeClient('in-channel'), '/internal/music/queue', { session, guildId: GUILD, offset: 100, limit: 100 })) as [number, { total: number; offset: number; tracks: { title: string }[] }];
    expect(code).toBe(200);
    expect(page.total).toBe(150);
    expect(page.offset).toBe(100);
    expect(page.tracks).toHaveLength(50);
    expect(page.tracks[0]!.title).toBe('Song 101'); // offset 100 = #101
    // Covers are fetched for exactly the songs on that page (the response doesn't wait for them)
    expect(covers.asked.at(-1)!.map((t) => (t as { info: { title: string } }).info.title)).toEqual(p.queue.tracks.slice(100).map((t) => t.info.title));
    expect(covers.asked.at(-1)).toHaveLength(50);
    expect(await status(route(fakeClient('in-channel'), '/internal/music/queue', { session, guildId: GUILD, offset: 0, limit: 101 }))).toBe('ZodError'); // a 400 over HTTP
    const stranger = sid('q'.repeat(43));
    await route(null, '/internal/sessions', { id: stranger, userId: '999999999999999998', username: 'x', avatar: null, guildIds: [], csrf: 'c'.repeat(43) });
    expect(await status(route(fakeClient('not-member'), '/internal/music/queue', { session: stranger, guildId: GUILD, offset: 0, limit: 10 }))).toBe(403);
  });

  it('a member with Manage Channels can control it from anywhere (same as the player buttons)', async () => {
    expect((await act('moderator-elsewhere', { type: 'pause' }))[0]).toBe(200);
  });

  it('Stop follows /leave: not the starter and not alone → 403', async () => {
    const [code, body] = (await act('in-channel', { type: 'stop' })) as [number, { error: string }];
    expect(code).toBe(403);
    expect(body.error).toMatch(/Only the person who started the music/);
  });

  it('the page shows who may control it; a non-member gets nothing', async () => {
    const [, inside] = (await route(fakeClient('in-channel'), '/internal/music/state', { session, guildId: GUILD })) as [number, { canControl: boolean; now: { title: string } }];
    expect(inside.canControl).toBe(true);
    expect(inside.now.title).toBe('First');
    const [, outside] = (await route(fakeClient('elsewhere'), '/internal/music/state', { session, guildId: GUILD })) as [number, { canControl: boolean; controlNote: string }];
    expect(outside.canControl).toBe(false);
    expect(outside.controlNote).toMatch(/#Chill Lounge/);
    // Actions always re-check membership with Discord
    expect(await status(route(fakeClient('not-member'), '/internal/music/action', { session, guildId: GUILD, action: { type: 'skip' } }))).toBe(403);
    // Reads cache membership for a minute (pages poll); someone never seen in the server gets 403
    const stranger = sid('s'.repeat(43));
    await route(null, '/internal/sessions', { id: stranger, userId: '999999999999999999', username: 'x', avatar: null, guildIds: [], csrf: 'c'.repeat(43) });
    expect(await status(route(fakeClient('not-member'), '/internal/music/state', { session: stranger, guildId: GUILD }))).toBe(403);
  });

  it('a music-only server can\'t reach the settings (no Manage Server)', async () => {
    expect(await status(route(fakeClient('in-channel'), '/internal/guilds/settings', { session, guildId: GUILD }))).toBe(403);
    expect(await status(route(fakeClient('in-channel'), '/internal/guilds/settings/change', { session, guildId: GUILD, rev: 0, change: { key: 'gamblingEnabled', value: false } }))).toBe(403);
  });

  it('queue edits: move, remove and jump use 1-based positions and refuse ones past the end', async () => {
    const p = world.player as ReturnType<typeof fakePlayer>;
    expect((await act('in-channel', { type: 'move', from: 2, to: 1 }))[0]).toBe(200);
    expect(p.queue.tracks.map((t) => t.info.title)).toEqual(['Third', 'Second']);
    expect((await act('in-channel', { type: 'remove', position: 3 }))[0]).toBe(400);
    expect((await act('in-channel', { type: 'remove', position: 1 }))[0]).toBe(200);
    expect(p.queue.tracks.map((t) => t.info.title)).toEqual(['Second']);
    expect((await act('in-channel', { type: 'volume', value: 101 }).catch((e) => e.name))).toBe('ZodError');
  });

  it('TTS mode: the music page shows nothing playing and actions are refused', async () => {
    world.player = fakePlayer({ tts: true });
    const [, state] = (await route(fakeClient('in-channel'), '/internal/music/state', { session, guildId: GUILD })) as [number, { playing: boolean; ttsMode: boolean }];
    expect(state).toMatchObject({ playing: false, ttsMode: true });
    expect((await act('in-channel', { type: 'skip' }))[0]).toBe(400);
  });

  it('login keeps only the user\'s servers OctBot is in; the picker lists music-only and "Add OctBot" servers', async () => {
    const id = sid('l'.repeat(43));
    const OTHER = '444444444444444444'; // a server without OctBot that the user is in
    const NOBOT = '555555555555555555'; // a server the user manages without OctBot
    await route(fakeClient('in-channel'), '/internal/sessions', {
      id, userId: USER, username: 'oct', avatar: null, csrf: 'c'.repeat(43), guildIds: [NOBOT],
      managed: [{ id: NOBOT, name: 'My Other Server', icon: null }], memberGuildIds: [GUILD, OTHER, NOBOT],
    });
    const doc = await DashboardSession.findById(id).lean();
    expect(doc?.sharedIds).toEqual([GUILD]); // OTHER isn't kept: OctBot isn't there
    const [, body] = (await route(fakeClient('in-channel'), '/internal/guilds', { session: id })) as [number, { servers: unknown[]; musicOnly: { id: string }[]; addable: { name: string }[] }];
    expect(body.servers).toEqual([]);
    expect(body.musicOnly.map((g) => g.id)).toEqual([GUILD]);
    expect(body.addable.map((g) => g.name)).toEqual(['My Other Server']);
  });
});
