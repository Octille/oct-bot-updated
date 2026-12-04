import { describe, expect, it, vi } from 'vitest';
import type { Client, Guild, GuildMember, User } from 'discord.js';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

// The same player for the panel buttons and the dashboard: one Lavalink player per server
const world = vi.hoisted(() => ({ player: null as unknown, notes: [] as string[], refreshed: 0, skips: 0 }));
vi.mock('../src/music/actions', async (orig) => ({
  ...(await orig<object>()),
  skipAs: vi.fn(async () => { world.skips++; return { text: 'Skipped **F.N**.', voted: false }; }),
}));
vi.mock('../src/music/manager', async (orig) => ({
  ...(await orig<object>()),
  nodeReady: () => true,
  lavalink: () => ({ getPlayer: () => world.player }),
  voiceCheck: () => null,
  leaveCheck: () => null,
  postMusicNote: vi.fn(async (_c: unknown, _p: unknown, text: string) => { world.notes.push(text); }),
  refreshPanel: vi.fn(async () => { world.refreshed++; }),
}));

import { skipAs } from '../src/music/actions';
import { postMusicNote, refreshPanel } from '../src/music/manager';
import { musicAction } from '../src/music/web';

describe('the dashboard is a remote for the same player', () => {
  it('a web skip uses the same skip as the panel button, refreshes the Discord panel and posts one short line', async () => {
    world.player = { guildId: 'g1', connected: true, voiceChannelId: 'vc1', textChannelId: 'text1', getData: () => undefined, queue: { current: { info: { title: 'F.N' } }, tracks: [] } };
    const guild = { id: 'g1', channels: { cache: new Map() } } as unknown as Guild;
    const member = { id: 'u1', displayName: 'Oct' } as unknown as GuildMember;
    const line = await musicAction({} as Client, guild, member, { id: 'u1' } as User, { type: 'skip' } as never);
    expect(vi.mocked(skipAs).mock.calls[0]![0]).toBe(world.player); // the panel's Skip button and /music skip call this same function (vote skip included)
    expect(world.notes).toEqual(['<@u1> skipped **F.N** from the dashboard.']);
    expect(vi.mocked(refreshPanel)).toHaveBeenCalledTimes(1); // the existing Discord panel, never a second one
    expect(vi.mocked(postMusicNote)).toHaveBeenCalledTimes(1);
    expect(line).toBe('Oct skipped F.N from the dashboard.');
  });
});
