import { ChannelType, PermissionFlagsBits, type Guild, type GuildBasedChannel, type GuildMember } from 'discord.js';
import { z } from 'zod';
import { dropRules } from '../content/events';
import { chatXp } from '../content/levels';
import { ANNOUNCE_NAMES, TTS_SPEEDS, ttsRules } from '../content/tts';
import { embed } from '../lib/embeds';
import { UserError } from '../lib/errors';
import { titleIcon } from '../lib/icons';
import { logError } from '../lib/logger';
import { GuildSettings } from '../models/GuildSettings';
import { SettingsAudit } from '../models/SettingsAudit';
import { invalidateDropSettings } from '../events/messageCreate';
import { clearNowPlaying, invalidateVoiceStatusSetting } from '../music/voiceStatus';
import { invalidateMusicOptions } from '../music/musicSettings';
import { lavalink, scheduleIdleLeave } from '../music/manager';
import { exitTts, invalidateTtsSettings } from '../tts/mode';
import { PRONOUNCE_AS, PRONOUNCE_WORD, pronounceKey } from '../tts/speech';
import { findVoice, usable, voiceFor, voiceLabel } from '../content/ttsVoices';
import { modeOf } from '../tts/state';
import { announceOpened } from '../scheduler/events';
import { MAX_DROP_CHANNELS, MAX_NO_XP_CHANNELS, MAX_REWARD_ROLES, MAX_SERVER_LEVEL } from '../ui/settings';
import { MODLOG_CATEGORIES, MODLOG_KEYS, modLogCategories, type ModLogCategory } from './auditLog';
import { invalidateGambling } from './gambling';
import { invalidateHints } from './hints';
import { invalidateLevelSettings } from './levels';
import { spawnWeekly } from './raids';
import { rewardBlocker } from './roles';

/**
 * Every change to a server's settings goes through here: `/settings`, `/levels` and (phase 3) the web
 * dashboard. One place checks the change, saves it in a single atomic update, and runs what has to
 * happen next (caches cleared, the weekly raid started, TTS ended…), so the three can never disagree.
 *
 * Checks the Discord menus used to do for us are explicit here, because the web sends plain IDs: the
 * channel must be in this server and of an allowed type, and roles go through roleBlocker() with the
 * member making the change. A channel OctBot can't post in is saved, with a warning.
 */

const snowflake = z.string().regex(/^\d{17,20}$/);
const channelList = z.array(snowflake).max(25);

export const changeSchema = z.discriminatedUnion('key', [
  z.object({ key: z.literal('gamblingEnabled'), value: z.boolean() }),
  z.object({ key: z.literal('economyHints'), value: z.boolean() }),
  z.object({ key: z.literal('music.voiceStatus'), value: z.boolean() }),
  z.object({ key: z.literal('music.autoplay'), value: z.boolean() }),
  z.object({ key: z.literal('music.voteSkip'), value: z.boolean() }),
  z.object({ key: z.literal('tts.enabled'), value: z.boolean() }),
  z.object({ key: z.literal('tts.badWordFilter'), value: z.boolean() }),
  z.object({ key: z.literal('tts.channelIds'), value: channelList }),
  z.object({ key: z.literal('tts.defaultVoice'), value: z.string().max(40).nullable() }),
  z.object({ key: z.literal('tts.allowedRoleIds'), value: z.array(snowflake).max(25) }),
  z.object({ key: z.literal('tts.announceNames'), value: z.enum(ANNOUNCE_NAMES) }),
  z.object({ key: z.literal('tts.ignorePrefixes'), value: z.array(z.string().max(20)).max(25) }),
  z.object({ key: z.literal('tts.maxChars'), value: z.number().int() }),
  z.object({ key: z.literal('tts.speed'), value: z.enum(TTS_SPEEDS) }),
  z.object({ key: z.literal('tts.maxQueue'), value: z.number().int() }),
  z.object({ key: z.literal('tts.pronunciations.set'), value: z.object({ word: z.string().max(60), as: z.string().max(80) }) }),
  z.object({ key: z.literal('tts.pronunciations.remove'), value: z.object({ word: z.string().max(60) }) }),
  z.object({ key: z.literal('levels.announce'), value: z.enum(['same', 'channel', 'dm', 'off']) }),
  z.object({ key: z.literal('levels.channelId'), value: snowflake.nullable() }),
  z.object({ key: z.literal('levels.voiceXp'), value: z.boolean() }),
  z.object({ key: z.literal('levels.weekendDoubleXp'), value: z.boolean() }),
  z.object({ key: z.literal('levels.stackRewards'), value: z.boolean() }),
  z.object({ key: z.literal('levels.rewards.add'), value: z.object({ level: z.number().int(), roleId: snowflake }) }),
  z.object({ key: z.literal('levels.rewards.remove'), value: z.object({ level: z.number().int() }) }),
  z.object({ key: z.literal('levels.noXpChannelIds'), value: channelList }),
  z.object({ key: z.literal('drops.channelIds'), value: channelList }),
  z.object({ key: z.literal('drops.perHour'), value: z.number().int() }),
  z.object({ key: z.literal('drops.enabled'), value: z.boolean() }),
  z.object({ key: z.literal('events.channelId'), value: snowflake.nullable() }),
  z.object({ key: z.literal('modLogChannelId'), value: snowflake.nullable() }),
  z.object({ key: z.literal('modLogEvents'), value: z.array(z.enum(MODLOG_KEYS as [ModLogCategory, ...ModLogCategory[]])) }),
]);
export type Change = z.infer<typeof changeSchema>;

