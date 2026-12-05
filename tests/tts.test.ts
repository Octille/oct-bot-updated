import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GatewayIntentBits, REST } from 'discord.js';
import type { Client, Message } from 'discord.js';
import type { Player } from 'lavalink-client';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));

// The message handler's world: one server, a player in voice channel "vc", settings and prefs on demand
const world = vi.hoisted(() => ({
  player: null as unknown,
  settings: { tts: { enabled: true, channelIds: [] as string[], badWordFilter: false } as Record<string, unknown> },
  optOut: new Set<string>(),
  spoken: [] as { text: string; voice: string; cancelled?: () => boolean; speed?: string }[],
  /** Synthesis never finishes (the first clip stays "playing", so later ones wait in the queue). */
  hang: false,
}));
vi.mock('../src/music/manager', () => ({ lavalink: () => ({ getPlayer: () => world.player }), endMusic: vi.fn() }));
vi.mock('../src/music/voiceStatus', () => ({ showStatus: vi.fn(), clearNowPlaying: vi.fn(), ttsStatusText: () => '🎙️ TTS mode' }));
vi.mock('../src/models/GuildSettings', () => ({ getGuildSettings: async () => world.settings }));
vi.mock('../src/models/User', () => ({
  User: { findById: (id: string) => ({ lean: async () => ({ settings: { ttsOptOut: world.optOut.has(id), ttsVoice: null } }) }) },
}));
vi.mock('../src/tts/engine', () => ({
  synthesize: vi.fn((text: string, voice: string, cancelled?: () => boolean, _timing?: unknown, speed?: string) => {
    world.spoken.push({ text, voice, cancelled, speed });
    return world.hang ? new Promise(() => undefined) : Promise.resolve(null); // never reaches Lavalink in these tests
  }),
  storeClip: vi.fn(), forgetClip: vi.fn(), clipIdOf: vi.fn(), describeTiming: vi.fn(), sample: vi.fn(),
}));

import { buildIntents, fetchAppFlags, hasMessageContent } from '../src/framework/intents';
import { cleanText, cut, filterBadWords, hasIgnoredPrefix, shouldSkip, speakableName, speechParts, squeezeRepeats, withSpeaker } from '../src/tts/text';
import { ClipQueue, Limiter, UserLimiter } from '../src/tts/queue';
import { invalidateTtsPrefs, invalidateTtsSettings, mayUseTts, onTtsMessage, readsFrom, setMessageContentAvailable } from '../src/tts/mode';
import { isTtsTrack, modeOf, setMode } from '../src/tts/state';
import { leaveBlocker } from '../src/music/manager';

describe('Message Content intent', () => {
  const hasMc = (flags: number | null) => buildIntents(flags).includes(GatewayIntentBits.MessageContent);

  it('is never requested when the app flag is missing', () => {
    expect(hasMc(null)).toBe(false);
    expect(hasMc(0)).toBe(false);
    // Other privileged flags (Server Members, Presence) don't count
    expect(hasMc((1 << 12) | (1 << 13) | (1 << 14) | (1 << 15))).toBe(false);
  });

  it('is requested when approved (bit 18) or "limited" for small bots (bit 19)', () => {
    expect(hasMc(1 << 18)).toBe(true);
    expect(hasMc(1 << 19)).toBe(true);
    expect(hasMessageContent((1 << 19) | (1 << 23))).toBe(true);
  });

  it('never asks for Server Members or Presence', () => {
    const all = buildIntents(0xffffffff);
    expect(all).not.toContain(GatewayIntentBits.GuildMembers);
    expect(all).not.toContain(GatewayIntentBits.GuildPresences);
    expect(buildIntents(null)).toContain(GatewayIntentBits.GuildModeration); // the mod log's audit log entries
  });

  it('fails closed: flags that can\'t be read mean no Message Content', async () => {
    const spy = vi.spyOn(REST.prototype, 'get').mockRejectedValueOnce(new Error('network down'));
    const flags = await fetchAppFlags('token');
    expect(flags).toBeNull();
    expect(hasMc(flags)).toBe(false);
    spy.mockRestore();
  });
});

