import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/logger', () => ({ logError: vi.fn(), logInfo: vi.fn(), logNotice: vi.fn() }));
// The side effects: checked by call, not run
const fx = vi.hoisted(() => ({
  drops: vi.fn(), voiceStatus: vi.fn(), clearNowPlaying: vi.fn(async () => {}), tts: vi.fn(), exitTts: vi.fn(async () => {}),
  idleLeave: vi.fn(), spawnWeekly: vi.fn(async () => {}), announceOpened: vi.fn(async () => {}), gambling: vi.fn(), levels: vi.fn(),
  player: null as unknown,
  posts: [] as unknown[],
}));
vi.mock('../src/events/messageCreate', () => ({ invalidateDropSettings: fx.drops }));
vi.mock('../src/music/voiceStatus', () => ({ invalidateVoiceStatusSetting: fx.voiceStatus, clearNowPlaying: fx.clearNowPlaying }));
vi.mock('../src/music/manager', () => ({ lavalink: () => ({ getPlayer: () => fx.player }), scheduleIdleLeave: fx.idleLeave }));
vi.mock('../src/tts/mode', () => ({ invalidateTtsSettings: fx.tts, exitTts: fx.exitTts }));
vi.mock('../src/tts/state', () => ({ modeOf: () => 'tts' }));
vi.mock('../src/services/raids', () => ({ spawnWeekly: fx.spawnWeekly }));
vi.mock('../src/scheduler/events', () => ({ announceOpened: fx.announceOpened }));
vi.mock('../src/services/gambling', () => ({ invalidateGambling: fx.gambling }));
vi.mock('../src/services/levels', () => ({ invalidateLevelSettings: fx.levels }));

import { ChannelType, PermissionFlagsBits, PermissionsBitField, type Guild, type GuildMember } from 'discord.js';
import { useTestDatabase } from './helpers/db';
import { GuildSettings } from '../src/models/GuildSettings';
import { SettingsConflict, applyChange, changeSchema, describe as describeValue, pronunciationChange } from '../src/services/guildSettings';
import { SettingsAudit, anonymiseSettingsHistory, deleteServerSettingsHistory } from '../src/models/SettingsAudit';
import { nextCase } from '../src/services/moderation';
import { MAX_REWARD_ROLES } from '../src/ui/settings';

const G = '111111111111111111';
const TEXT = '200000000000000001';
const VOICE = '200000000000000002';
const CATEGORY = '200000000000000003';
const MUTED = '200000000000000004'; // OctBot can't post here
const ROLE_OK = '300000000000000001';
const ROLE_HIGH = '300000000000000002';
const ROLE_ADMIN = '300000000000000003';
const OTHER_GUILD_CHANNEL = '999999999999999999';

const perms = (...p: bigint[]) => new PermissionsBitField(p);
const canPost = perms(PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks);

function fakeGuild(): { guild: Guild; actor: GuildMember } {
  const ch = (id: string, name: string, type: ChannelType, post = true) => ({ id, name, type, permissionsFor: () => (post ? canPost : perms()) });
  const role = (id: string, name: string, position: number, p = perms()) => ({ id, name, position, managed: false, permissions: p });
  const me = { id: 'bot', permissions: perms(PermissionFlagsBits.ManageRoles), roles: { highest: { position: 10 } } };
  const guild = {
    id: G,
    ownerId: 'owner',
    client: { channels: { fetch: async () => ({ isSendable: () => true, send: async (m: unknown) => void fx.posts.push(m) }) } },
    members: { me },
    channels: { cache: new Map([[TEXT, ch(TEXT, 'general', ChannelType.GuildText)], [VOICE, ch(VOICE, 'Voice', ChannelType.GuildVoice)],
      [CATEGORY, ch(CATEGORY, 'Chat', ChannelType.GuildCategory)], [MUTED, ch(MUTED, 'announcements', ChannelType.GuildText, false)]]) },
    roles: { cache: new Map([[ROLE_OK, role(ROLE_OK, 'Regular', 2)], [ROLE_HIGH, role(ROLE_HIGH, 'Staff', 20)], [ROLE_ADMIN, role(ROLE_ADMIN, 'Mods', 3, perms(PermissionFlagsBits.BanMembers))]]) },
  } as unknown as Guild;
  const actor = { id: 'admin', displayName: 'Admin', permissions: perms(PermissionFlagsBits.ManageGuild), roles: { highest: { position: 5 } } } as unknown as GuildMember;
  return { guild, actor };
}