export interface ChangeResult {
  /** What to tell the person who made the change (Discord markdown; channels as <#id>). */
  message: string;
  /** Saved, but something needs fixing (OctBot can't post in that channel, or can't give that role yet). */
  warning?: string;
}

const T = ChannelType;
const POSTING: readonly ChannelType[] = [T.GuildText, T.GuildAnnouncement];
const TYPES = {
  posting: POSTING,
  drops: [T.GuildText],
  tts: [T.GuildText, T.GuildVoice, T.GuildStageVoice],
  noXp: [T.GuildText, T.GuildAnnouncement, T.GuildVoice, T.GuildCategory, T.GuildForum],
} as const;

function channel(guild: Guild, id: string, types: readonly ChannelType[]): GuildBasedChannel {
  const c = guild.channels.cache.get(id);
  if (!c) throw new UserError('That channel doesn\'t exist in this server any more.');
  if (!types.includes(c.type)) throw new UserError(`#${c.name} can't be used for this.`);
  return c;
}

function channels(guild: Guild, ids: readonly string[], types: readonly ChannelType[], max: number): string[] {
  const unique = [...new Set(ids)];
  if (unique.length > max) throw new UserError(`At most ${max} channels.`);
  for (const id of unique) channel(guild, id, types);
  return unique;
}

/** A warning when OctBot can't post (with embeds) in these channels; null when it can. */
export function postingWarning(guild: Guild, ids: readonly (string | null | undefined)[]): string | undefined {
  const me = guild.members.me;
  if (!me) return undefined;
  const blocked = ids.filter((id): id is string => !!id).map((id) => guild.channels.cache.get(id))
    .filter((c) => c && !c.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]));
  if (!blocked.length) return undefined;
  const names = blocked.map((c) => `#${c!.name}`).join(', ');
  return `Saved, but OctBot can't post in ${names} yet: give it **View Channel**, **Send Messages** and **Embed Links** there.`;
}

const onOff = (on: boolean) => (on ? 'on' : 'off');

type Saved = Awaited<ReturnType<typeof readSettings>>;
type Save = (u: Record<string, unknown> | Record<string, unknown>[]) => Promise<unknown>;
/** The saved settings, or the defaults for a server that never changed any (so before/after compare like for like). */
const readSettings = async (id: string) => (await GuildSettings.findById(id).lean()) ?? new GuildSettings({ _id: id }).toObject();

/** The settings changed since the web page loaded them (another admin, or /settings). */
export class SettingsConflict extends Error {
  constructor() {
    super('These settings were changed meanwhile.');
  }
}

export interface ChangeOptions {
  /** Where the change came from, for the audit log and the mod-log post. */
  source?: 'web' | 'discord';
  /** The web's settingsRev when it loaded the page: if it has moved on, nothing is saved (SettingsConflict). */
  expectedRev?: number;
}

