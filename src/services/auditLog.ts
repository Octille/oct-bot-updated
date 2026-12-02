import { AuditLogEvent, PermissionFlagsBits, type Client, type Guild } from 'discord.js';
import { embed } from '../lib/embeds';
import { titleIcon } from '../lib/icons';
import { logError } from '../lib/logger';
import { getGuildSettings } from '../models/GuildSettings';

/**
 * The mod log for actions made without OctBot (Discord's own menus, other bots): Discord sends each
 * new audit log entry (GuildModeration intent; OctBot needs View Audit Log), and the ones a server
 * wants are posted to its mod-log channel. Nothing is stored. Entries made by OctBot itself are
 * skipped: its commands already post their own entry (with a case number), so each action is
 * logged once; role panels and level rewards aren't moderation.
 */

export type ModLogCategory = 'members' | 'roles' | 'channels' | 'messages';
export const MODLOG_CATEGORIES: Record<ModLogCategory, { label: string; blurb: string; default: boolean }> = {
  members: { label: 'Members', blurb: 'bans, kicks, timeouts, role and nickname changes', default: true },
  messages: { label: 'Messages', blurb: "messages deleted by moderators (never the text)", default: true },
  roles: { label: 'Roles', blurb: 'roles created, edited or deleted', default: false },
  channels: { label: 'Channels', blurb: 'channels created, edited or deleted', default: false },
};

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

const user = (id: string | null) => (id ? `<@${id}> (\`${id}\`)` : 'Unknown');
const change = (e: AuditEntry, key: string) => e.changes.find((c) => c.key === key);
const nameOf = (e: AuditEntry) => {
  const c = change(e, 'name');
  return (c?.new ?? c?.old) as string | undefined;
};
const roleList = (v: unknown) => (Array.isArray(v) ? v.map((r: { id: string; name?: string }) => `<@&${r.id}>`).join(' ') : '');
/** Changed settings by name ("name: old → new" for renames). */
function edits(e: AuditEntry): (string | null)[] {
  const rename = change(e, 'name');
  const keys = e.changes.filter((c) => c.key !== 'name').map((c) => c.key.replace(/_/g, ' '));
  return [
    rename?.old && rename.new ? `**Renamed:** ${rename.old} → ${rename.new}` : null,
    keys.length ? `**Changed:** ${[...new Set(keys)].slice(0, 10).join(', ')}` : null,
  ];
}

