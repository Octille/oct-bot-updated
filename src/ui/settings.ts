import {
  ActionRowBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  type MessageActionRowComponentBuilder,
} from 'discord.js';
import { dropRules } from '../content/events';
import { chatXp } from '../content/levels';
import { TTS_SPEEDS, ttsRules } from '../content/tts';
import { builtInVoice, findVoice, offeredVoices, usable, voiceFor, voiceLabel, type TtsVoice } from '../content/ttsVoices';
import { makeId } from '../lib/customId';
import { embed } from '../lib/embeds';
import { titleIcon } from '../lib/icons';
import { btn, MAIN, NAV, type Payload, type Row } from './kit';
import { MODLOG_CATEGORIES, MODLOG_KEYS, modLogCategories, type ModLogCategory } from '../services/auditLog';
import { icon } from '../lib/icons';

/**
 * The /settings dashboard: one private screen per section, each a pure function of the server's
 * settings. Custom IDs: `st:<owner>:nav[:<section>]` to move, `st:<owner>:<section>:<action>` to change.
 */
export const SECTIONS = {
  general: { title: 'General', blurb: 'Gambling and economy hints' },
  music: { title: 'Music', blurb: 'Now playing in the voice channel status' },
  tts: { title: 'TTS', blurb: 'Read chat aloud in voice channels' },
  ttsread: { title: 'TTS reading', blurb: 'Who is read, names, speed, length, prefixes, queue' },
  levels: { title: 'Levels', blurb: 'Level-up messages, voice XP, double XP' },
  rewards: { title: 'Level rewards & XP rules', blurb: 'Reward roles and no-XP channels' },
  drops: { title: 'Drops', blurb: 'Random coin drops in chat' },
  events: { title: 'Events', blurb: 'Weekly boss raids and community goals' },
  moderation: { title: 'Moderation', blurb: 'Mod log' },
} as const;
export type Section = keyof typeof SECTIONS;
export const isSection = (s: string | undefined): s is Section => !!s && s in SECTIONS;

export const MAX_REWARD_ROLES = 25;
export const MAX_SERVER_LEVEL = 500;
export const MAX_NO_XP_CHANNELS = 25;
export const MAX_DROP_CHANNELS = 10;

/** The settings the dashboard shows (a plain shape, so lean documents and test fixtures both fit). */
export interface Settings {
  levels?: {
    announce?: 'same' | 'channel' | 'dm' | 'off' | null; channelId?: string | null; rewards?: readonly { level: number; roleId: string }[];
    stackRewards?: boolean | null; noXpChannelIds?: readonly string[]; voiceXp?: boolean | null; weekendDoubleXp?: boolean | null;
  } | null;
  drops?: { enabled?: boolean | null; channelIds?: readonly string[]; perHour?: number | null } | null;
  events?: { channelId?: string | null } | null;
  modLogChannelId?: string | null;
  modLogEvents?: Partial<Record<ModLogCategory, boolean | null>> | null;
  gamblingEnabled?: boolean | null;
  economyHints?: boolean | null;
  music?: { voiceStatus?: boolean | null; autoplay?: boolean | null; voteSkip?: boolean | null } | null;
  tts?: {
    enabled?: boolean | null; channelIds?: readonly string[]; badWordFilter?: boolean | null; defaultVoice?: string | null;
    allowedRoleIds?: readonly string[]; announceNames?: string | null; ignorePrefixes?: readonly string[]; maxChars?: number | null; speed?: string | null; maxQueue?: number | null;
    pronunciations?: readonly { word?: string | null; as?: string | null }[];
  } | null;
}

const rowOf = (...c: MessageActionRowComponentBuilder[]): Row => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(c);
const ch = (id: string | null | undefined) => (id ? `<#${id}>` : 'Not set');
const role = (id: string | null | undefined) => (id ? `<@&${id}>` : 'Not set');
const onOff = (on: boolean | null | undefined) => (on ? 'On' : 'Off');
const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;

const NAMES: Record<string, string> = { always: 'Say names: before every message', change: 'Say names: when the speaker changes', never: 'Say names: never' };
const MAX_CHARS_CHOICES = [100, 150, 200, 300, 400, 500] as const;
/** The queue limits the Queue button cycles through. */
export const QUEUE_CHOICES = [1, 2, 3, 5, 8, 10, 15, 20] as const;

