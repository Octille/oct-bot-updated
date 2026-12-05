import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client } from 'discord.js';
import type { Player } from 'lavalink-client';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

// One server in TTS mode; each part's synthesis is resolved by hand, and Lavalink's queue is a plain list
const world = vi.hoisted(() => ({
  player: null as unknown,
  handlers: new Map<string, (...args: unknown[]) => void>(),
  parts: [] as { text: string; voice?: string; resolve: (wav: Buffer | null) => void }[],
  /** What the engine answers to a Preview sample: the voice it used. */
  sampleVoice: 'kristin' as string | null,
}));
vi.mock('../src/music/manager', () => ({
  lavalink: () => ({ getPlayer: () => world.player, on: (e: string, h: (...args: unknown[]) => void) => world.handlers.set(e, h) }),
  endMusic: vi.fn(),
}));
vi.mock('../src/music/voiceStatus', () => ({ showStatus: vi.fn(), clearNowPlaying: vi.fn(), ttsStatusText: () => '🎙️ TTS mode' }));
vi.mock('../src/models/GuildSettings', () => ({ getGuildSettings: async () => ({ tts: { enabled: true, channelIds: [] } }) }));
vi.mock('../src/models/User', () => ({ User: { findById: () => ({ lean: async () => null }) } }));
vi.mock('../src/tts/engine', () => ({
  synthesize: (text: string, voice: string) => new Promise<Buffer | null>((resolve) => world.parts.push({ text, voice, resolve })),
  sample: async () => (world.sampleVoice ? { wav: Buffer.from('RIFF'), voice: world.sampleVoice } : null),
  // The "audio" is the part's text, with the silence added around it written out
  padWav: (wav: Buffer, lead: number, tail: number) => Buffer.from(`${lead}|${wav.toString()}|${tail}`),
  storeClip: (wav: Buffer) => ({ id: wav.toString(), url: wav.toString() }),
  forgetClip: vi.fn(), clipIdOf: vi.fn(), describeTiming: vi.fn(),
}));

import { attachTts, previewVoice, sayFor } from '../src/tts/mode';
import { setMode } from '../src/tts/state';
import { ttsRules } from '../src/content/tts';

const lead = ttsRules.leadMs;

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('TTS plays a message in parts', () => {
  const data = new Map<string, unknown>();
  const played: string[] = [];
  const player = {
    guildId: 'g', connected: true, voiceChannelId: 'vc', textChannelId: 't', playing: false,
    queue: { current: null as unknown, tracks: [] as { info: { uri: string } }[], previous: [], add: async (t: { info: { uri: string } }) => void player.queue.tracks.push(t) },
    getData: (k: string) => data.get(k), setData: (k: string, v: unknown) => data.set(k, v),
    search: async ({ query }: { query: string }) => ({ loadType: 'track', tracks: [{ info: { uri: query } }] }),
    play: async () => {
      const next = player.queue.tracks.shift();
      if (next) played.push(next.info.uri);
      player.playing = !!next;
    },
  };
  const client = { user: { id: 'bot' }, channels: { cache: new Map() } } as unknown as Client;
  /** Lavalink finished everything it had. */
  const queueEnd = () => {
    player.playing = false;
    world.handlers.get('queueEnd')!(player, { userData: { tts: 1 }, info: { uri: '' } });
  };

  beforeEach(() => {
    world.player = player;
    setMode(player as unknown as Player, 'tts');
    attachTts(client);
  });

  it('starts the first part at once, queues the next, and pads only where speech starts from quiet', async () => {
    const text = 'The purple kettle sang softly while seven turtles waited outside the old bakery. Then the rain came, and everyone went home. The end of a long day.';
    expect(await sayFor(client, player as unknown as Player, 'u1', 'Oct', text)).toBe('ok');
    expect(world.parts.length).toBe(2);
    const [first, second] = world.parts;

    first!.resolve(Buffer.from('A'));
    await tick();
    expect(played).toEqual([`${lead}|A|0`]);

    // Ready while the first part plays: it waits in Lavalink's queue, no lead silence
    player.queue.current = {};
    second!.resolve(Buffer.from('B'));
    await tick();
    expect(player.queue.tracks.map((t) => t.info.uri)).toEqual(['0|B|250']);
    expect(played).toEqual([`${lead}|A|0`]);

    // Lavalink plays it after the first (lavalink-client does that); then the message is done
    await player.play();
    queueEnd();

    // The next message starts from quiet again; a late part also gets the lead silence
    await sayFor(client, player as unknown as Player, 'u1', 'Oct', 'Short one. ' + 'And then a second sentence that is long enough to be a part of its own, surely.');
    const [, , third, fourth] = world.parts;
    third!.resolve(Buffer.from('C'));
    await tick();
    expect(played.at(-1)).toBe(`${lead}|C|0`);
    queueEnd(); // C finished before D was ready
    fourth!.resolve(Buffer.from('D'));
    await tick();
    expect(played.at(-1)).toBe(`${lead}|D|250`);
  });
});

describe('/tts voice Preview', () => {
  const client = { user: { id: 'bot' }, channels: { cache: new Map() } } as unknown as Client;
  const data = new Map<string, unknown>();
  const player = { guildId: 'g', connected: true, voiceChannelId: 'vc', getData: (k: string) => data.get(k), setData: (k: string, v: unknown) => data.set(k, v), queue: { tracks: [] }, playing: true };
  let user = 0;

  it('plays in the voice channel when the member listens to OctBot in TTS mode', async () => {
    world.player = player;
    setMode(player as unknown as Player, 'tts');
    world.parts.length = 0;
    expect(await previewVoice(client, 'g', `p${++user}`, 'vc', 'kristin')).toBe('voice');
    expect(world.parts.map((p) => p.voice)).toEqual(['kristin']);
    expect(world.parts[0]!.text).toContain('Kristin');
  });

  it('else sends the sample only to them; never over music, and not from another channel', async () => {
    setMode(player as unknown as Player, 'music');
    expect(await previewVoice(client, 'g', `p${++user}`, 'vc', 'kristin')).toEqual({ wav: Buffer.from('RIFF') });
    setMode(player as unknown as Player, 'tts');
    expect(await previewVoice(client, 'g', `p${++user}`, 'other', 'kristin')).toEqual({ wav: Buffer.from('RIFF') });
  });

  it('says when the voice is still downloading or the engine is down, and limits how often', async () => {
    world.sampleVoice = 'british';
    expect(await previewVoice(client, null, `p${++user}`, null, 'kristin')).toBe('missing');
    world.sampleVoice = null;
    expect(await previewVoice(client, null, `p${++user}`, null, 'kristin')).toBeNull();
    world.sampleVoice = 'kristin';
    const who = `p${++user}`;
    await previewVoice(client, null, who, null, 'kristin');
    expect(await previewVoice(client, null, who, null, 'kristin')).toBe('busy');
  });
});