/** What an entry means for the mod log, or null when it isn't logged (not moderation, or OctBot's own). */
export function describeAuditEntry(e: AuditEntry, botId: string): Described | null {
  if (e.executorId && e.executorId === botId) return null;
  const by = `**By:** ${user(e.executorId)}`;
  const reason = e.reason ? `**Reason:** ${e.reason}` : null;
  const member = `**User:** ${user(e.targetId)}`;
  const out = (category: ModLogCategory, title: string, ...lines: (string | null)[]): Described => ({ category, title, lines: [...lines, by, reason].filter((l): l is string => !!l) });

  switch (e.action) {
    case AuditLogEvent.MemberBanAdd: return out('members', 'Banned', member);
    case AuditLogEvent.MemberBanRemove: return out('members', 'Unbanned', member);
    case AuditLogEvent.MemberKick: return out('members', 'Kicked', member);
    case AuditLogEvent.MemberUpdate: {
      const timeout = change(e, 'communication_disabled_until');
      if (timeout) {
        const until = timeout.new ? Math.floor(new Date(String(timeout.new)).getTime() / 1000) : null;
        return until ? out('members', 'Timed out', member, `**Until:** <t:${until}:f>`) : out('members', 'Timeout removed', member);
      }
      const nick = change(e, 'nick');
      // Someone renaming themselves isn't moderation
      if (nick && e.executorId !== e.targetId) {
        return out('members', 'Nickname changed', member, `**Nickname:** ${nick.old ?? '(none)'} → ${nick.new ?? '(none)'}`);
      }
      return null;
    }
    case AuditLogEvent.MemberRoleUpdate: {
      const added = roleList(change(e, '$add')?.new);
      const removed = roleList(change(e, '$remove')?.new);
      return out('members', 'Roles changed', member, added ? `**Added:** ${added}` : null, removed ? `**Removed:** ${removed}` : null);
    }

    case AuditLogEvent.RoleCreate: return out('roles', 'Role created', `**Role:** <@&${e.targetId}>${nameOf(e) ? ` (${nameOf(e)})` : ''}`);
    case AuditLogEvent.RoleUpdate: return out('roles', 'Role edited', `**Role:** <@&${e.targetId}>`, ...edits(e));
    case AuditLogEvent.RoleDelete: return out('roles', 'Role deleted', `**Role:** ${nameOf(e) ?? e.targetId}`);

    case AuditLogEvent.ChannelCreate: return out('channels', 'Channel created', `**Channel:** <#${e.targetId}>${nameOf(e) ? ` (${nameOf(e)})` : ''}`);
    case AuditLogEvent.ChannelUpdate: return out('channels', 'Channel edited', `**Channel:** <#${e.targetId}>`, ...edits(e));
    case AuditLogEvent.ChannelDelete: return out('channels', 'Channel deleted', `**Channel:** #${nameOf(e) ?? e.targetId}`);
    case AuditLogEvent.ChannelOverwriteCreate:
    case AuditLogEvent.ChannelOverwriteUpdate:
    case AuditLogEvent.ChannelOverwriteDelete:
      return out('channels', 'Channel permissions changed', `**Channel:** <#${e.targetId}>`);

    case AuditLogEvent.MessageDelete: {
      const extra = e.extra as { channel?: { id: string }; count?: number } | null | undefined;
      const n = extra?.count ?? 1;
      return out('messages', 'Message deleted', `**Deleted:** ${n} message${n === 1 ? '' : 's'} by ${user(e.targetId)}${extra?.channel ? ` in <#${extra.channel.id}>` : ''}`);
    }
    case AuditLogEvent.MessageBulkDelete: {
      const n = (e.extra as { count?: number } | null | undefined)?.count ?? 0;
      return out('messages', 'Messages bulk deleted', `**Deleted:** ${n} message${n === 1 ? '' : 's'} in <#${e.targetId}>`);
    }
    default: return null;
  }
}

/** Which categories a server logs (its saved choices, or the defaults). */
export function modLogCategories(saved: Partial<Record<ModLogCategory, boolean | null>> | null | undefined): Record<ModLogCategory, boolean> {
  return Object.fromEntries((Object.keys(MODLOG_CATEGORIES) as ModLogCategory[]).map((k) => [k, saved?.[k] ?? MODLOG_CATEGORIES[k].default])) as Record<ModLogCategory, boolean>;
}

/** Whether OctBot can see the server's audit log (needed for actions made without it). */
export function canViewAuditLog(guild: Guild): boolean {
  return !!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog);
}

/** A new audit log entry: post it to the mod-log channel if the server logs that kind. Never throws. */
export async function onAuditLogEntry(client: Client, entry: AuditEntry, guild: Guild): Promise<void> {
  try {
    if (!client.user) return;
    const d = describeAuditEntry(entry, client.user.id);
    if (!d) return;
    const settings = await getGuildSettings(guild.id);
    const channelId = settings?.modLogChannelId;
    if (!channelId || !modLogCategories(settings?.modLogEvents)[d.category]) return;
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isSendable()) return;
    const e = embed('moderation').setTitle(`${titleIcon('moderation')} ${d.title}`).setDescription(d.lines.join('\n').slice(0, 4000))
      .setFooter({ text: 'From the audit log' }).setTimestamp(entry.createdTimestamp);
    await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
  } catch (err) {
    logError('audit mod log', err);
  }
}
