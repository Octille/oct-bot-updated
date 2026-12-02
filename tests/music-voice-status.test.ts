import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from 'lavalink-client';
import { book, clearLeftover, clearNowPlaying, looksLikeOurs, showNowPlaying, statusText, voiceStatusRules } from '../src/music/voiceStatus';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
vi.mock('../src/models/GuildSettings', () => ({ getGuildSettings: vi.fn(async (id: string) => (id === 'off' ? { music: { voiceStatus: false } } : {})) }));

const CH = 'vc1';
const track = (title: string, author: string) => ({ info: { title, author, duration: 200_000 } }) as unknown as Track;

/** A client whose REST put is recorded, in a server where the bot has (or lacks) Set Voice Channel Status. */
function fakeClient(guildId = 'g1', allowed = true) {
  const put = vi.fn(async () => undefined);
  const channel = { permissionsFor: () => ({ has: () => allowed }) };
  const guild = { id: guildId, channels: { cache: new Map([[CH, channel]]) }, members: { me: {} } };
  return { client: { rest: { put }, guilds: { cache: new Map([[guildId, guild]]) } } as never, put };
}

beforeEach(() => {
  book.current.clear();
  book.ours.clear();
  book.channelOf.clear();
});

describe('status text', () => {
  it('"<icon> Title - Artist", cut to Discord\'s 500 characters', () => {
    expect(statusText({ title: 'Closer', author: 'The Chainsmokers' }, '🎵')).toBe('🎵 Closer - The Chainsmokers');
    const long = statusText({ title: 'x'.repeat(600), author: 'A' }, '🎵');
    expect(long.length).toBe(voiceStatusRules.maxLength);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('setting and clearing the status', () => {
  it('sets it when the channel has no status, and clears only our own text', async () => {
    const { client, put } = fakeClient();
    book.onRaw({ t: 'GUILD_CREATE', d: { channels: [{ id: CH, status: null }] } });
    await showNowPlaying(client, 'g1', CH, track('Closer', 'The Chainsmokers'));
    expect(put).toHaveBeenCalledTimes(1);
    const text = (put.mock.calls[0] as unknown as [string, { body: { status: string } }])[1].body.status;
    expect(text).toMatch(/ Closer - The Chainsmokers$/);
    expect(book.ours.get(CH)).toBe(text);
    await clearNowPlaying(client, 'g1');
    expect(put).toHaveBeenLastCalledWith(`/channels/${CH}/voice-status`, { body: { status: '' } });
  });

  it("never overwrites a status someone else set, and doesn't clear it later", async () => {
    const { client, put } = fakeClient();
    book.onRaw({ t: 'GUILD_CREATE', d: { channels: [{ id: CH, status: 'Study session' }] } });
    await showNowPlaying(client, 'g1', CH, track('Closer', 'The Chainsmokers'));
    await clearNowPlaying(client, 'g1');
    expect(put).not.toHaveBeenCalled();
  });

  it('someone replaces our status mid-song: the next song leaves theirs alone, and stopping does too', async () => {
    const { client, put } = fakeClient();
    await showNowPlaying(client, 'g1', CH, track('Song A', 'X'));
    book.onRaw({ t: 'VOICE_CHANNEL_STATUS_UPDATE', d: { id: CH, status: 'Movie night' } });
    await showNowPlaying(client, 'g1', CH, track('Song B', 'X'));
    await clearNowPlaying(client, 'g1');
    expect(put).toHaveBeenCalledTimes(1); // only Song A
  });

  it('a repeat of the same track (loop) sends nothing new', async () => {
    const { client, put } = fakeClient();
    await showNowPlaying(client, 'g1', CH, track('Song A', 'X'));
    await showNowPlaying(client, 'g1', CH, track('Song A', 'X'));
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('skipped quietly without the permission, or when the server turned it off', async () => {
    const noPerm = fakeClient('g1', false);
    await showNowPlaying(noPerm.client, 'g1', CH, track('Song A', 'X'));
    expect(noPerm.put).not.toHaveBeenCalled();
    const off = fakeClient('off');
    await showNowPlaying(off.client, 'off', CH, track('Song A', 'X'));
    expect(off.put).not.toHaveBeenCalled();
  });

  it('after a restart: clears a leftover status that starts with our icon, never anyone else\'s', async () => {
    expect(looksLikeOurs('🎵 Closer - The Chainsmokers')).toBe(true);
    expect(looksLikeOurs('Study session')).toBe(false);
    const { client, put } = fakeClient();
    book.onRaw({ t: 'VOICE_CHANNEL_STATUS_UPDATE', d: { id: CH, status: 'Study session' } });
    await clearLeftover(client, CH);
    expect(put).not.toHaveBeenCalled();
    book.onRaw({ t: 'VOICE_CHANNEL_STATUS_UPDATE', d: { id: CH, status: '🎵 Old Song - X' } });
    await clearLeftover(client, CH);
    expect(put).toHaveBeenCalledWith(`/channels/${CH}/voice-status`, { body: { status: '' } });
  });
});

describe('a forced disconnect (right-click → Disconnect)', () => {
  it('leaves our status behind; on rejoin it is ours again and shows the new song', async () => {
    const { client, put } = fakeClient();
    book.onRaw({ t: 'GUILD_CREATE', d: { channels: [{ id: CH, status: null }] } });
    await showNowPlaying(client, 'g1', CH, track('Closer', 'The Chainsmokers'));
    const first = (put.mock.calls[0] as unknown as [string, { body: { status: string } }])[1].body.status;
    // Disconnected by hand: the bot isn't in the channel any more, so clearing fails and the status stays
    put.mockRejectedValueOnce(Object.assign(new Error('Missing Access'), { status: 403 }));
    await clearNowPlaying(client, 'g1');
    expect(book.current.get(CH)).toBe(first);
    expect(book.ours.has(CH)).toBe(false); // forgotten: before the fix, this made it "someone else's"

    // /play rejoins: the stale status is recognised as ours and replaced
    await showNowPlaying(client, 'g1', CH, track('Lucky', 'Jason Mraz'));
    const last = (put.mock.calls.at(-1) as unknown as [string, { body: { status: string } }])[1].body.status;
    expect(last).toMatch(/Lucky - Jason Mraz$/);
  });

  it('a status that only looks similar, without our icon, is still never touched', async () => {
    const { client, put } = fakeClient();
    book.onRaw({ t: 'GUILD_CREATE', d: { channels: [{ id: CH, status: 'Closer - The Chainsmokers 🎵' }] } });
    await showNowPlaying(client, 'g1', CH, track('Lucky', 'Jason Mraz'));
    expect(put).not.toHaveBeenCalled();
    expect(looksLikeOurs('<:oi_music_b_123:999> Old song - Artist')).toBe(true); // an older upload of our icon
    expect(looksLikeOurs('🎙️ TTS mode')).toBe(true);
    expect(looksLikeOurs('<:music:1> their status')).toBe(false);
  });
});
