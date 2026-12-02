import { describe, expect, it, vi } from 'vitest';
import { DiscordAPIError } from 'discord.js';
import type { Client } from 'discord.js';
import type { Player, Track } from 'lavalink-client';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

import { logError } from '../src/lib/logger';
import { sendPanel } from '../src/music/manager';
import { nowPlayingPanel, panelState } from '../src/music/panel';

const track = { encoded: 'enc', info: { title: 'F.N', author: 'Lil Tjay', duration: 224_000, isSeekable: true, isStream: false, uri: 'https://open.spotify.com/track/x', artworkUrl: null, sourceName: 'youtube', identifier: 'x' }, requester: { id: 'u1' }, userData: {} } as unknown as Track;
const player = (textChannelId: string) => ({ guildId: 'g1', textChannelId, voiceChannelId: 'vc1', paused: false, repeatMode: 'off', volume: 80, position: 0, queue: { tracks: [] } }) as unknown as Player;
const refusedErr = () => new DiscordAPIError({ code: 50001, message: 'Missing Access' }, 50001, 403, 'POST', '/channels/text1/messages', {});

/** Channels by id: each records what was sent; `refuse` makes it throw Discord's Missing Access. */
function fakeClient(refuse: string[] = []) {
  const sent: Record<string, unknown[]> = {};
  const channel = (id: string, type: number) => ({
    id, type, isSendable: () => true,
    send: vi.fn(async (p: unknown) => {
      if (refuse.includes(id)) throw refusedErr();
      (sent[id] ??= []).push(p);
      return { id: `m-${id}`, channelId: id };
    }),
  });
  const channels = new Map([['text1', channel('text1', 0)], ['vc1', channel('vc1', 2)]]);
  return { client: { channels: { cache: channels } } as unknown as Client, channels, sent };
}

describe('the now-playing panel', () => {
  it('is posted, public, in the channel /play was used in (as before)', async () => {
    const { client, channels, sent } = fakeClient();
    const p = player('text1');
    const msg = await sendPanel(client, p, channels.get('text1') as never, nowPlayingPanel(panelState(p), track));
    expect(msg.channelId).toBe('text1');
    expect(sent.text1).toHaveLength(1);
    expect(sent.vc1).toBeUndefined();
  });

  it('if Discord refuses that channel, it goes to the voice channel\'s chat instead of nowhere (logged, no user data)', async () => {
    vi.mocked(logError).mockClear();
    const { client, channels, sent } = fakeClient(['text1']);
    const p = player('text1');
    const msg = await sendPanel(client, p, channels.get('text1') as never, nowPlayingPanel(panelState(p), track));
    expect(msg.channelId).toBe('vc1');
    expect(sent.vc1).toHaveLength(1);
    expect(p.textChannelId).toBe('vc1'); // later panels and notes go there too
    const logged = String(vi.mocked(logError).mock.calls[0]?.[1]);
    expect(logged).toMatch(/refused the panel in channel text1/);
    expect(logged).not.toMatch(/F\.N|Lil Tjay|u1/);
  });

  it('the ended state still shows: "Played", the note, and no buttons', () => {
    const p = player('text1');
    const ended = nowPlayingPanel(panelState(p), track, 'Finished.');
    const json = JSON.stringify(ended.components.map((c) => c.toJSON()));
    expect(json).toContain('Played');
    expect(json).toContain('Finished.');
    expect(json).not.toContain('"type":2'); // no buttons
    const live = JSON.stringify(nowPlayingPanel(panelState(p), track).components.map((c) => c.toJSON()));
    expect(live).toContain('Now playing');
    expect(live).toContain('"type":2'); // the control buttons
  });
});
