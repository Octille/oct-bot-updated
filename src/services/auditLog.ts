import { AuditLogEvent, PermissionFlagsBits, type Client, type Guild } from 'discord.js';
import { embed } from '../lib/embeds';
import { titleIcon } from '../lib/icons';
import { logError } from '../lib/logger';
import { getGuildSettings } from '../models/GuildSettings';

/**
 * The mod log for everything in a server's audit log that wasn't done with OctBot (Discord's own
 * menus, other bots, AutoMod): Discord sends each new audit log entry (GuildModeration intent; OctBot
 * needs View Audit Log), and the kinds a server wants are posted to its mod-log channel. Nothing is
 * stored. Entries made by OctBot itself are skipped: its commands already post their own entry (with
 * a case number), so each action is logged once; role panels and level rewards aren't moderation.
 *
 * Every action type is logged: the common ones with friendly wording, any other (including types
 * Discord adds later) as "<who> did <action> on <target>".
 *
 * Discord groups some repeats into one entry (moves, disconnects, deleted messages by the same person
 * within a few minutes) and only sends an event for the first; later repeats raise the entry's count
 * without a new event, so they aren't posted again.
 */

export type ModLogCategory = 'members' | 'voice' | 'messages' | 'roles' | 'channels' | 'server' | 'invites' | 'webhooks' | 'emojis' | 'threads' | 'automod' | 'other';
export const MODLOG_CATEGORIES: Record<ModLogCategory, { label: string; blurb: string }> = {
  members: { label: 'Members', blurb: 'Bans, kicks, timeouts, roles, nicknames, prunes' },
  voice: { label: 'Voice', blurb: 'Disconnects, moves, server mutes, stages' },
  messages: { label: 'Messages', blurb: 'Deleted (never the text) and pinned messages' },
  roles: { label: 'Roles', blurb: 'Roles created, edited or deleted' },
  channels: { label: 'Channels', blurb: 'Channels and their permissions' },
  server: { label: 'Server', blurb: 'Server settings, onboarding' },
  invites: { label: 'Invites', blurb: 'Invites created or deleted' },
  webhooks: { label: 'Webhooks & integrations', blurb: 'Webhooks, bots and apps added or removed' },
  emojis: { label: 'Emojis & stickers', blurb: 'Emojis, stickers, soundboard sounds' },
  threads: { label: 'Threads & events', blurb: 'Threads and scheduled events' },
  automod: { label: 'AutoMod', blurb: 'AutoMod rules and what AutoMod did' },
  other: { label: 'Other', blurb: 'Anything else in the audit log' },
};
export const MODLOG_KEYS = Object.keys(MODLOG_CATEGORIES) as ModLogCategory[];
export const isModLogCategory = (k: string): k is ModLogCategory => k in MODLOG_CATEGORIES;

/** An audit log entry as far as the mod log needs it (discord.js's GuildAuditLogsEntry fits). */
export interface AuditEntry {
  action: AuditLogEvent;
  executorId: string | null;
  targetId: string | null;
  reason: string | null;
  changes: readonly { key: string; old?: unknown; new?: unknown }[];
  extra?: unknown;
  createdTimestamp: number;
}

export interface Described { category: ModLogCategory; title: string; lines: string[] }

/** The extra info discord.js parses per action (only the fields used here). */
interface Extra { channel?: { id: string }; count?: number | string; removed?: number; days?: number; messageId?: string; autoModerationRuleName?: string }

const user = (id: string | null | undefined) => (id ? `<@${id}> (\`${id}\`)` : 'Unknown');
const change = (e: AuditEntry, key: string) => e.changes.find((c) => c.key === key);
const nameOf = (e: AuditEntry) => {
  const c = change(e, 'name');
  return (c?.new ?? c?.old) as string | undefined;
};
const named = (prefix: string, e: AuditEntry) => (nameOf(e) ? `${prefix}${nameOf(e)}` : `\`${e.targetId}\``);
const roleList = (v: unknown) => (Array.isArray(v) ? v.map((r: { id: string }) => `<@&${r.id}>`).join(' ') : '');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const timeOf = (v: unknown) => `<t:${Math.floor(new Date(String(v)).getTime() / 1000)}:f>`;

