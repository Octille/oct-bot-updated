import type { Guild } from 'discord.js';
import type { Settings } from '../ui/settings';
import { canViewAuditLog } from './auditLog';
import { postingWarning } from './guildSettings';
import { rewardBlocker } from './roles';
import { recentMusicChannels } from '../music/manager';

/**
 * The dashboard's setup checklist (Overview) and the server picker's status line, from one place.
 * `todo`: a feature that simply isn't set up (neutral). `problem`: something set up that can't work
 * (a channel OctBot can't post in, a reward role it won't give, the audit log missing while the mod
 * log is on). Items only appear when they apply.
 */
export interface SetupItem {
  id: string;
  label: string;
  state: 'ok' | 'todo' | 'problem';
  /** For problems: what's wrong, in a line. */
  detail?: string;
  /** The dashboard section that fixes it. */
  section: 'levels' | 'events' | 'moderation' | 'music';
}

const channelName = (guild: Guild, id: string) => `#${guild.channels.cache.get(id)?.name ?? 'a deleted channel'}`;

/** Reward roles OctBot won't hand out (dangerous, managed, above its role…), with why. */
export function blockedRewards(guild: Guild, rewards: readonly { level: number; roleId: string }[]): Map<string, string> {
  const me = guild.members.me;
  const out = new Map<string, string>();
  for (const r of rewards) {
    const role = guild.roles.cache.get(r.roleId);
    if (!role) {
      out.set(r.roleId, 'This role was deleted.');
      continue;
    }
    const why = me ? rewardBlocker(role, guild, me) : null;
    if (why) out.set(r.roleId, `OctBot won't give this: ${why.replace(/^.*?can't be a reward role: /, '').replace(/\.$/, '')}.`);
  }
  return out;
}

export function setupChecks(guild: Guild, s: Settings): SetupItem[] {
  const items: SetupItem[] = [];
  const cantPost = (id: string | null | undefined) => (id ? postingWarning(guild, [id]) : undefined);

  // Mod log, and the audit log it reads (only matters while the mod log is on)
  const modLog = s.modLogChannelId;
  if (!modLog) items.push({ id: 'modlog', label: 'Mod log', state: 'todo', section: 'moderation' });
  else if (cantPost(modLog)) items.push({ id: 'modlog', label: 'Mod log', state: 'problem', detail: `OctBot can't post in ${channelName(guild, modLog)}.`, section: 'moderation' });
  else items.push({ id: 'modlog', label: 'Mod log', state: 'ok', section: 'moderation' });
  if (modLog) {
    items.push(canViewAuditLog(guild)
      ? { id: 'auditlog', label: 'Audit log access', state: 'ok', section: 'moderation' }
      : { id: 'auditlog', label: 'Audit log access', state: 'problem', detail: 'OctBot needs View Audit Log, or only actions made with OctBot are logged.', section: 'moderation' });
  }

  // Music: channels it was started from this week where OctBot can't post the player (music/preflight.ts)
  for (const id of recentMusicChannels(guild.id)) {
    if (cantPost(id)) items.push({ id: `music-channel-${id}`, label: 'Music player channel', state: 'problem', detail: `OctBot can't post the music player in ${channelName(guild, id)} (music was started there this week). Give it View Channel, Send Messages and Embed Links there.`, section: 'music' });
  }

  // Level-ups in a set channel
  const l = s.levels;
  if (l?.announce === 'channel') {
    if (!l.channelId) items.push({ id: 'levelups', label: 'Level-up channel', state: 'problem', detail: 'Level-ups go to "a set channel", but none is picked.', section: 'levels' });
    else if (cantPost(l.channelId)) items.push({ id: 'levelups', label: 'Level-up channel', state: 'problem', detail: `OctBot can't post in ${channelName(guild, l.channelId)}.`, section: 'levels' });
    else items.push({ id: 'levelups', label: 'Level-up channel', state: 'ok', section: 'levels' });
  }

  // Reward roles
  const rewards = l?.rewards ?? [];
  const blocked = blockedRewards(guild, rewards);
  if (!rewards.length) items.push({ id: 'rewards', label: 'Reward roles', state: 'todo', section: 'levels' });
  else if (blocked.size) items.push({ id: 'rewards', label: 'Reward roles', state: 'problem', detail: `${blocked.size} reward role${blocked.size === 1 ? '' : 's'} OctBot won't give.`, section: 'levels' });
  else items.push({ id: 'rewards', label: 'Reward roles', state: 'ok', section: 'levels' });

  // Drops
  const dropCh = s.drops?.channelIds ?? [];
  if (!s.drops?.enabled || !dropCh.length) items.push({ id: 'drops', label: 'Chat drops', state: 'todo', section: 'events' });
  else if (postingWarning(guild, dropCh)) items.push({ id: 'drops', label: 'Chat drops', state: 'problem', detail: 'OctBot can\'t post in one of the drop channels.', section: 'events' });
  else items.push({ id: 'drops', label: 'Chat drops', state: 'ok', section: 'events' });

  // Weekly events
  const ev = s.events?.channelId;
  if (!ev) items.push({ id: 'events', label: 'Weekly events', state: 'todo', section: 'events' });
  else if (cantPost(ev)) items.push({ id: 'events', label: 'Weekly events', state: 'problem', detail: `OctBot can't post in ${channelName(guild, ev)}.`, section: 'events' });
  else items.push({ id: 'events', label: 'Weekly events', state: 'ok', section: 'events' });

  // The song in the voice channel status (a preference: neutral when off)
  items.push({ id: 'voicestatus', label: 'Song in the voice channel status', state: s.music?.voiceStatus === false ? 'todo' : 'ok', section: 'music' });
  return items;
}

/**
 * For the server picker's status line: the counts, and which items (the website words them). The
 * music-player channels (one item per channel) are folded into one 'music-channel'.
 */
export function setupCounts(items: SetupItem[]): { problems: number; toSetUp: number; problemIds: string[]; todoIds: string[] } {
  const ids = (state: SetupItem['state']) => [...new Set(items.filter((i) => i.state === state).map((i) => (i.id.startsWith('music-channel-') ? 'music-channel' : i.id)))];
  const problemIds = ids('problem');
  const todoIds = ids('todo');
  return { problems: problemIds.length, toSetUp: todoIds.length, problemIds, todoIds };
}