/**
 * Applies one change for `actor` (who must have Manage Server: the callers check). Throws UserError
 * with a message for the person when the change isn't allowed, or SettingsConflict; nothing is
 * saved then. A saved change bumps settingsRev, is recorded in the audit log and posted to the
 * server's mod-log channel.
 */
export async function applyChange(guild: Guild, actor: GuildMember, change: Change, opts: ChangeOptions = {}): Promise<ChangeResult> {
  const id = guild.id;
  const before = await readSettings(id);
  const rev = opts.expectedRev;
  // Only matches while settingsRev is still what the page saw (a document from before settingsRev existed counts as 0)
  const filter = rev === undefined ? { _id: id } : rev === 0 ? { _id: id, $or: [{ settingsRev: 0 }, { settingsRev: { $exists: false } }] } : { _id: id, settingsRev: rev };
  let saved = false;
  const save: Save = async (u) => {
    const bump = Array.isArray(u)
      ? [...u, { $set: { settingsRev: { $add: [{ $ifNull: ['$settingsRev', 0] }, 1] } } }]
      : { ...u, $inc: { settingsRev: 1 } };
    if (rev === undefined) {
      await GuildSettings.updateOne(filter, bump, { upsert: true });
    } else {
      // Checked save (the web): never an upsert, so a stale rev can't fall through to an insert or retry.
      // A server that never had settings gets its (default) document first.
      await GuildSettings.updateOne({ _id: id }, { $setOnInsert: { _id: id } }, { upsert: true });
      const res = await GuildSettings.updateOne(filter, bump);
      if (res.matchedCount === 0) throw new SettingsConflict();
    }
    saved = true;
  };
  const result = await applyInner(guild, change, before, save, actor);
  if (saved) await record(guild, actor, change, before, await readSettings(id), opts.source ?? 'discord');
  return result;
}