/** "MemberRoleUpdate" → "member role update" (for action types without their own wording). */
export function actionName(action: number): string {
  const name = (AuditLogEvent as unknown as Record<number, string | undefined>)[action];
  return name ? name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : `action ${action}`;
}

/** Changed settings by name, with "old → new" for renames. */
function edits(e: AuditEntry): (string | null)[] {
  const rename = change(e, 'name');
  const keys = e.changes.filter((c) => c.key !== 'name').map((c) => c.key.replace(/^\$/, '').replace(/_/g, ' '));
  return [
    rename?.old && rename.new ? `**Renamed:** ${rename.old} → ${rename.new}` : null,
    keys.length ? `**Changed:** ${[...new Set(keys)].slice(0, 10).join(', ')}` : null,
  ];
}

/**
 * Audit log types Discord sends but discord.js doesn't name yet (seen in real servers). Voice channel
 * statuses: music bots set one per song, so they're under Channels, not Voice.
 */
export const VOICE_STATUS_SET = 192;
export const VOICE_STATUS_CLEARED = 193;

/** Which kind of action each audit log type is, and its title. Types not listed fall back to "Other". */
const KIND: Partial<Record<number, [ModLogCategory, string]>> = {
  [VOICE_STATUS_SET]: ['channels', 'Voice channel status set'],
  [VOICE_STATUS_CLEARED]: ['channels', 'Voice channel status cleared'],
  [AuditLogEvent.GuildUpdate]: ['server', 'Server settings changed'],
  [AuditLogEvent.ChannelCreate]: ['channels', 'Channel created'],
  [AuditLogEvent.ChannelUpdate]: ['channels', 'Channel edited'],
  [AuditLogEvent.ChannelDelete]: ['channels', 'Channel deleted'],
  [AuditLogEvent.ChannelOverwriteCreate]: ['channels', 'Channel permissions added'],
  [AuditLogEvent.ChannelOverwriteUpdate]: ['channels', 'Channel permissions changed'],
  [AuditLogEvent.ChannelOverwriteDelete]: ['channels', 'Channel permissions removed'],
  [AuditLogEvent.MemberKick]: ['members', 'Kicked'],
  [AuditLogEvent.MemberPrune]: ['members', 'Members pruned'],
  [AuditLogEvent.MemberBanAdd]: ['members', 'Banned'],
  [AuditLogEvent.MemberBanRemove]: ['members', 'Unbanned'],
  [AuditLogEvent.MemberUpdate]: ['members', 'Member updated'],
  [AuditLogEvent.MemberRoleUpdate]: ['members', 'Roles changed'],
  [AuditLogEvent.MemberMove]: ['voice', 'Moved in voice'],
  [AuditLogEvent.MemberDisconnect]: ['voice', 'Disconnected from voice'],
  [AuditLogEvent.BotAdd]: ['webhooks', 'Bot added'],
  [AuditLogEvent.RoleCreate]: ['roles', 'Role created'],
  [AuditLogEvent.RoleUpdate]: ['roles', 'Role edited'],
  [AuditLogEvent.RoleDelete]: ['roles', 'Role deleted'],
  [AuditLogEvent.InviteCreate]: ['invites', 'Invite created'],
  [AuditLogEvent.InviteUpdate]: ['invites', 'Invite edited'],
  [AuditLogEvent.InviteDelete]: ['invites', 'Invite deleted'],
  [AuditLogEvent.WebhookCreate]: ['webhooks', 'Webhook created'],
  [AuditLogEvent.WebhookUpdate]: ['webhooks', 'Webhook edited'],
  [AuditLogEvent.WebhookDelete]: ['webhooks', 'Webhook deleted'],
  [AuditLogEvent.EmojiCreate]: ['emojis', 'Emoji added'],
  [AuditLogEvent.EmojiUpdate]: ['emojis', 'Emoji edited'],
  [AuditLogEvent.EmojiDelete]: ['emojis', 'Emoji deleted'],
  [AuditLogEvent.MessageDelete]: ['messages', 'Message deleted'],
  [AuditLogEvent.MessageBulkDelete]: ['messages', 'Messages bulk deleted'],
  [AuditLogEvent.MessagePin]: ['messages', 'Message pinned'],
  [AuditLogEvent.MessageUnpin]: ['messages', 'Message unpinned'],
  [AuditLogEvent.IntegrationCreate]: ['webhooks', 'Integration added'],
  [AuditLogEvent.IntegrationUpdate]: ['webhooks', 'Integration edited'],
  [AuditLogEvent.IntegrationDelete]: ['webhooks', 'Integration removed'],
  [AuditLogEvent.StageInstanceCreate]: ['voice', 'Stage started'],
  [AuditLogEvent.StageInstanceUpdate]: ['voice', 'Stage edited'],
  [AuditLogEvent.StageInstanceDelete]: ['voice', 'Stage ended'],
  [AuditLogEvent.StickerCreate]: ['emojis', 'Sticker added'],
  [AuditLogEvent.StickerUpdate]: ['emojis', 'Sticker edited'],
  [AuditLogEvent.StickerDelete]: ['emojis', 'Sticker deleted'],
  [AuditLogEvent.GuildScheduledEventCreate]: ['threads', 'Event created'],
  [AuditLogEvent.GuildScheduledEventUpdate]: ['threads', 'Event edited'],
  [AuditLogEvent.GuildScheduledEventDelete]: ['threads', 'Event deleted'],
  [AuditLogEvent.ThreadCreate]: ['threads', 'Thread created'],
  [AuditLogEvent.ThreadUpdate]: ['threads', 'Thread edited'],
  [AuditLogEvent.ThreadDelete]: ['threads', 'Thread deleted'],
  [AuditLogEvent.ApplicationCommandPermissionUpdate]: ['webhooks', 'Command permissions changed'],
  [AuditLogEvent.SoundboardSoundCreate]: ['emojis', 'Soundboard sound added'],
  [AuditLogEvent.SoundboardSoundUpdate]: ['emojis', 'Soundboard sound edited'],
  [AuditLogEvent.SoundboardSoundDelete]: ['emojis', 'Soundboard sound deleted'],
  [AuditLogEvent.AutoModerationRuleCreate]: ['automod', 'AutoMod rule created'],
  [AuditLogEvent.AutoModerationRuleUpdate]: ['automod', 'AutoMod rule edited'],
  [AuditLogEvent.AutoModerationRuleDelete]: ['automod', 'AutoMod rule deleted'],
  [AuditLogEvent.AutoModerationBlockMessage]: ['automod', 'AutoMod blocked a message'],
  [AuditLogEvent.AutoModerationFlagToChannel]: ['automod', 'AutoMod flagged a message'],
  [AuditLogEvent.AutoModerationUserCommunicationDisabled]: ['automod', 'AutoMod timed someone out'],
  [AuditLogEvent.AutoModerationQuarantineUser]: ['automod', 'AutoMod quarantined someone'],
  [AuditLogEvent.CreatorMonetizationRequestCreated]: ['server', 'Monetization requested'],
  [AuditLogEvent.CreatorMonetizationTermsAccepted]: ['server', 'Monetization terms accepted'],
  [AuditLogEvent.OnboardingPromptCreate]: ['server', 'Onboarding question added'],
  [AuditLogEvent.OnboardingPromptUpdate]: ['server', 'Onboarding question edited'],
  [AuditLogEvent.OnboardingPromptDelete]: ['server', 'Onboarding question deleted'],
  [AuditLogEvent.OnboardingCreate]: ['server', 'Onboarding set up'],
  [AuditLogEvent.OnboardingUpdate]: ['server', 'Onboarding changed'],
  [AuditLogEvent.HomeSettingsCreate]: ['server', 'Server guide set up'],
  [AuditLogEvent.HomeSettingsUpdate]: ['server', 'Server guide changed'],
};