describe('what is read', () => {
  it('skips // asides and other bots\' commands; code blocks are read as "some code"', () => {
    for (const t of ['// not for tts', '!play song', '$bal', '.help', '?rank', ';;skip', '/tts']) expect(shouldSkip(t), t).toBe(true);
    for (const t of ['hello', '...okay', '! wow', '?', 'lol!', 'look ```js\nx()\n```']) expect(shouldSkip(t), t).toBe(false);
    expect(cleanText('look ```js\nx()\n``` there')).toBe('look some code. there');
  });

  it('links, mentions, emoji, spoilers and markdown become words', () => {
    const names = { user: (id: string) => (id === '1' ? 'Oct' : null), role: () => 'Mods', channel: () => 'general' };
    expect(cleanText('look https://example.com/x?y=1 now', names)).toBe('look a link now');
    expect(cleanText('[my site](https://example.com) is up', names)).toBe('my site is up');
    expect(cleanText('hi <@1> and <@!2>', names)).toBe('hi Oct and someone');
    expect(cleanText('<@&3> in <#4>', names)).toBe('Mods in general');
    expect(cleanText('nice <:pog_champ:123> <a:dance:456>', names)).toBe('nice pog champ dance');
    expect(cleanText('the killer is ||the butler||', names)).toBe('the killer is spoiler');
    expect(cleanText('**bold** _it_ ~~gone~~ `code`', names)).toBe('bold it gone code');
    expect(cleanText('> quoted\n-# small', names)).toBe('quoted small');
    expect(cleanText('😂😂😂 ok 👍🏽', names)).toBe('ok');
    expect(cleanText('meet <t:1700000000:R>', names)).toBe('meet a time');
  });

  it('shortens repeated letters', () => {
    expect(squeezeRepeats('noooo')).toBe('no');
    expect(squeezeRepeats('hmmmm what!!!!')).toBe('hm what!');
    expect(squeezeRepeats('good book')).toBe('good book');
    expect(squeezeRepeats('sooo goooood ------ ~~~~')).toBe('so good - ~');
    expect(cleanText('NOOOOOO wayyyy')).toBe('no way');
  });

  it('nothing worth saying gives ""', () => {
    for (const t of ['', '   ', '😂🔥', '👍🏽', '🇨🇦', '***', '...']) expect(cleanText(t), t).toBe('');
  });

  it('cuts long messages at a word after about 300 characters, then says "and more"', () => {
    const long = 'word '.repeat(100);
    const out = cleanText(long);
    expect(out.length).toBeLessThanOrEqual(300 + ', and more.'.length);
    expect(out.endsWith('word, and more.')).toBe(true);
    expect(cleanText('word '.repeat(20))).toBe(`${'word '.repeat(19)}word`);
    expect(cut('a'.repeat(400)).length).toBe(300);
  });

  it('the bad-word filter says "beep" (and leaves innocent words alone)', () => {
    expect(filterBadWords('what the fuck, shitty day')).toBe('what the beep, beep day');
    expect(filterBadWords('class assassin cocktail Scunthorpe')).toBe('class assassin cocktail Scunthorpe');
    expect(cleanText('fuck this', undefined, { filter: true })).toBe('beep this');
    expect(cleanText('fuck this')).toBe('fuck this');
  });

  it('says the speaker\'s name when the speaker changes or after a quiet spell', () => {
    const last = new Map<string, { userId: string; at: number }>();
    expect(withSpeaker(last, 'g', 'a', 'oct', 'hi', 0)).toBe('oct said, hi');
    expect(withSpeaker(last, 'g', 'a', 'oct', 'again', 5_000)).toBe('again');
    expect(withSpeaker(last, 'g', 'b', 'sam', 'yo', 6_000)).toBe('sam said, yo');
    expect(withSpeaker(last, 'g', 'b', 'sam', 'later', 60_000)).toBe('sam said, later');
    expect(speakableName('✨xXOctXx✨')).toBe('xXOctXx');
    expect(speakableName('🔥🔥')).toBe('someone');
  });
});

