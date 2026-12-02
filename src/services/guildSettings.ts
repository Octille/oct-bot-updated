import { ChannelType, PermissionFlagsBits, type Guild, type GuildBasedChannel, type GuildMember } from 'discord.js';
import { z } from 'zod';
import { dropRules } from '../content/events';
import { chatXp } from '../content/levels';
import { ttsRules } from '../content/tts';
import { UserError } from '../lib/errors';
import { GuildSettings } from '../models/GuildSettings';
import { invalidateDropSettings } from '../events/messageCreate';
import { clearNowPlaying, invalidateVoiceStatusSetting } from '../music/voiceStatus';
import { lavalink, scheduleIdleLeave } from '../music/manager';
import { exitTts, invalidateTtsSettings } from '../tts/mode';
import { modeOf } from '../tts/state';
import { announceOpened } from '../scheduler/events';
import { MAX_DROP_CHANNELS, MAX_NO_XP_CHANNELS, MAX_REWARD_ROLES, MAX_SERVER_LEVEL } from '../ui/settings';
import { MODLOG_KEYS, type ModLogCategory } from './auditLog';
import { invalidateGambling } from './gambling';
import { invalidateLevelSettings } from './levels';
import { spawnWeekly } from './raids';
import { roleBlocker } from './roles';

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
  z.object({ key: z.literal('music.voiceStatus'), value: z.boolean() }),
  z.object({ key: z.literal('tts.enabled'), value: z.boolean() }),
  z.object({ key: z.literal('tts.badWordFilter'), value: z.boolean() }),
  z.object({ key: z.literal('tts.channelIds'), value: channelList }),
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

/**
 * Applies one change for `actor` (who must have Manage Server: the callers check). Throws UserError
 * with a message for the person when the change isn't allowed; nothing is saved then.
 */
export async function applyChange(guild: Guild, actor: GuildMember, change: Change): Promise<ChangeResult> {
  const id = guild.id;
  const save = (u: Record<string, unknown> | Record<string, unknown>[]) => GuildSettings.updateOne({ _id: id }, u, { upsert: true });
  const current = await GuildSettings.findById(id).lean();

  switch (change.key) {
    case 'gamblingEnabled':
      await save({ $set: { gamblingEnabled: change.value } });
      invalidateGambling(id);
      return { message: `Gambling is ${onOff(change.value)}.` };

    case 'music.voiceStatus':
      await save({ $set: { 'music.voiceStatus': change.value } });
      invalidateVoiceStatusSetting(id);
      if (!change.value) await clearNowPlaying(guild.client, id);
      return { message: change.value ? 'The voice channel status now shows the song playing.' : "I won't set the voice channel status any more." };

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
      const problem = roleBlocker(role, guild, guild.members.me!, actor);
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