/** A one-choice menu showing the current value. */
function pickOne(customId: string, placeholder: string, choices: readonly (readonly [string, string])[], current: string): StringSelectMenuBuilder {
  return new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder)
    .addOptions(choices.map(([value, label]) => ({ label, value, default: value === current })));
}

/** The current prefixes travel in the button's ID (the modal must open before anything slow), base64url. */
export function encodePrefixes(prefixes: readonly string[]): string {
  return Buffer.from(prefixes.join(' ')).toString('base64url');
}
export function decodePrefixes(arg: string | undefined): string {
  return arg ? Buffer.from(arg, 'base64url').toString('utf8') : '';
}

const MENU_ORDER = (v: TtsVoice) => ({ google: 0, robot: v.language === 'en' ? 1 : 3, natural: 2 })[v.group];

function settingsVoiceMenus(id: (...args: (string | number)[]) => string, section: string, current: string | null | undefined): StringSelectMenuBuilder[] {
  const voices = [...offeredVoices()].sort((a, b) => MENU_ORDER(a) - MENU_ORDER(b));
  const chunks = [voices.slice(0, 24), voices.slice(24, 49), voices.slice(49, 74)].filter((c) => c.length);
  const builtIn = { label: `Built-in default (${voiceLabel(builtInVoice())})`, value: 'default', default: !usable(findVoice(current)) };
  return chunks.map((c, i) => voiceMenu(id(section, ['voice', 'voicel', 'voicen'][i]!), `Default voice (${i + 1}/${chunks.length}): ${voiceLabel(c[0]!).split(' · ')[0]}…`, c, current, i === 0 ? builtIn : undefined));
}

/** A default-voice menu (at most 25 options). */
function voiceMenu(customId: string, placeholder: string, voices: readonly TtsVoice[], current: string | null | undefined, first?: { label: string; value: string; default: boolean }): StringSelectMenuBuilder {
  const options = voices.slice(0, first ? 24 : 25).map((v) => ({ label: voiceLabel(v), value: v.key, default: current === v.key }));
  return new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).addOptions(...(first ? [first] : []), ...options);
}

function channelSelect(id: string, placeholder: string, current: string[], max = 1, types: readonly ChannelType[] = TEXT_CHANNELS): ChannelSelectMenuBuilder {
  return new ChannelSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setChannelTypes(...types)
    .setMinValues(0).setMaxValues(max).setDefaultChannels(current.slice(0, max));
}

const toggle = (id: string, label: string, on: boolean | null | undefined) => btn(id, `${label}: ${on ? 'On' : 'Off'}`, on ? MAIN : NAV);

/** One-line summary per section for the home screen. */
function summary(section: Section, s: Settings): string {
  switch (section) {
    case 'general': return `Gambling ${onOff(s.gamblingEnabled)} · economy hints ${onOff(s.economyHints !== false)}`;
    case 'music': return `Voice channel status ${onOff(s.music?.voiceStatus !== false)} · autoplay ${onOff(s.music?.autoplay)} · vote skip ${onOff(s.music?.voteSkip)}`;
    case 'ttsread': return `${s.tts?.allowedRoleIds?.length ? `${s.tts.allowedRoleIds.length} role${s.tts.allowedRoleIds.length === 1 ? '' : 's'}` : 'Everyone'} · ${s.tts?.speed ?? 'normal'} speed · ${s.tts?.maxChars ?? ttsRules.maxChars} characters`;
    case 'tts': return s.tts?.enabled === false ? 'Off' : `On · ${s.tts?.channelIds?.length ? `${s.tts.channelIds.length} channel${s.tts.channelIds.length === 1 ? '' : 's'}` : 'where /join is used'}`;
    case 'levels': return `Level-ups: ${s.levels?.announce === 'channel' ? ch(s.levels.channelId) : s.levels?.announce ?? 'same'} · voice XP ${onOff(s.levels?.voiceXp)}`;
    case 'rewards': return `${s.levels?.rewards?.length ?? 0} reward roles · ${s.levels?.noXpChannelIds?.length ?? 0} no-XP channels`;
    case 'drops': return s.drops?.enabled && s.drops.channelIds?.length ? `${s.drops.channelIds.length} channels · up to ${s.drops.perHour}/hour` : 'Off';
    case 'events': return s.events?.channelId ? `Announced in ${ch(s.events.channelId)}` : 'Off';
    case 'moderation': return `Mod log ${ch(s.modLogChannelId)}`;
  }
}