describe('limits', () => {
  it('a member can send a few messages back to back, then is limited', () => {
    const l = new UserLimiter(3, 10_000);
    expect(l.allow('g:a', 0)).toBe(true);
    expect(l.allow('g:a', 500)).toBe(true); // a quick second message is read too
    expect(l.allow('g:a', 1_000)).toBe(true);
    expect(l.allow('g:a', 1_500)).toBe(false);
    expect(l.allow('g:b', 1_500)).toBe(true);
    expect(l.allow('g:a', 10_000)).toBe(true); // the first one left the window
  });

  it('a short queue: the oldest waiting clip goes when full, stale clips are dropped', () => {
    const q = new ClipQueue<number>(3, 20_000);
    for (const n of [1, 2, 3]) expect(q.push(n, 0)).toEqual([]);
    expect(q.push(4, 0)).toEqual([1]);
    expect(q.next(1_000)).toBe(2);
    q.push(5, 30_000);
    const dropped: number[] = [];
    expect(q.next(30_000, (n) => dropped.push(n))).toBe(5);
    expect(dropped).toEqual([3, 4]);
    expect(q.next(30_000)).toBeNull();
  });

  it('at most N syntheses at once', async () => {
    const lim = new Limiter(2);
    let running = 0;
    let peak = 0;
    const job = () => lim.run(async () => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
    });
    await Promise.all([job(), job(), job(), job(), job()]);
    expect(peak).toBe(2);
  });
});

describe('modes and the /leave rule', () => {
  it('modes live on the player; TTS clips are marked', () => {
    const data = new Map<string, unknown>();
    const player = { getData: (k: string) => data.get(k), setData: (k: string, v: unknown) => data.set(k, v) } as unknown as Player;
    expect(modeOf(player)).toBe('music');
    setMode(player, 'tts');
    expect(modeOf(player)).toBe('tts');
    expect(isTtsTrack({ userData: { tts: 1 } } as never)).toBe(true);
    expect(isTtsTrack({ userData: {} } as never)).toBe(false);
    expect(isTtsTrack(null)).toBe(false);
  });

  it('switching modes follows the /leave rule, with wording for each mode', async () => {
    const { leaveBlocker: real } = await vi.importActual<{ leaveBlocker: typeof leaveBlocker }>('../src/music/manager');
    const base = { userId: 'x', startedBy: 'a', manageChannels: false, inBotChannel: true, listeners: 3 };
    expect(real({ ...base, tts: true, action: 'switch me to music' })).toBe('Only the person who started TTS mode, someone alone with me, or a member with Manage Channels can switch me to music.');
    expect(real({ ...base, action: 'switch me to TTS' })).toMatch(/started the music.*switch me to TTS/);
    expect(real({ ...base, userId: 'a', tts: true })).toBeNull();
    expect(real({ ...base, listeners: 1, tts: true })).toBeNull();
    expect(real({ ...base, manageChannels: true, tts: true })).toBeNull();
  });

  it('reads from the voice channel\'s chat unless admins picked channels', () => {
    expect(readsFrom({ channelIds: [] }, 'vc')).toEqual(['vc']);
    // The channel /join was used in is read too, without any /settings
    expect(readsFrom({ channelIds: [] }, 'vc', 'general')).toEqual(['vc', 'general']);
    expect(readsFrom({ channelIds: [] }, 'vc', 'vc')).toEqual(['vc']);
    expect(readsFrom({ channelIds: ['c1', 'c2'] }, 'vc', 'general')).toEqual(['c1', 'c2']);
  });
});

describe('TTS reading settings', () => {
  it('names: always, when the speaker changes, or never', () => {
    const last = new Map<string, { userId: string; at: number }>();
    expect(withSpeaker(last, 'g', 'a', 'Oct', 'one', 0, 'en', 'always')).toBe('Oct said, one');
    expect(withSpeaker(last, 'g', 'a', 'Oct', 'two', 1, 'en', 'always')).toBe('Oct said, two');
    expect(withSpeaker(last, 'g', 'a', 'Oct', 'three', 2, 'en', 'change')).toBe('three');
    expect(withSpeaker(last, 'g', 'b', 'Mira', 'four', 3, 'en', 'never')).toBe('four');
  });

  it("a server's prefixes are ignored, any case", () => {
    expect(hasIgnoredPrefix('  ~quiet please', ['~'])).toBe(true);
    expect(hasIgnoredPrefix('NOTE: hi', ['note:'])).toBe(true);
    expect(hasIgnoredPrefix('hello', ['~', 'note:'])).toBe(false);
    expect(hasIgnoredPrefix('hello', [])).toBe(false);
  });

  it("a server's length limit cuts sooner or later", () => {
    const long = 'word '.repeat(100);
    expect(cleanText(long, undefined, { maxChars: 100 }).length).toBeLessThanOrEqual(100 + ', and more.'.length);
    expect(cleanText(long, undefined, { maxChars: 500 })).toBe(long.trim());
  });

  it('roles: everyone when none are picked, else members with one of them', () => {
    expect(mayUseTts({ allowedRoleIds: [] }, [])).toBe(true);
    expect(mayUseTts({ allowedRoleIds: ['r1', 'r2'] }, ['x', 'r2'])).toBe(true);
    expect(mayUseTts({ allowedRoleIds: ['r1'] }, ['x'])).toBe(false);
  });

  it("the queue keeps the server's limit, dropping the oldest", () => {
    const q = new ClipQueue<number>(5, 20_000);
    for (const n of [1, 2, 3]) q.push(n, 0, 2);
    expect(q.size).toBe(2);
    expect(q.push(4, 0, 2)).toEqual([2]);
    expect(q.push(5, 0, 1)).toEqual([3, 4]);
  });
});

