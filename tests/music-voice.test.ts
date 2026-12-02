import { describe, expect, it, vi } from 'vitest';
import type { Player } from 'lavalink-client';
import type { Client } from 'discord.js';
import { countListeners, leaveBlocker, listenersFor, sweepVoice, type VoiceSeat } from '../src/music/manager';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

const BOT = 'bot';
const seat = (id: string, channelId: string | null, bot: boolean | null = false): VoiceSeat => ({ id, channelId, bot });

/** A Discord client with one server and the given voice states (no member cache, like without the Server Members intent). */
function fakeClient(states: { id: string; channelId: string | null; bot?: boolean }[]) {
  const send = vi.fn();
  const voiceStates = new Map(states.map((s) => [s.id, { id: s.id, channelId: s.channelId, member: s.bot === undefined ? null : { user: { bot: s.bot } } }]));
  const guild = { id: 'g1', voiceStates: { cache: voiceStates }, shard: { send } };
  const client = { user: { id: BOT }, guilds: { cache: new Map([['g1', guild]]) }, users: { cache: new Map() } };
  return { client: client as unknown as Client, send };
}

describe('who is listening (voice states, not the member cache)', () => {
  it('counts people in the bot channel, not the bot, other bots, or other channels', () => {
    const seats = [seat(BOT, 'vc'), seat('a', 'vc'), seat('music-bot', 'vc', true), seat('b', 'other'), seat('c', null)];
    expect(countListeners(seats, 'vc', BOT)).toBe(1);
    expect(countListeners([seat(BOT, 'vc'), seat('a', 'other')], 'vc', BOT)).toBe(0);
  });

  it("someone whose bot flag is unknown counts as a listener (never leave on a guess)", () => {
    expect(countListeners([seat(BOT, 'vc'), seat('unknown', 'vc', null)], 'vc', BOT)).toBe(1);
  });

  it('works from voice states alone: members with no cached profile still count', () => {
    const { client } = fakeClient([{ id: BOT, channelId: 'vc' }, { id: 'a', channelId: 'vc' }]);
    expect(listenersFor(client as never, { guildId: 'g1', voiceChannelId: 'vc' } as Player)).toBe(1);
    const empty = fakeClient([{ id: BOT, channelId: 'vc' }, { id: 'a', channelId: 'other', bot: false }]);
    expect(listenersFor(empty.client as never, { guildId: 'g1', voiceChannelId: 'vc' } as Player)).toBe(0);
  });
});

describe('/leave', () => {
  const base = { userId: 'u', startedBy: 'starter', manageChannels: false, inBotChannel: true, listeners: 3 };
  it('the person who started the music, someone alone with the bot, or Manage Channels', () => {
    expect(leaveBlocker({ ...base, userId: 'starter' })).toBeNull();
    expect(leaveBlocker({ ...base, manageChannels: true, inBotChannel: false })).toBeNull();
    expect(leaveBlocker({ ...base, listeners: 1 })).toBeNull();
  });
  it('anyone else is refused, including someone "alone" in a different channel', () => {
    expect(leaveBlocker(base)).toMatch(/Only the person who started the music/);
    expect(leaveBlocker({ ...base, inBotChannel: false, listeners: 1 })).not.toBeNull();
  });
});

describe('after a restart', () => {
  it('leaves a voice channel the bot is still sitting in without a player (its timers were lost)', async () => {
    const { client, send } = fakeClient([{ id: BOT, channelId: 'vc', bot: true }, { id: 'a', channelId: 'vc', bot: false }]);
    sweepVoice(client as never);
    await new Promise((r) => setImmediate(r));
    expect(send).toHaveBeenCalledWith({ op: 4, d: { guild_id: 'g1', channel_id: null, self_mute: false, self_deaf: false } });
  });

  it('does nothing when the bot is not in voice', () => {
    const { client, send } = fakeClient([{ id: 'a', channelId: 'vc', bot: false }]);
    sweepVoice(client as never);
    expect(send).not.toHaveBeenCalled();
  });
});