async function applyInner(guild: Guild, change: Change, current: Saved, save: Save, actor: GuildMember): Promise<ChangeResult> {
  const id = guild.id;

  switch (change.key) {
    case 'gamblingEnabled':
      await save({ $set: { gamblingEnabled: change.value } });
      invalidateGambling(id);
      return { message: `Gambling is ${onOff(change.value)}.` };

    case 'economyHints':
      await save({ $set: { economyHints: change.value } });
      invalidateHints(id);
      return { message: change.value ? 'Economy hints are on: after `/play` or `/tts say`, a player sometimes gets a private tip (at most one a day).' : 'Economy hints are off in this server.' };

    case 'music.voiceStatus':
      await save({ $set: { 'music.voiceStatus': change.value } });
      invalidateVoiceStatusSetting(id);
      if (!change.value) await clearNowPlaying(guild.client, id);
      return { message: change.value ? 'The voice channel status now shows the song playing.' : "I won't set the voice channel status any more." };

    case 'music.autoplay':
      await save({ $set: { 'music.autoplay': change.value } });
      invalidateMusicOptions(id);
      return { message: change.value ? 'Autoplay is on: when the queue ends, I keep playing similar songs.' : 'Autoplay is off.' };

    case 'music.voteSkip':
      await save({ $set: { 'music.voteSkip': change.value } });
      invalidateMusicOptions(id);
      return { message: change.value ? "Vote skip is on: with 3 or more listening, skipping someone else's song needs votes from half of them." : 'Vote skip is off: anyone who can control the music skips right away.' };

    case 'tts.enabled': {
      await save({ $set: { 'tts.enabled': change.value } });
      invalidateTtsSettings(id);
      // Turned off while reading: TTS mode ends now (the bot leaves if nothing plays)
      const player = lavalink()?.getPlayer(id);
      if (!change.value && player && modeOf(player) === 'tts') {
        await exitTts(guild.client, player, 'An admin turned TTS off.');
        scheduleIdleLeave(guild.client, id);
      }
      return { message: change.value ? 'TTS is on. `/join` starts it.' : 'TTS is off. `/join` joins for music, and nothing is read aloud.' };
    }
    case 'tts.badWordFilter':
      await save({ $set: { 'tts.badWordFilter': change.value } });
      invalidateTtsSettings(id);
      return { message: change.value ? 'Bad words are read as "beep".' : 'Bad-word filter off.' };
    case 'tts.defaultVoice': {
      const voice = change.value === null ? null : usable(findVoice(change.value));
      if (change.value !== null && !voice) throw new UserError(findVoice(change.value) ? "The standard voices aren't on yet." : "That voice doesn't exist.");
      await save({ $set: { 'tts.defaultVoice': voice?.key ?? null } });
      invalidateTtsSettings(id);
      return { message: voice ? `Members who haven't picked a voice are read in **${voiceLabel(voice)}**.` : `Members who haven't picked a voice are read in the built-in default (**${voiceLabel(voiceFor(null))}**).` };
    }
    case 'tts.allowedRoleIds': {
      const ids = [...new Set(change.value)];
      if (ids.length > ttsRules.maxRoles) throw new UserError(`At most ${ttsRules.maxRoles} roles.`);
      for (const r of ids) {
        if (r === guild.id) throw new UserError('Pick roles, not @everyone (no roles means everyone).');
        if (!guild.roles.cache.has(r)) throw new UserError('That role doesn\'t exist in this server any more.');
      }
      await save({ $set: { 'tts.allowedRoleIds': ids } });
      invalidateTtsSettings(id);
      return { message: ids.length ? `Only members with ${ids.map((r) => `<@&${r}>`).join(', ')} are read aloud and can use \`/tts say\`.` : 'Everyone can use TTS.' };
    }
    case 'tts.announceNames':
      await save({ $set: { 'tts.announceNames': change.value } });
      invalidateTtsSettings(id);
      return { message: { always: "The speaker's name is said before every message.", change: "The speaker's name is said when the speaker changes.", never: "Names aren't said, only the messages." }[change.value] };
    case 'tts.ignorePrefixes': {
      const prefixes = [...new Set(change.value.map((p) => p.trim()).filter(Boolean))];
      if (prefixes.length > ttsRules.maxPrefixes) throw new UserError(`At most ${ttsRules.maxPrefixes} prefixes.`);
      const bad = prefixes.find((p) => p.length > ttsRules.prefixChars || /\s/.test(p));
      if (bad !== undefined) throw new UserError(`A prefix is up to ${ttsRules.prefixChars} characters, with no spaces.`);
      await save({ $set: { 'tts.ignorePrefixes': prefixes } });
      invalidateTtsSettings(id);
      return { message: prefixes.length ? `Messages starting with ${prefixes.map((p) => `\`${p}\``).join(' ')} aren't read.` : 'No extra prefixes are ignored.' };
    }
    case 'tts.maxChars': {
      const n = change.value;
      if (n < ttsRules.minMaxChars || n > ttsRules.maxMaxChars) throw new UserError(`Between ${ttsRules.minMaxChars} and ${ttsRules.maxMaxChars} characters.`);
      await save({ $set: { 'tts.maxChars': n } });
      invalidateTtsSettings(id);
      return { message: `Messages are read up to about ${n} characters, then "and more".` };
    }
    case 'tts.speed':
      await save({ $set: { 'tts.speed': change.value } });
      invalidateTtsSettings(id);
      return { message: `TTS reads at ${change.value} speed.${change.value === 'fast' ? ' (The standard voices have no fast speed: they read at normal speed.)' : ''}` };
    case 'tts.maxQueue': {
      const n = change.value;
      if (n < 1 || n > ttsRules.maxQueueLimit) throw new UserError(`Between 1 and ${ttsRules.maxQueueLimit} messages.`);
      await save({ $set: { 'tts.maxQueue': n } });
      invalidateTtsSettings(id);
      return { message: `Up to ${n} message${n === 1 ? '' : 's'} wait to be read; beyond that the oldest is dropped.` };
    }
    case 'tts.pronunciations.set': {
      const word = pronounceKey(change.value.word);
      const as = change.value.as.trim().replace(/\s+/g, ' ');
      if (!PRONOUNCE_WORD.test(word)) throw new UserError('The word can have letters, numbers, spaces and `\' . - _` (up to 40 characters).');
      if (!PRONOUNCE_AS.test(as)) throw new UserError('How it sounds can have letters, numbers, spaces and `\' , . -` (up to 60 characters).');
      const list = (current?.tts?.pronunciations ?? []).filter((p) => p.word && p.word !== word);
      if (list.length >= ttsRules.maxPronunciations) throw new UserError(`At most ${ttsRules.maxPronunciations} pronunciations. Remove one first (\`/tts pronounce\` without **as**).`);
      await save({ $set: { 'tts.pronunciations': [...list.map((p) => ({ word: p.word, as: p.as })), { word, as }] } });
      invalidateTtsSettings(id);
      return { message: `**${word}** is said as "${as}".` };
    }
    case 'tts.pronunciations.remove': {
      const word = pronounceKey(change.value.word);
      const list = current?.tts?.pronunciations ?? [];
      if (!list.some((p) => p.word === word)) throw new UserError(`There's no pronunciation for **${word}**. \`/tts pronunciations\` lists them.`);
      await save({ $pull: { 'tts.pronunciations': { word } } });
      invalidateTtsSettings(id);
      return { message: `**${word}** is said the usual way again.` };
    }
    case 'tts.channelIds': {
      const ids = channels(guild, change.value, TYPES.tts, ttsRules.maxChannels);
      await save({ $set: { 'tts.channelIds': ids } });
      invalidateTtsSettings(id);
      return { message: ids.length ? `TTS reads messages typed in ${ids.map((c) => `<#${c}>`).join(' ')}.` : "TTS reads the voice channel's chat and the channel `/join` was used in." };
    }

    case 'levels.announce': {
      const where = change.value;
      await save({ $set: { 'levels.announce': where } });
      invalidateLevelSettings(id);
      const channelId = current?.levels?.channelId;
      if (where === 'channel' && !channelId) return { message: 'Now pick the level-up channel below.' };
      const text = { same: 'in the channel the member was chatting in', channel: `in <#${channelId}>`, dm: 'by direct message', off: 'nowhere (off)' }[where];
      return { message: `Level-up messages go ${text}.`, warning: where === 'channel' ? postingWarning(guild, [channelId]) : undefined };
    }
    case 'levels.channelId': {
      const channelId = change.value;
      if (channelId) channel(guild, channelId, TYPES.posting);
      // Picking a channel means "post there"; clearing it falls back to the chat channel
      const announce = channelId ? { 'levels.announce': 'channel' } : current?.levels?.announce === 'channel' ? { 'levels.announce': 'same' } : {};
      await save({ $set: { 'levels.channelId': channelId, ...announce } });
      invalidateLevelSettings(id);
      return channelId
        ? { message: `Level-up messages go to <#${channelId}>.`, warning: postingWarning(guild, [channelId]) }
        : { message: 'Level-up messages go to the channel the member was chatting in.' };
    }
    case 'levels.voiceXp':
      await save({ $set: { 'levels.voiceXp': change.value } });
      invalidateLevelSettings(id);
      return { message: change.value ? `Voice XP on: ${chatXp.voicePerMinute} XP a minute when not alone, muted or deafened.` : 'Voice XP off.' };
    case 'levels.weekendDoubleXp':
      await save({ $set: { 'levels.weekendDoubleXp': change.value } });
      invalidateLevelSettings(id);
      return { message: `Weekend double XP ${onOff(change.value)}.` };
    case 'levels.stackRewards':
      await save({ $set: { 'levels.stackRewards': change.value } });
      invalidateLevelSettings(id);
      return { message: change.value ? 'Members keep every reward role they earn.' : 'Members keep only their highest reward role.' };

    case 'levels.rewards.add': {
      const { level, roleId } = change.value;
      if (level < 1 || level > MAX_SERVER_LEVEL) throw new UserError(`The level must be a whole number from 1 to ${MAX_SERVER_LEVEL}.`);
      const role = guild.roles.cache.get(roleId);
      if (!role) throw new UserError('That role was deleted.');
      const problem = rewardBlocker(role, guild, guild.members.me!, actor);
      if (problem) throw new UserError(problem);
      const rewards = current?.levels?.rewards ?? [];
      if (rewards.length >= MAX_REWARD_ROLES && !rewards.some((r) => r.level === level)) throw new UserError(`At most ${MAX_REWARD_ROLES} reward roles.`);
      // One atomic update: drop whatever was at this level and add the new role
      await save([{ $set: { 'levels.rewards': { $concatArrays: [
        { $filter: { input: { $ifNull: ['$levels.rewards', []] }, cond: { $ne: ['$$this.level', level] } } },
        [{ level, roleId }],
      ] } } }]);
      invalidateLevelSettings(id);
      return { message: `Members get <@&${roleId}> at **Server Lv ${level}**.` };
    }
    case 'levels.rewards.remove': {
      const { level } = change.value;
      await save({ $pull: { 'levels.rewards': { level } } });
      invalidateLevelSettings(id);
      return { message: `No reward role at level ${level} any more. Members keep roles they already have.` };
    }
    case 'levels.noXpChannelIds': {
      const ids = channels(guild, change.value, TYPES.noXp, MAX_NO_XP_CHANNELS);
      await save({ $set: { 'levels.noXpChannelIds': ids } });
      invalidateLevelSettings(id);
      return { message: ids.length ? `No XP in ${ids.length} channel${ids.length === 1 ? '' : 's'}.` : 'XP counts in every channel.' };
    }

    case 'drops.channelIds': {
      const ids = channels(guild, change.value, TYPES.drops, MAX_DROP_CHANNELS);
      await save({ $set: { 'drops.channelIds': ids, 'drops.enabled': ids.length > 0 } });
      invalidateDropSettings(id);
      return ids.length
        ? { message: `Drops on in ${ids.map((c) => `<#${c}>`).join(' ')}.`, warning: postingWarning(guild, ids) }
        : { message: 'Drops off (no channels).' };
    }
    case 'drops.perHour': {
      const n = change.value;
      if (n < 1 || n > dropRules.maxPerHour) throw new UserError(`Pick 1 to ${dropRules.maxPerHour} drops an hour.`);
      await save({ $set: { 'drops.perHour': n } });
      invalidateDropSettings(id);
      return { message: `Up to ${n} drops an hour per channel.` };
    }
    case 'drops.enabled': {
      if (change.value && !current?.drops?.channelIds?.length) throw new UserError('Pick at least one drop channel first.');
      await save({ $set: { 'drops.enabled': change.value } });
      invalidateDropSettings(id);
      return { message: `Drops ${onOff(change.value)}.` };
    }

    case 'events.channelId': {
      const channelId = change.value;
      if (channelId) channel(guild, channelId, TYPES.posting);
      await save({ $set: { 'events.channelId': channelId } });
      if (!channelId) return { message: 'Raids and community goals are off.' };
      await spawnWeekly(id, channelId);
      await announceOpened(guild.client);
      return { message: `Raids and community goals are announced in <#${channelId}>. Players use \`/raid\`.`, warning: postingWarning(guild, [channelId]) };
    }

    case 'modLogChannelId': {
      const channelId = change.value;
      if (channelId) channel(guild, channelId, TYPES.posting);
      await save({ $set: { modLogChannelId: channelId } });
      return channelId
        ? { message: `Moderation actions are logged in <#${channelId}>.`, warning: postingWarning(guild, [channelId]) }
        : { message: 'Mod log off.' };
    }
    case 'modLogEvents': {
      const picked = new Set(change.value);
      await save({ $set: Object.fromEntries(MODLOG_KEYS.map((k) => [`modLogEvents.${k}`, picked.has(k)])) });
      return {
        message: picked.size === MODLOG_KEYS.length ? 'Everything in the audit log is logged.'
          : picked.size ? `Logging ${picked.size} of ${MODLOG_KEYS.length} kinds of audit log actions.`
          : 'Nothing from the audit log is logged (OctBot\'s own commands still are).',
      };
    }
  }
}

// ── The audit log and the mod-log post ─────────────────────────────────────────────────────

/** What each change is called in the audit log, the mod log and on the dashboard. */
export const CHANGE_LABELS: Record<Change['key'], string> = {
  gamblingEnabled: 'Gambling',
  economyHints: 'Economy hints',
  'music.voiceStatus': 'Song in the voice channel status',
  'music.autoplay': 'Autoplay',
  'music.voteSkip': 'Vote skip',
  'tts.enabled': 'TTS',
  'tts.badWordFilter': 'TTS bad-word filter',
  'tts.channelIds': 'TTS channels',
  'tts.defaultVoice': 'TTS default voice',
  'tts.allowedRoleIds': 'TTS roles',
  'tts.announceNames': 'TTS names',
  'tts.ignorePrefixes': 'TTS ignored prefixes',
  'tts.maxChars': 'TTS length',
  'tts.speed': 'TTS speed',
  'tts.maxQueue': 'TTS queue limit',
  'tts.pronunciations.set': 'TTS pronunciation',
  'tts.pronunciations.remove': 'TTS pronunciation',
  'levels.announce': 'Level-up messages',
  'levels.channelId': 'Level-up channel',
  'levels.voiceXp': 'Voice XP',
  'levels.weekendDoubleXp': 'Weekend double XP',
  'levels.stackRewards': 'Keep all reward roles',
  'levels.rewards.add': 'Reward role',
  'levels.rewards.remove': 'Reward role',
  'levels.noXpChannelIds': 'No-XP channels',
  'drops.channelIds': 'Drop channels',
  'drops.perHour': 'Drops per hour',
  'drops.enabled': 'Drops',
  'events.channelId': 'Events channel',
  modLogChannelId: 'Mod-log channel',
  modLogEvents: 'Audit-log kinds logged',
};

/** The value a change touches, as stored (with the defaults filled in). */
export function valueOf(doc: Saved, change: Change): unknown {
  const l = doc?.levels;
  switch (change.key) {
    case 'gamblingEnabled': return doc?.gamblingEnabled !== false;
    case 'economyHints': return doc?.economyHints !== false;
    case 'music.voiceStatus': return doc?.music?.voiceStatus !== false;
    case 'music.autoplay': return !!doc?.music?.autoplay;
    case 'music.voteSkip': return !!doc?.music?.voteSkip;
    case 'tts.enabled': return doc?.tts?.enabled !== false;
    case 'tts.badWordFilter': return !!doc?.tts?.badWordFilter;
    case 'tts.channelIds': return [...(doc?.tts?.channelIds ?? [])];
    case 'tts.defaultVoice': return doc?.tts?.defaultVoice ?? null;
    case 'tts.allowedRoleIds': return [...(doc?.tts?.allowedRoleIds ?? [])];
    case 'tts.announceNames': return doc?.tts?.announceNames ?? 'change';
    case 'tts.ignorePrefixes': return [...(doc?.tts?.ignorePrefixes ?? [])];
    case 'tts.maxChars': return doc?.tts?.maxChars ?? 300;
    case 'tts.speed': return doc?.tts?.speed ?? 'normal';
    case 'tts.maxQueue': return doc?.tts?.maxQueue ?? ttsRules.maxQueue;
    case 'tts.pronunciations.set':
    case 'tts.pronunciations.remove': {
      const word = pronounceKey(change.value.word);
      const p = doc?.tts?.pronunciations?.find((x) => x.word === word);
      return p ? `${word} → ${p.as}` : null;
    }
    case 'levels.announce': return l?.announce ?? 'same';
    case 'levels.channelId': return l?.channelId ?? null;
    case 'levels.voiceXp': return l?.voiceXp !== false;
    case 'levels.weekendDoubleXp': return !!l?.weekendDoubleXp;
    case 'levels.stackRewards': return !!l?.stackRewards;
    case 'levels.rewards.add':
    case 'levels.rewards.remove': return l?.rewards?.find((r) => r.level === change.value.level)?.roleId ?? null;
    case 'levels.noXpChannelIds': return [...(l?.noXpChannelIds ?? [])];
    case 'drops.channelIds': return [...(doc?.drops?.channelIds ?? [])];
    case 'drops.perHour': return doc?.drops?.perHour ?? 2;
    case 'drops.enabled': return !!doc?.drops?.enabled;
    case 'events.channelId': return doc?.events?.channelId ?? null;
    case 'modLogChannelId': return doc?.modLogChannelId ?? null;
    case 'modLogEvents': {
      const on = modLogCategories(doc?.modLogEvents);
      return MODLOG_KEYS.filter((k) => on[k]);
    }
  }
}

const CHANNEL_KEYS = new Set(['tts.channelIds', 'levels.channelId', 'levels.noXpChannelIds', 'drops.channelIds', 'events.channelId', 'modLogChannelId']);

/** A stored value as text, with Discord mentions (<#id>, <@&id>); the dashboard turns them into names. */
export function describe(key: string, value: unknown): string {
  if (value === null || value === undefined) return key.startsWith('levels.rewards') ? 'none' : key === 'tts.defaultVoice' ? 'built-in default' : 'not set';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (key === 'levels.announce') return ({ same: 'the chat channel', channel: 'a set channel', dm: 'direct message', off: 'off' } as Record<string, string>)[String(value)] ?? String(value);
  if (key === 'modLogEvents' && Array.isArray(value)) {
    return value.length === MODLOG_KEYS.length ? 'everything' : value.length ? value.map((k) => MODLOG_CATEGORIES[k as ModLogCategory]?.label ?? k).join(', ') : 'nothing';
  }
  if (key.startsWith('levels.rewards')) return `<@&${String(value)}>`;
  if (key === 'tts.defaultVoice') return voiceLabel(voiceFor(String(value)));
  if (key === 'tts.allowedRoleIds' && Array.isArray(value)) return value.length ? value.map((r) => `<@&${r}>`).join(' ') : 'everyone';
  if (key === 'tts.ignorePrefixes' && Array.isArray(value)) return value.length ? value.map((p) => `\`${p}\``).join(' ') : 'none';
  if (key === 'tts.announceNames') return ({ always: 'always', change: 'when the speaker changes', never: 'never' } as Record<string, string>)[String(value)] ?? String(value);
  if (Array.isArray(value)) return value.length ? value.map((v) => (CHANNEL_KEYS.has(key) ? `<#${v}>` : String(v))).join(' ') : 'none';
  if (CHANNEL_KEYS.has(key)) return `<#${String(value)}>`;
  return String(value);
}

/**
 * A pronunciation change in words ("added a TTS pronunciation: eyob is said as "ee ob""), for the mod log
 * and the dashboard's history; null for other settings. Its values are stored as "word → how it sounds".
 */
export function pronunciationChange(key: string, before: unknown, after: unknown, bold = false): string | null {
  if (key !== 'tts.pronunciations.set' && key !== 'tts.pronunciations.remove') return null;
  const split = (v: unknown) => (typeof v === 'string' && v.includes(' → ') ? { word: v.slice(0, v.indexOf(' → ')), as: v.slice(v.indexOf(' → ') + 3) } : null);
  const a = split(before);
  const b = split(after);
  const word = (w: string) => (bold ? `**${w}**` : `"${w}"`);
  if (!a && b) return `added a TTS pronunciation: ${word(b.word)} is said as "${b.as}"`;
  if (a && b) return `changed the TTS pronunciation of ${word(b.word)} from "${a.as}" to "${b.as}"`;
  if (a && !b) return `removed the TTS pronunciation of ${word(a.word)} (it was said as "${a.as}")`;
  return null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Saves the audit row and posts to the mod log. Never throws: the change itself already succeeded. */
async function record(guild: Guild, actor: GuildMember, change: Change, before: Saved, after: Saved, source: 'web' | 'discord'): Promise<void> {
  const from = valueOf(before, change);
  const to = valueOf(after, change);
  if (same(from, to)) return; // nothing actually changed
  const level = change.key === 'levels.rewards.add' || change.key === 'levels.rewards.remove' ? change.value.level : null;
  try {
    await SettingsAudit.create({ guildId: guild.id, userId: actor.id, userName: actor.displayName ?? actor.user?.username ?? actor.id, source, key: change.key, level, before: from, after: to, at: new Date() });
  } catch (err) {
    logError('settings audit', err);
  }
  const channelId = after?.modLogChannelId;
  if (!channelId) return;
  try {
    const channel = await guild.client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isSendable()) return;
    const label = `${CHANGE_LABELS[change.key]}${level !== null ? ` (level ${level})` : ''}`;
    const e = embed('moderation').setTitle(`${titleIcon('settings')} Settings changed`)
      .setDescription(`<@${actor.id}> ${pronunciationChange(change.key, from, to, true) ?? `changed **${label}** from ${describe(change.key, from)} to ${describe(change.key, to)}`}.`)
      .setFooter({ text: source === 'web' ? 'On the web dashboard (octbot.xyz)' : 'With /settings or /levels' })
      .setTimestamp();
    await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
  } catch (err) {
    logError('settings mod log', err);
  }
}