describe('speech parts', () => {
  it('keeps a short message whole, with the speaker name', () => {
    expect(speechParts('oct said, The purple kettle sang softly while seven turtles waited outside.')).toEqual(['oct said, The purple kettle sang softly while seven turtles waited outside.']);
    expect(speechParts('hi')).toEqual(['hi']);
  });

  it('starts with a short part, cut after a sentence or a comma', () => {
    const long = 'oct said, Yesterday the tiny robot baker rolled across the market square, offering warm cinnamon bread to every pigeon it met, and when the rain finally arrived it opened a bright yellow umbrella. Then it went home.';
    const parts = speechParts(long);
    expect(parts[0]).toBe('oct said, Yesterday the tiny robot baker rolled across the market square,');
    expect(parts.join(' ')).toBe(long);
    for (const p of parts.slice(1)) expect(p.length).toBeLessThanOrEqual(160);
  });

  it('cuts a long clause with no punctuation at a word', () => {
    const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
    const parts = speechParts(words);
    expect(parts[0]!.length).toBeLessThanOrEqual(80);
    expect(parts.join(' ')).toBe(words);
  });
});

describe('automatic TTS only reads what it should', () => {
  const data = new Map<string, unknown>();
  const player = { connected: true, voiceChannelId: 'vc', guildId: 'g', textChannelId: 't', getData: (k: string) => data.get(k), setData: (k: string, v: unknown) => data.set(k, v) };
  const client = { user: { id: 'bot' }, channels: { cache: new Map() } } as unknown as Client;
  let n = 0;

  /** A message from `author` (in voice channel `inVoice`) in `channelId`. */
  function msg(content: string, o: { author?: string; inVoice?: string | null; channelId?: string; bot?: boolean } = {}) {
    const author = o.author ?? `u${++n}`;
    const voiceStates = new Map([[author, { channelId: o.inVoice === undefined ? 'vc' : o.inVoice }]]);
    return {
      inGuild: () => true, guildId: 'g', channelId: o.channelId ?? 'vc', content, system: false, webhookId: null,
      author: { id: author, bot: !!o.bot, displayName: 'Oct' }, member: { displayName: 'Oct', roles: { cache: new Map() } },
      mentions: { members: new Map(), users: new Map() },
      guild: { voiceStates: { cache: voiceStates }, roles: { cache: new Map() }, channels: { cache: new Map() } },
    } as unknown as Message;
  }
  const read = async (m: Message) => {
    world.spoken.length = 0;
    await onTtsMessage(client, m);
    await new Promise((r) => setTimeout(r, 0));
    return world.spoken.map((s) => s.text);
  };

  beforeEach(() => {
    world.player = player;
    world.settings = { tts: { enabled: true, channelIds: [], badWordFilter: false } };
    world.optOut.clear();
    invalidateTtsSettings('g');
    setMode(player as unknown as Player, 'tts');
    setMessageContentAvailable(true);
  });

  it('reads a member in the voice channel, typing in its chat', async () => {
    expect(await read(msg('hello there', { author: 'reader1' }))).toEqual(['Oct said, hello there']);
  });

  it('ignores everything without the Message Content intent', async () => {
    setMessageContentAvailable(false);
    expect(await read(msg('hello'))).toEqual([]);
  });

  it('ignores messages outside TTS mode, or when the bot isn\'t in voice', async () => {
    setMode(player as unknown as Player, 'music');
    expect(await read(msg('hello'))).toEqual([]);
    world.player = undefined;
    expect(await read(msg('hello'))).toEqual([]);
  });

  it('reads the channel /join was used in, as well as the voice chat', async () => {
    expect(await read(msg('hello', { channelId: 't', author: 'joiner' }))).toEqual(['Oct said, hello']);
  });

  it('ignores people not in the bot\'s voice channel, bots, and other channels', async () => {
    expect(await read(msg('hello', { inVoice: null }))).toEqual([]);
    expect(await read(msg('hello', { inVoice: 'other-vc' }))).toEqual([]);
    expect(await read(msg('hello', { bot: true }))).toEqual([]);
    expect(await read(msg('hello', { channelId: 'general' }))).toEqual([]);
  });

  it('uses the channels admins picked instead of the voice chat', async () => {
    world.settings = { tts: { enabled: true, channelIds: ['general'], badWordFilter: false } };
    invalidateTtsSettings('g');
    expect(await read(msg('hello', { channelId: 'vc' }))).toEqual([]);
    expect(await read(msg('hello', { channelId: 'general' }))).toHaveLength(1);
  });

  it('ignores servers that turned TTS off, and members who opted out', async () => {
    world.settings = { tts: { enabled: false, channelIds: [], badWordFilter: false } };
    invalidateTtsSettings('g');
    expect(await read(msg('hello'))).toEqual([]);
    world.settings = { tts: { enabled: true, channelIds: [], badWordFilter: false } };
    invalidateTtsSettings('g');
    world.optOut.add('shy');
    invalidateTtsPrefs('shy');
    expect(await read(msg('hello', { author: 'shy' }))).toEqual([]);
  });

  it('skips commands and asides, and rate-limits each member', async () => {
    expect(await read(msg('// aside'))).toEqual([]);
    expect(await read(msg('!play x'))).toEqual([]);
    for (const text of ['one', 'two', 'three']) expect(await read(msg(text, { author: 'fast' }))).toHaveLength(1);
    expect(await read(msg('four', { author: 'fast' }))).toEqual([]);
  });

  // Leaves the server's reader busy: later tests only check what's sent to the engine
  it('a clip pushed out of the full queue never reaches the speech engine', async () => {
    world.hang = true;
    world.spoken.length = 0;
    // The first is taken straight away; the next 6 wait in a queue of 5, so the oldest waiting one is dropped
    for (let i = 0; i < 7; i++) await onTtsMessage(client, msg(`message ${i}`, { author: `queue${i}` }));
    const cancelled = world.spoken.map((s) => s.cancelled?.());
    expect(cancelled).toEqual([false, true, false, false, false, false, false]);
    world.hang = false;
  });

  it("only reads members with the server's roles, skips its prefixes, and passes its speed", async () => {
    world.settings = { tts: { enabled: true, channelIds: [], badWordFilter: false, allowedRoleIds: ['vip'], ignorePrefixes: ['~'], speed: 'slow' } };
    invalidateTtsSettings('g');
    expect(await read(msg('hello there', { author: 'noroles' }))).toEqual([]);
    const vip = msg('hello there', { author: 'vip1' }) as unknown as { member: { roles: { cache: Map<string, unknown> } } };
    vip.member.roles = { cache: new Map([['vip', {}]]) };
    world.spoken.length = 0;
    await onTtsMessage(client, vip as unknown as Message);
    await new Promise((r) => setTimeout(r, 0));
    expect(world.spoken.map((s) => [s.text, s.speed])).toEqual([['Oct said, hello there', 'slow']]);
    const quiet = msg('~ not this one', { author: 'vip2' }) as unknown as { member: { roles: { cache: Map<string, unknown> } } };
    quiet.member.roles = { cache: new Map([['vip', {}]]) };
    world.spoken.length = 0;
    await onTtsMessage(client, quiet as unknown as Message);
    expect(world.spoken).toEqual([]);
    world.settings = { tts: { enabled: true, channelIds: [], badWordFilter: false } };
    invalidateTtsSettings('g');
  });

  it('the server\'s bad-word filter applies', async () => {
    world.settings = { tts: { enabled: true, channelIds: [], badWordFilter: true } };
    invalidateTtsSettings('g');
    expect(await read(msg('oh shit', { author: 'filtered' }))).toEqual(['Oct said, oh beep']);
  });

  it('a long message goes to the engine in parts, in order', async () => {
    const text = 'The purple kettle sang softly while seven turtles waited outside the old bakery. Then the rain came, and everyone went home.';
    const spoken = await read(msg(text, { author: 'parts' }));
    expect(spoken.length).toBeGreaterThan(1);
    expect(spoken.join(' ')).toBe(`Oct said, ${text}`);
  });
});