/**
 * Whose permissions a channel overwrite is for. discord.js gives the role or member when cached,
 * otherwise { id, type } (type 0 or "0" = role, 1 or "1" = member).
 */
function overwriteFor(extra: unknown): string | null {
  const o = extra as { id?: string; type?: number | string; user?: unknown; hexColor?: unknown } | null | undefined;
  if (!o?.id) return null;
  const role = o.hexColor !== undefined || (o.user === undefined && Number(o.type) === 0);
  return `**For:** ${role ? `<@&${o.id}>` : `<@${o.id}>`}`;
}

/** The lines about what was acted on (before "By" and "Reason"), and any title change. */
function details(e: AuditEntry, guildId: string): { lines: (string | null)[]; title?: string; category?: ModLogCategory } {
  const x = (e.extra ?? {}) as Extra;
  const count = Number(x.count ?? 1) || 1;
  const member = `**User:** ${user(e.targetId)}`;
  const inChannel = x.channel ? ` in <#${x.channel.id}>` : '';
  switch (e.action as number) {
    case AuditLogEvent.MemberKick:
    case AuditLogEvent.MemberBanAdd:
    case AuditLogEvent.MemberBanRemove:
      return { lines: [member] };
    case AuditLogEvent.MemberPrune:
      return { lines: [`**Removed:** ${plural(x.removed ?? 0, 'member')} inactive for ${plural(x.days ?? 0, 'day')}`] };
    case AuditLogEvent.MemberUpdate: {
      const timeout = change(e, 'communication_disabled_until');
      if (timeout) return timeout.new ? { title: 'Timed out', lines: [member, `**Until:** ${timeOf(timeout.new)}`] } : { title: 'Timeout removed', lines: [member] };
      const nick = change(e, 'nick');
      if (nick) {
        const self = e.executorId === e.targetId;
        return { title: self ? 'Nickname changed (by themselves)' : 'Nickname changed', lines: [member, `**Nickname:** ${nick.old ?? '(none)'} → ${nick.new ?? '(none)'}`] };
      }
      const mute = change(e, 'mute');
      const deaf = change(e, 'deaf');
      if (mute || deaf) {
        const what = [mute ? (mute.new ? 'Server muted' : 'Server unmuted') : null, deaf ? (deaf.new ? 'server deafened' : 'server undeafened') : null].filter(Boolean).join(', ');
        return { category: 'voice', title: what.charAt(0).toUpperCase() + what.slice(1), lines: [member] };
      }
      return { lines: [member, ...edits(e)] };
    }
    case AuditLogEvent.MemberRoleUpdate: {
      const added = roleList(change(e, '$add')?.new);
      const removed = roleList(change(e, '$remove')?.new);
      return { lines: [member, added ? `**Added:** ${added}` : null, removed ? `**Removed:** ${removed}` : null] };
    }
    case AuditLogEvent.MemberMove:
      return { title: `Moved in voice${count > 1 ? ` (${count} actions)` : ''}`, lines: [`**Moved:** ${plural(count, 'member')} to ${x.channel ? `<#${x.channel.id}>` : 'another channel'}`] };
    case AuditLogEvent.MemberDisconnect:
      return { title: `Disconnected from voice${count > 1 ? ` (${count} actions)` : ''}`, lines: [`**Disconnected:** ${plural(count, 'member')}`] };
    case AuditLogEvent.BotAdd:
      return { lines: [`**Bot:** ${user(e.targetId)}`] };

    case AuditLogEvent.RoleCreate: return { lines: [`**Role:** <@&${e.targetId}>${nameOf(e) ? ` (${nameOf(e)})` : ''}`] };
    case AuditLogEvent.RoleUpdate: return { lines: [`**Role:** <@&${e.targetId}>`, ...edits(e)] };
    case AuditLogEvent.RoleDelete: return { lines: [`**Role:** ${named('', e)}`] };

    case AuditLogEvent.ChannelCreate: return { lines: [`**Channel:** <#${e.targetId}>${nameOf(e) ? ` (${nameOf(e)})` : ''}`] };
    case AuditLogEvent.ChannelUpdate: return { lines: [`**Channel:** <#${e.targetId}>`, ...edits(e)] };
    case AuditLogEvent.ChannelDelete: return { lines: [`**Channel:** ${named('#', e)}`] };
    case AuditLogEvent.ChannelOverwriteCreate:
    case AuditLogEvent.ChannelOverwriteUpdate:
    case AuditLogEvent.ChannelOverwriteDelete:
      return { lines: [`**Channel:** <#${e.targetId}>`, overwriteFor(e.extra)] };

    case AuditLogEvent.MessageDelete:
      return { title: `Message deleted${count > 1 ? ` (${count} actions)` : ''}`, lines: [`**Deleted:** ${plural(count, 'message')} by ${user(e.targetId)}${inChannel}`] };
    case AuditLogEvent.MessageBulkDelete:
      return { lines: [`**Deleted:** ${plural(count, 'message')} in <#${e.targetId}>`] };
    case AuditLogEvent.MessagePin:
    case AuditLogEvent.MessageUnpin:
      return { lines: [`**Message:** by ${user(e.targetId)}${inChannel}${x.channel && x.messageId ? ` ([jump](https://discord.com/channels/${guildId}/${x.channel.id}/${x.messageId}))` : ''}`] };

    case AuditLogEvent.InviteCreate:
    case AuditLogEvent.InviteUpdate:
    case AuditLogEvent.InviteDelete: {
      const code = (change(e, 'code')?.new ?? change(e, 'code')?.old) as string | undefined;
      const ch = (change(e, 'channel_id')?.new ?? change(e, 'channel_id')?.old) as string | undefined;
      const uses = change(e, 'max_uses')?.new as number | undefined;
      return { lines: [`**Invite:** ${code ? `discord.gg/${code}` : 'unknown'}${ch ? ` to <#${ch}>` : ''}`, uses ? `**Max uses:** ${uses}` : null] };
    }

    case AuditLogEvent.WebhookCreate:
    case AuditLogEvent.WebhookUpdate:
    case AuditLogEvent.WebhookDelete: {
      const ch = (change(e, 'channel_id')?.new ?? change(e, 'channel_id')?.old) as string | undefined;
      return { lines: [`**Webhook:** ${named('', e)}${ch ? ` in <#${ch}>` : ''}`, ...(e.action === AuditLogEvent.WebhookUpdate ? edits(e) : [])] };
    }
    case AuditLogEvent.IntegrationCreate:
    case AuditLogEvent.IntegrationUpdate:
    case AuditLogEvent.IntegrationDelete:
      return { lines: [`**Integration:** ${named('', e)}`] };
    case AuditLogEvent.ApplicationCommandPermissionUpdate:
      return { lines: [`**App:** <@${e.targetId}>`] };

    case AuditLogEvent.EmojiCreate:
    case AuditLogEvent.EmojiUpdate:
    case AuditLogEvent.EmojiDelete:
      return { lines: [`**Emoji:** ${nameOf(e) ? `:${nameOf(e)}:` : `\`${e.targetId}\``}`, ...(e.action === AuditLogEvent.EmojiUpdate ? edits(e) : [])] };
    case AuditLogEvent.StickerCreate:
    case AuditLogEvent.StickerUpdate:
    case AuditLogEvent.StickerDelete:
      return { lines: [`**Sticker:** ${named('', e)}`, ...(e.action === AuditLogEvent.StickerUpdate ? edits(e) : [])] };
    case AuditLogEvent.SoundboardSoundCreate:
    case AuditLogEvent.SoundboardSoundUpdate:
    case AuditLogEvent.SoundboardSoundDelete:
      return { lines: [`**Sound:** ${named('', e)}`] };

    case AuditLogEvent.ThreadCreate: return { lines: [`**Thread:** <#${e.targetId}>${nameOf(e) ? ` (${nameOf(e)})` : ''}`] };
    case AuditLogEvent.ThreadUpdate: return { lines: [`**Thread:** <#${e.targetId}>`, ...edits(e)] };
    case AuditLogEvent.ThreadDelete: return { lines: [`**Thread:** ${named('', e)}`] };
    case AuditLogEvent.GuildScheduledEventCreate:
    case AuditLogEvent.GuildScheduledEventUpdate:
    case AuditLogEvent.GuildScheduledEventDelete: {
      const start = change(e, 'scheduled_start_time')?.new;
      return { lines: [`**Event:** ${named('', e)}`, start ? `**Starts:** ${timeOf(start)}` : null, ...(e.action === AuditLogEvent.GuildScheduledEventUpdate ? edits(e) : [])] };
    }
    case AuditLogEvent.StageInstanceCreate:
    case AuditLogEvent.StageInstanceUpdate:
    case AuditLogEvent.StageInstanceDelete: {
      const topic = (change(e, 'topic')?.new ?? change(e, 'topic')?.old) as string | undefined;
      return { lines: [`**Stage:** ${x.channel ? `<#${x.channel.id}>` : `\`${e.targetId}\``}${topic ? ` (${topic})` : ''}`] };
    }

    case AuditLogEvent.AutoModerationRuleCreate:
    case AuditLogEvent.AutoModerationRuleUpdate:
    case AuditLogEvent.AutoModerationRuleDelete:
      return { lines: [`**Rule:** ${named('', e)}`, ...(e.action === AuditLogEvent.AutoModerationRuleUpdate ? edits(e) : [])] };
    case AuditLogEvent.AutoModerationBlockMessage:
    case AuditLogEvent.AutoModerationFlagToChannel:
    case AuditLogEvent.AutoModerationUserCommunicationDisabled:
    case AuditLogEvent.AutoModerationQuarantineUser:
      return { lines: [`**User:** ${user(e.targetId)}${inChannel}`, x.autoModerationRuleName ? `**Rule:** ${x.autoModerationRuleName}` : null] };

    case VOICE_STATUS_SET:
    case VOICE_STATUS_CLEARED:
      return { lines: [`**Channel:** <#${e.targetId}>`] };

    case AuditLogEvent.GuildUpdate:
    case AuditLogEvent.OnboardingPromptCreate:
    case AuditLogEvent.OnboardingPromptUpdate:
    case AuditLogEvent.OnboardingPromptDelete:
    case AuditLogEvent.OnboardingCreate:
    case AuditLogEvent.OnboardingUpdate:
    case AuditLogEvent.HomeSettingsCreate:
    case AuditLogEvent.HomeSettingsUpdate:
      return { lines: edits(e) };
    default:
      return { lines: [] };
  }
}

/** What an entry means for the mod log, or null when it's OctBot's own (its commands log those). */
export function describeAuditEntry(e: AuditEntry, botId: string, guildId = ''): Described | null {
  if (e.executorId && e.executorId === botId) return null;
  const kind = KIND[e.action];
  const d = kind ? details(e, guildId) : { lines: [`**Action:** ${actionName(e.action)}${e.targetId ? ` on \`${e.targetId}\`` : ''}`, ...edits(e)] };
  const category = d.category ?? kind?.[0] ?? 'other';
  const title = d.title ?? kind?.[1] ?? `${actionName(e.action).replace(/^./, (c) => c.toUpperCase())}`;
  const lines = [...d.lines, `**By:** ${user(e.executorId)}`, e.reason ? `**Reason:** ${e.reason}` : null].filter((l): l is string => !!l);
  return { category, title, lines };
}

/** Which categories a server logs: its saved choices; everything is on until turned off. */
export function modLogCategories(saved: Partial<Record<ModLogCategory, boolean | null>> | null | undefined): Record<ModLogCategory, boolean> {
  return Object.fromEntries(MODLOG_KEYS.map((k) => [k, saved?.[k] ?? true])) as Record<ModLogCategory, boolean>;
}

/** Whether OctBot can see the server's audit log (needed for actions made without it). */
export function canViewAuditLog(guild: Guild): boolean {
  return !!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog);
}

/** A new audit log entry: post it to the mod-log channel if the server logs that kind. Never throws. */
export async function onAuditLogEntry(client: Client, entry: AuditEntry, guild: Guild): Promise<void> {
  try {
    if (!client.user) return;
    const d = describeAuditEntry(entry, client.user.id, guild.id);
    if (!d) return;
    const settings = await getGuildSettings(guild.id);
    const channelId = settings?.modLogChannelId;
    if (!channelId || !modLogCategories(settings?.modLogEvents)[d.category]) return;
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isSendable()) return;
    const e = embed('moderation').setTitle(`${titleIcon('moderation')} ${d.title}`.slice(0, 256)).setDescription(d.lines.join('\n').slice(0, 4000))
      .setFooter({ text: 'From the audit log' }).setTimestamp(entry.createdTimestamp);
    await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
  } catch (err) {
    logError('audit mod log', err);
  }
}