/** What the screens need to know about the server beyond its settings. */
export interface ServerFacts {
  canViewAuditLog?: boolean;
  /** Saved reward roles OctBot won't hand out, with why (services/setupChecks.ts, blockedRewards). */
  blockedRewards?: ReadonlyMap<string, string>;
}

export function settingsScreen(section: Section | 'home', s: Settings, owner: string, note?: string, facts: ServerFacts = {}): Payload {
  const id = (...args: (string | number)[]) => makeId('st', owner, ...args);
  const back = btn(id('nav'), 'Back', NAV);
  const top = note ? `${note}\n\n` : '';

  if (section === 'home') {
    const picker = new StringSelectMenuBuilder().setCustomId(id('nav')).setPlaceholder('Pick a section').addOptions(
      (Object.keys(SECTIONS) as Section[]).map((k) => ({ label: SECTIONS[k].title, value: k, description: SECTIONS[k].blurb })));
    return {
      embeds: [embed('utility').setTitle(`${titleIcon('settings')} Settings`).setDescription(`${top}${(Object.keys(SECTIONS) as Section[])
        .map((k) => `**${SECTIONS[k].title}** · ${summary(k, s)}`).join('\n')}\n\n-# Pick a section to change it. Only people with Manage Server can. Prefer a browser? \`/dashboard\``)],
      components: [rowOf(picker)],
    };
  }

  const e = embed('utility').setTitle(`${titleIcon('settings')} Settings › ${SECTIONS[section].title}`);
  const components: Row[] = [];
  const lines: string[] = [];

  switch (section) {
    case 'general':
      lines.push(
        `**Gambling:** ${onOff(s.gamblingEnabled)}`, '-# Casino games (coinflip, slots, blackjack…) for everyone in this server.',
        `**Economy hints:** ${onOff(s.economyHints !== false)}`, '-# After `/play` or `/tts say`, a player sometimes gets a private tip like "your daily is ready" (at most one a day).',
      );
      components.push(rowOf(back, toggle(id(section, 'gamble'), 'Gambling', s.gamblingEnabled), toggle(id(section, 'hints'), 'Economy hints', s.economyHints !== false)));
      break;

    case 'music': {
      const on = s.music?.voiceStatus !== false;
      lines.push(`**Now playing in the voice channel status:** ${onOff(on)}`, "-# Shows the current song as the voice channel's status while I play. I never replace a status someone else set. Needs my Set Voice Channel Status permission.");
      lines.push(
        `**Autoplay:** ${onOff(s.music?.autoplay)}`,
        '-# When the queue ends, I keep playing similar songs (while someone is listening).',
        `**Vote skip:** ${onOff(s.music?.voteSkip)}`,
        "-# With 3 or more people listening, skipping a song someone else added needs votes from half of them. Whoever added it and members with Manage Channels skip right away.",
      );
      components.push(rowOf(back, toggle(id(section, 'vstatus'), 'Voice status', on), toggle(id(section, 'autoplay'), 'Autoplay', s.music?.autoplay), toggle(id(section, 'voteskip'), 'Vote skip', s.music?.voteSkip)));
      break;
    }

    case 'tts': {
      const t = s.tts;
      const on = t?.enabled !== false;
      lines.push(
        `**TTS:** ${onOff(on)}`,
        `**Reads messages typed in:** ${t?.channelIds?.length ? t.channelIds.map((c) => `<#${c}>`).join(' ') : "the voice channel's chat and the channel `/join` was used in"}`,
        `**Bad-word filter:** ${onOff(t?.badWordFilter)}`,
        `**Default voice:** ${voiceLabel(voiceFor(t?.defaultVoice))}${usable(findVoice(t?.defaultVoice)) ? '' : ' (built in)'}`,
        "-# For members who haven't picked one with `/tts voice`. Pronunciations: `/tts pronounce`.",
        "-# `/join` starts TTS mode: I read messages from people in my voice channel. Members can opt out with `/tts me off`. Messages are never saved.",
      );
      components.push(
        rowOf(channelSelect(id(section, 'ttsch'), "Only read from… (clear = where /join was used)", [...(t?.channelIds ?? [])], ttsRules.maxChannels,
          [ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildStageVoice])),
        // Three menus of 25 (the first also has the built-in default), in order: Google (while on), robot
        // styles, natural voices, robot languages; whatever doesn't fit is still in /tts voice
        ...settingsVoiceMenus(id, section, t?.defaultVoice).map((m) => rowOf(m)),
        rowOf(back, toggle(id(section, 'enable'), 'TTS', on), toggle(id(section, 'filter'), 'Bad-word filter', t?.badWordFilter)),
      );
      break;
    }

    case 'ttsread': {
      const t = s.tts;
      const roles = t?.allowedRoleIds ?? [];
      const prefixes = t?.ignorePrefixes ?? [];
      const queue = t?.maxQueue ?? ttsRules.maxQueue;
      lines.push(
        `**Who is read:** ${roles.length ? roles.map(role).join(' ') : 'everyone'}`,
        `**Names:** ${NAMES[t?.announceNames ?? 'change']}`,
        `**Speed:** ${t?.speed ?? 'normal'}`,
        `**Longest message read:** about ${t?.maxChars ?? ttsRules.maxChars} characters, then "and more"`,
        `**Ignored prefixes:** ${prefixes.length ? prefixes.map((p) => `\`${p}\``).join(' ') : 'none'} (other bots' commands like \`!play\` and \`//\` asides are always skipped)`,
        `**Queue:** up to ${queue} message${queue === 1 ? '' : 's'} wait; beyond that the oldest is dropped`,
        '-# Roles also limit who can use `/tts on` and `/tts say`. The standard voices have no fast speed (they read at normal).',
      );
      components.push(
        rowOf(new RoleSelectMenuBuilder().setCustomId(id(section, 'roles')).setPlaceholder('Only read members with… (clear = everyone)').setMinValues(0).setMaxValues(ttsRules.maxRoles)
          .setDefaultRoles(...roles)),
        rowOf(pickOne(id(section, 'names'), 'Say names…', Object.entries(NAMES), t?.announceNames ?? 'change')),
        rowOf(pickOne(id(section, 'speed'), 'Speed…', TTS_SPEEDS.map((v) => [v, `Speed: ${v}`]), t?.speed ?? 'normal')),
        rowOf(pickOne(id(section, 'len'), 'Longest message read…', MAX_CHARS_CHOICES.map((n) => [String(n), `About ${n} characters`]), String(t?.maxChars ?? ttsRules.maxChars))),
        rowOf(back, btn(id(section, 'pfx', encodePrefixes(prefixes)), 'Ignored prefixes…', NAV), btn(id(section, 'queue'), `Queue: ${queue}`, NAV)),
      );
      break;
    }

    case 'levels': {
      const l = s.levels;
      const where = { same: 'In the channel the member was chatting in', channel: `In ${ch(l?.channelId)}`, dm: 'By direct message', off: 'Off' }[l?.announce ?? 'same'];
      lines.push(
        `**Level-up messages:** ${where}`,
        `**Voice XP:** ${onOff(l?.voiceXp)} (${chatXp.voicePerMinute} XP a minute when not alone, muted or deafened)`,
        `**Double XP every weekend:** ${onOff(l?.weekendDoubleXp)}`,
        `**Reward roles:** ${l?.stackRewards ? 'members keep all of them' : 'members keep only the highest'}`,
        '-# Timed double XP, XP multipliers and setting a member\'s level: `/levels`.',
      );
      components.push(
        rowOf(new StringSelectMenuBuilder().setCustomId(id(section, 'announce')).setPlaceholder('Where level-up messages go').addOptions(
          [['same', 'Same channel'], ['channel', 'A set channel'], ['dm', 'Direct message'], ['off', 'Off']].map(([value, label]) => ({ label: label!, value: value!, default: (l?.announce ?? 'same') === value })))),
        rowOf(channelSelect(id(section, 'lvchan'), 'Level-up channel (for "A set channel")', l?.channelId ? [l.channelId] : [])),
        rowOf(back, toggle(id(section, 'voice'), 'Voice XP', l?.voiceXp), toggle(id(section, 'weekend'), 'Weekend 2×', l?.weekendDoubleXp), toggle(id(section, 'stack'), 'Keep all rewards', l?.stackRewards)),
      );
      break;
    }

    case 'rewards': {
      const rewards = [...(s.levels?.rewards ?? [])].sort((a, b) => a.level - b.level);
      const noXp = s.levels?.noXpChannelIds ?? [];
      lines.push(
        `**Reward roles (${rewards.length}/${MAX_REWARD_ROLES}):**`,
        rewards.length ? rewards.map((r) => {
          const why = facts.blockedRewards?.get(r.roleId);
          return `Lv ${r.level} → ${role(r.roleId)}${why ? `\n-# ${icon('warning')} ${why}` : ''}`;
        }).join('\n') : 'None',
        `**No-XP channels:** ${noXp.map((c) => `<#${c}>`).join(' ') || 'None'}`,
        '-# Pick a role to add it as a reward (you choose the level next).',
      );
      components.push(rowOf(new RoleSelectMenuBuilder().setCustomId(id(section, 'addrw')).setPlaceholder('Add a reward role…').setMinValues(1).setMaxValues(1)));
      if (rewards.length) {
        components.push(rowOf(new StringSelectMenuBuilder().setCustomId(id(section, 'delrw')).setPlaceholder('Remove a reward role…')
          .addOptions(rewards.slice(0, 25).map((r) => ({ label: `Level ${r.level}`, value: String(r.level), description: `Role ID ${r.roleId}` })))));
      }
      components.push(
        rowOf(channelSelect(id(section, 'noxp'), 'No-XP channels and categories', [...noXp], MAX_NO_XP_CHANNELS,
          [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildForum])),
        rowOf(back),
      );
      break;
    }

    case 'drops': {
      const d = s.drops;
      lines.push(
        `**Drops:** ${onOff(d?.enabled && (d.channelIds?.length ?? 0) > 0)}`,
        `**Channels:** ${d?.channelIds?.map((c) => `<#${c}>`).join(' ') || 'None'}`,
        `**At most:** ${d?.perHour ?? 2} per hour per channel`,
        `-# Drops only appear while at least ${dropRules.minChatters} people are chatting.`,
      );
      components.push(
        rowOf(channelSelect(id(section, 'dropch'), 'Drop channels', [...(d?.channelIds ?? [])], MAX_DROP_CHANNELS, [ChannelType.GuildText])),
        rowOf(new StringSelectMenuBuilder().setCustomId(id(section, 'perhour')).setPlaceholder('Drops per hour').addOptions(
          Array.from({ length: dropRules.maxPerHour }, (_, i) => ({ label: `Up to ${i + 1} per hour`, value: String(i + 1), default: (d?.perHour ?? 2) === i + 1 })))),
        rowOf(back, toggle(id(section, 'drops'), 'Drops', d?.enabled)),
      );
      break;
    }

    case 'events':
      lines.push(`**Announcement channel:** ${ch(s.events?.channelId)}`, '-# A new boss and community goal arrive every Monday. Clear the channel to turn them off.');
      components.push(rowOf(channelSelect(id(section, 'evch'), 'Events channel (clear to turn off)', s.events?.channelId ? [s.events.channelId] : [])), rowOf(back));
      break;

    case 'moderation': {
      const on = modLogCategories(s.modLogEvents);
      const logged = MODLOG_KEYS.filter((k) => on[k]).map((k) => MODLOG_CATEGORIES[k].label);
      const skipped = MODLOG_KEYS.filter((k) => !on[k]).map((k) => MODLOG_CATEGORIES[k].label);
      lines.push(`**Mod log:** ${ch(s.modLogChannelId)}`, `**From the audit log:** ${logged.join(', ') || 'nothing'}`);
      if (skipped.length) lines.push(`**Not logged:** ${skipped.join(', ')}`);
      lines.push('-# Everything done with OctBot\'s commands is always logged. The audit log covers actions made with Discord, AutoMod or other bots.');
      if (facts.canViewAuditLog === false) {
        lines.push('', `${icon('warning')} **I can't see the audit log.** Give me the **View Audit Log** permission, or only actions made with OctBot are logged.`);
      }
      components.push(
        rowOf(channelSelect(id(section, 'modlog'), 'Mod-log channel (clear to turn off)', s.modLogChannelId ? [s.modLogChannelId] : [])),
        rowOf(new StringSelectMenuBuilder().setCustomId(id(section, 'mlcats')).setPlaceholder('What to log from the audit log').setMinValues(0).setMaxValues(MODLOG_KEYS.length)
          .addOptions(MODLOG_KEYS.map((k) => ({ label: MODLOG_CATEGORIES[k].label, value: k, description: MODLOG_CATEGORIES[k].blurb, default: on[k] })))),
        rowOf(back),
      );
      break;
    }
  }
  e.setDescription(`${top}${lines.join('\n')}`.slice(0, 4000));
  return { embeds: [e], components };
}