const saved = () => GuildSettings.findById(G).lean();

describe('server settings changes (one place for /settings, /levels and the dashboard)', () => {
  useTestDatabase();
  let guild: Guild;
  let actor: GuildMember;
  beforeEach(() => {
    ({ guild, actor } = fakeGuild());
    vi.clearAllMocks();
    fx.player = null;
    fx.posts.length = 0;
  });
  const apply = (change: unknown) => applyChange(guild, actor, changeSchema.parse(change));

  it('toggles save and clear their cache', async () => {
    await apply({ key: 'gamblingEnabled', value: false });
    expect((await saved())?.gamblingEnabled).toBe(false);
    expect(fx.gambling).toHaveBeenCalledWith(G);
    await apply({ key: 'levels.voiceXp', value: true });
    expect((await saved())?.levels?.voiceXp).toBe(true);
    expect(fx.levels).toHaveBeenCalledWith(G);
  });

  it('channels must be in this server and of an allowed type', async () => {
    await expect(apply({ key: 'events.channelId', value: OTHER_GUILD_CHANNEL })).rejects.toThrow(/doesn't exist/);
    await expect(apply({ key: 'modLogChannelId', value: VOICE })).rejects.toThrow(/can't be used/);
    await expect(apply({ key: 'drops.channelIds', value: [TEXT, CATEGORY] })).rejects.toThrow(/can't be used/);
    expect(await saved()).toBeNull(); // nothing saved
    await apply({ key: 'levels.noXpChannelIds', value: [TEXT, VOICE, CATEGORY, TEXT] });
    expect((await saved())?.levels?.noXpChannelIds).toEqual([TEXT, VOICE, CATEGORY]); // de-duplicated
  });

  it('a channel OctBot can\'t post in is saved, with a warning', async () => {
    const r = await apply({ key: 'modLogChannelId', value: MUTED });
    expect((await saved())?.modLogChannelId).toBe(MUTED);
    expect(r.warning).toMatch(/can't post in #announcements/);
    expect((await apply({ key: 'modLogChannelId', value: TEXT })).warning).toBeUndefined();
  });

  it('a level-up channel switches level-ups to it; clearing it goes back to the chat channel', async () => {
    await apply({ key: 'levels.channelId', value: TEXT });
    expect((await saved())?.levels).toMatchObject({ channelId: TEXT, announce: 'channel' });
    await apply({ key: 'levels.channelId', value: null });
    expect((await saved())?.levels).toMatchObject({ channelId: null, announce: 'same' });
  });

  it('drops: picking channels turns them on, none turns them off; on needs a channel; per hour is bounded', async () => {
    await expect(apply({ key: 'drops.enabled', value: true })).rejects.toThrow(/drop channel first/);
    await apply({ key: 'drops.channelIds', value: [TEXT] });
    expect((await saved())?.drops).toMatchObject({ channelIds: [TEXT], enabled: true });
    await apply({ key: 'drops.channelIds', value: [] });
    expect((await saved())?.drops?.enabled).toBe(false);
    await expect(apply({ key: 'drops.perHour', value: 0 })).rejects.toThrow(/drops an hour/);
    await expect(apply({ key: 'drops.perHour', value: 99 })).rejects.toThrow(/drops an hour/);
    expect(fx.drops).toHaveBeenCalled();
  });

  it('reward roles: the role rules apply to the member making the change; one per level; at most 25', async () => {
    await expect(apply({ key: 'levels.rewards.add', value: { level: 5, roleId: ROLE_HIGH } })).rejects.toThrow(/Move my role above Staff/);
    await expect(apply({ key: 'levels.rewards.add', value: { level: 5, roleId: ROLE_ADMIN } })).rejects.toThrow(/can't be a reward role: it has Ban Members/);
    await expect(apply({ key: 'levels.rewards.add', value: { level: 0, roleId: ROLE_OK } })).rejects.toThrow(/1 to 500/);
    await apply({ key: 'levels.rewards.add', value: { level: 5, roleId: ROLE_OK } });
    await apply({ key: 'levels.rewards.add', value: { level: 5, roleId: ROLE_OK } }); // same level again: replaced, not duplicated
    expect((await saved())?.levels?.rewards).toEqual([{ level: 5, roleId: ROLE_OK }]);
    await apply({ key: 'levels.rewards.remove', value: { level: 5 } });
    expect((await saved())?.levels?.rewards).toEqual([]);

    await GuildSettings.updateOne({ _id: G }, { $set: { 'levels.rewards': Array.from({ length: MAX_REWARD_ROLES }, (_, i) => ({ level: i + 1, roleId: ROLE_OK })) } });
    await expect(apply({ key: 'levels.rewards.add', value: { level: 100, roleId: ROLE_OK } })).rejects.toThrow(/At most 25/);
    await apply({ key: 'levels.rewards.add', value: { level: 3, roleId: ROLE_OK } }); // replacing one is still fine
  });

  it('events: a channel starts this week\'s raid; none turns events off', async () => {
    await apply({ key: 'events.channelId', value: TEXT });
    expect(fx.spawnWeekly).toHaveBeenCalledWith(G, TEXT);
    expect(fx.announceOpened).toHaveBeenCalled();
    await apply({ key: 'events.channelId', value: null });
    expect((await saved())?.events?.channelId).toBeNull();
  });

  it('turning off the voice status clears it; turning off TTS ends TTS mode', async () => {
    await apply({ key: 'music.voiceStatus', value: false });
    expect(fx.clearNowPlaying).toHaveBeenCalledWith(guild.client, G);
    fx.player = { guildId: G };
    await apply({ key: 'tts.enabled', value: false });
    expect(fx.exitTts).toHaveBeenCalled();
    expect(fx.idleLeave).toHaveBeenCalledWith(guild.client, G);
  });

  it('TTS reading settings: roles, names, prefixes, length, speed and queue, each checked', async () => {
    await apply({ key: 'tts.allowedRoleIds', value: [ROLE_OK, ROLE_OK] });
    expect((await saved())?.tts?.allowedRoleIds).toEqual([ROLE_OK]);
    expect(fx.tts).toHaveBeenCalledWith(G);
    await expect(apply({ key: 'tts.allowedRoleIds', value: [G] })).rejects.toThrow('not @everyone');
    await expect(apply({ key: 'tts.allowedRoleIds', value: ['300000000000000099'] })).rejects.toThrow("doesn't exist");
    await expect(apply({ key: 'tts.allowedRoleIds', value: Array.from({ length: 6 }, (_, i) => `30000000000000001${i}`) })).rejects.toThrow('At most 5');
    await apply({ key: 'tts.allowedRoleIds', value: [] });
    expect((await saved())?.tts?.allowedRoleIds).toEqual([]);

    await apply({ key: 'tts.announceNames', value: 'never' });
    expect((await saved())?.tts?.announceNames).toBe('never');
    expect(() => changeSchema.parse({ key: 'tts.announceNames', value: 'sometimes' })).toThrow();
    expect(() => changeSchema.parse({ key: 'tts.speed', value: 'warp' })).toThrow();

    await apply({ key: 'tts.ignorePrefixes', value: [' ! ', '//', '!'] });
    expect((await saved())?.tts?.ignorePrefixes).toEqual(['!', '//']);
    await expect(apply({ key: 'tts.ignorePrefixes', value: ['toolong'] })).rejects.toThrow('up to 5 characters');
    await expect(apply({ key: 'tts.ignorePrefixes', value: ['a', 'b', 'c', 'd', 'e', 'f'] })).rejects.toThrow('At most 5');

    await apply({ key: 'tts.maxChars', value: 150 });
    expect((await saved())?.tts?.maxChars).toBe(150);
    for (const n of [99, 501]) await expect(apply({ key: 'tts.maxChars', value: n })).rejects.toThrow('Between 100 and 500');

    await apply({ key: 'tts.speed', value: 'slow' });
    expect((await saved())?.tts?.speed).toBe('slow');
    expect((await apply({ key: 'tts.speed', value: 'fast' })).message).toContain('no fast speed');

    await apply({ key: 'tts.maxQueue', value: 8 });
    expect((await saved())?.tts?.maxQueue).toBe(8);
    for (const n of [0, 21]) await expect(apply({ key: 'tts.maxQueue', value: n })).rejects.toThrow('Between 1 and 20');
  });

  it('the settings history describes the TTS reading settings in words', () => {
    expect(describeValue('tts.allowedRoleIds', [])).toBe('everyone');
    expect(describeValue('tts.allowedRoleIds', ['1'])).toBe('<@&1>');
    expect(describeValue('tts.ignorePrefixes', ['!', '//'])).toBe('`!` `//`');
    expect(describeValue('tts.announceNames', 'change')).toBe('when the speaker changes');
    expect(describeValue('tts.maxQueue', 5)).toBe('5');
  });

  it('TTS default voice: a known voice or the built-in one', async () => {
    await apply({ key: 'tts.defaultVoice', value: 'davefx' });
    expect((await saved())?.tts?.defaultVoice).toBe('davefx');
    expect(fx.tts).toHaveBeenCalledWith(G);
    await expect(apply({ key: 'tts.defaultVoice', value: 'robot9000' })).rejects.toThrow("That voice doesn't exist");
    await apply({ key: 'tts.defaultVoice', value: null });
    expect((await saved())?.tts?.defaultVoice).toBeNull();
  });

  it('TTS pronunciations: added lowercase, replaced, capped at 100, removed', async () => {
    await apply({ key: 'tts.pronunciations.set', value: { word: '  Zylo ', as: 'zy low' } });
    await apply({ key: 'tts.pronunciations.set', value: { word: 'ZYLO', as: 'zye low' } });
    expect((await saved())?.tts?.pronunciations).toEqual([{ word: 'zylo', as: 'zye low' }]);
    expect(fx.tts).toHaveBeenCalledWith(G);
    await expect(apply({ key: 'tts.pronunciations.set', value: { word: '<@123>', as: 'x' } })).rejects.toThrow('The word can have');
    await expect(apply({ key: 'tts.pronunciations.set', value: { word: 'ok', as: 'https://x.y' } })).rejects.toThrow('How it sounds');
    await GuildSettings.updateOne({ _id: G }, { $set: { 'tts.pronunciations': Array.from({ length: 100 }, (_, i) => ({ word: `w${i}`, as: 'x' })) } });
    await expect(apply({ key: 'tts.pronunciations.set', value: { word: 'one more', as: 'x' } })).rejects.toThrow('At most 100');
    // Replacing one that's there still works when full
    await apply({ key: 'tts.pronunciations.set', value: { word: 'w5', as: 'double you five' } });
    await apply({ key: 'tts.pronunciations.remove', value: { word: 'W5' } });
    expect((await saved())?.tts?.pronunciations?.some((p) => p.word === 'w5')).toBe(false);
    await expect(apply({ key: 'tts.pronunciations.remove', value: { word: 'nope' } })).rejects.toThrow("There's no pronunciation");
  });

  it('mod-log kinds: the picked ones on, the rest off', async () => {
    await apply({ key: 'modLogEvents', value: ['members', 'voice'] });
    const ev = (await saved())?.modLogEvents;
    expect(ev?.members).toBe(true);
    expect(ev?.roles).toBe(false);
  });

  it('the input schema rejects unknown keys and wrong shapes', () => {
    expect(changeSchema.safeParse({ key: 'modCaseCounter', value: 0 }).success).toBe(false);
    expect(changeSchema.safeParse({ key: 'gamblingEnabled', value: 'yes' }).success).toBe(false);
    expect(changeSchema.safeParse({ key: 'events.channelId', value: 'general' }).success).toBe(false);
  });

  it('every change is recorded (Discord by default) and posted to the mod log; a no-op isn\'t', async () => {
    await apply({ key: 'modLogChannelId', value: TEXT });
    await apply({ key: 'gamblingEnabled', value: false });
    await apply({ key: 'gamblingEnabled', value: false }); // already off: nothing to record
    const rows = await SettingsAudit.find({ guildId: G }).sort({ at: 1 }).lean();
    expect(rows.map((r) => [r.key, r.before, r.after, r.source, r.userName])).toEqual([
      ['modLogChannelId', null, TEXT, 'discord', 'Admin'],
      ['gamblingEnabled', true, false, 'discord', 'Admin'],
    ]);
    expect(fx.posts).toHaveLength(2); // both went to the (new) mod-log channel
    expect(JSON.stringify(fx.posts[1])).toContain('changed **Gambling** from on to off');
  });

  it('pronunciation changes read as sentences in the mod log and the history', async () => {
    await apply({ key: 'modLogChannelId', value: TEXT });
    await apply({ key: 'tts.pronunciations.set', value: { word: 'Eyob', as: 'ee ob' } });
    await apply({ key: 'tts.pronunciations.set', value: { word: 'eyob', as: 'ee yob' } });
    await apply({ key: 'tts.pronunciations.remove', value: { word: 'eyob' } });
    const posts = fx.posts.slice(1).map((p) => JSON.stringify(p));
    expect(posts[0]).toContain('added a TTS pronunciation: **eyob** is said as \\"ee ob\\"');
    expect(posts[1]).toContain('changed the TTS pronunciation of **eyob** from \\"ee ob\\" to \\"ee yob\\"');
    expect(posts[2]).toContain('removed the TTS pronunciation of **eyob** (it was said as \\"ee yob\\")');
    expect(pronunciationChange('tts.pronunciations.set', null, 'eyob → ee ob')).toBe('added a TTS pronunciation: "eyob" is said as "ee ob"');
    expect(pronunciationChange('gamblingEnabled', true, false)).toBeNull();
  });

  it('a defaults-only server records true before/after values (voice XP starts on)', async () => {
    await apply({ key: 'levels.voiceXp', value: false });
    const row = await SettingsAudit.findOne({ guildId: G, key: 'levels.voiceXp' }).lean();
    expect([row?.before, row?.after]).toEqual([true, false]);
  });

  it('settingsRev: bumped by settings changes only; a stale rev is refused and saves nothing', async () => {
    await applyChange(guild, actor, changeSchema.parse({ key: 'gamblingEnabled', value: false }), { source: 'web', expectedRev: 0 });
    expect((await saved())?.settingsRev).toBe(1);
    await nextCase(G); // moderation writes the same document
    expect((await saved())?.settingsRev).toBe(1);
    await expect(applyChange(guild, actor, changeSchema.parse({ key: 'gamblingEnabled', value: true }), { source: 'web', expectedRev: 0 })).rejects.toBeInstanceOf(SettingsConflict);
    expect((await saved())?.gamblingEnabled).toBe(false);
    await applyChange(guild, actor, changeSchema.parse({ key: 'gamblingEnabled', value: true }), { source: 'web', expectedRev: 1 });
    expect((await saved())?.settingsRev).toBe(2);
    expect(await SettingsAudit.countDocuments({ guildId: G, source: 'web' })).toBe(2);
  });

  it('data requests: a user\'s rows are anonymised (kept), a server\'s rows are deleted', async () => {
    await apply({ key: 'gamblingEnabled', value: false });
    await apply({ key: 'gamblingEnabled', value: true });
    expect(await anonymiseSettingsHistory('admin')).toBe(2);
    const rows = await SettingsAudit.find({ guildId: G }).sort({ at: 1, _id: 1 }).lean();
    expect(rows.map((r) => [r.userId, r.userName])).toEqual([['deleted', 'Deleted user'], ['deleted', 'Deleted user']]);
    expect(rows[0]?.before).toBe(true); // what changed is kept
    expect(await deleteServerSettingsHistory(G)).toBe(2);
    expect(await SettingsAudit.countDocuments({ guildId: G })).toBe(0);
  });
});
