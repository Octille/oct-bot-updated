import { PermissionFlagsBits, type Client, type Guild, type GuildMember } from 'discord.js';
import type { Player, Track } from 'lavalink-client';
import { UserError } from '../lib/errors';
import { exitTts } from '../tts/mode';
import { modeOf } from '../tts/state';
import { lavalink, leaveCheck, nodeReady, noteMusicChannel, startPlayer, voiceCheck } from './manager';
import { MUSIC_DOWN } from './play';

/**
 * /play's checks before anything is searched or played: music is up, the member is in the right
 * voice channel, OctBot may connect and speak there, and switching out of TTS mode follows the
 * /leave rule. Shared by /play and the "pick a version" buttons (components/musicPick.ts).
 */
export function musicPreflight(client: Client, member: GuildMember, guild: Guild): { fromTts: boolean } {
  const manager = lavalink();
  if (!manager || !nodeReady()) throw new UserError(MUSIC_DOWN);
  const current = manager.getPlayer(guild.id);
  const problem = voiceCheck(member, current);
  if (problem) throw new UserError(problem);
  if (current && modeOf(current) === 'karaoke') throw new UserError('Karaoke is on: sign up with **Sign up** on the karaoke panel, or end karaoke first.');
  const fromTts = !!current?.connected && modeOf(current) === 'tts';
  if (fromTts) {
    const blocked = leaveCheck(client, member, current!, 'switch me to music');
    if (blocked) throw new UserError(blocked);
  }
  const channel = member.voice.channel!;
  const me = guild.members.me;
  const perms = me ? channel.permissionsFor(me) : null;
  if (!perms?.has(PermissionFlagsBits.Connect) || !perms.has(PermissionFlagsBits.Speak)) throw new UserError(`I need permission to connect and speak in <#${channel.id}>.`);
  return { fromTts };
}

/** The server's player, created in the member's channel if there's none (after musicPreflight). */
export function playerFor(member: GuildMember, guild: Guild, textChannelId: string): { player: Player; created: boolean } {
  const manager = lavalink()!;
  const existing = manager.getPlayer(guild.id);
  if (existing) return { player: existing, created: false };
  return { player: startPlayer(manager, guild.id, member.voice.channel!.id, textChannelId, member.id), created: true };
}

/** Found something to play: TTS mode ends now (so a failed search leaves TTS running). */
export async function leaveTtsFor(client: Client, player: Player, userId: string, fromTts: boolean): Promise<void> {
  if (fromTts && modeOf(player) === 'tts') {
    await exitTts(client, player, 'Switched to music.');
    player.setData('startedBy', userId);
  }
}

/* ── "Pick a version" choices (when the original isn't found) ─────────────────────────── */

/** `next`: the picked version goes to the front of the queue (/music playnext). */
export interface PendingChoice { owner: string; guildId: string; songLabel: string; choices: { track: Track; label: string }[]; next?: boolean; expires: number }
const pending = new Map<string, PendingChoice>();
const CHOICE_MS = 10 * 60_000;

/** Keeps the offered versions for 10 minutes; returns the key the buttons carry. */
export function rememberChoices(c: Omit<PendingChoice, 'expires'>, now = Date.now()): string {
  for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
  const key = Math.random().toString(36).slice(2, 10);
  pending.set(key, { ...c, expires: now + CHOICE_MS });
  return key;
}

export function takeChoice(key: string, now = Date.now()): PendingChoice | null {
  const c = pending.get(key);
  if (!c || c.expires < now) return null;
  return c;
}

/* ── Where the now-playing panel can go ──────────────────────────────────────────────── */

/** What the panel needs in a channel (the same as the dashboard's "can't post" check). */
export const PANEL_PERMISSIONS = [['View Channel', PermissionFlagsBits.ViewChannel], ['Send Messages', PermissionFlagsBits.SendMessages], ['Embed Links', PermissionFlagsBits.EmbedLinks]] as const;

/** The panel permissions OctBot lacks (null permissions: unknown, treated as none missing). */
export function missingPanelPermissions(has: { has(bit: bigint): boolean } | null | undefined): string[] {
  return has ? PANEL_PERMISSIONS.filter(([, bit]) => !has.has(bit)).map(([name]) => name) : [];
}

export interface PanelPlan { where: 'text' | 'voice' | 'none'; missingText: string[]; missingVoice: string[] }

/** The /play channel if OctBot can post there, else the voice channel's chat, else nowhere. */
export function panelPlan(textMissing: string[], voiceMissing: string[]): PanelPlan {
  return { where: !textMissing.length ? 'text' : !voiceMissing.length ? 'voice' : 'none', missingText: textMissing, missingVoice: voiceMissing };
}

const list = (perms: string[]) => perms.map((p) => `**${p}**`).join(', ').replace(/, ([^,]*)$/, ' and $1');

/** The /play reply's note when the panel can't go in the /play channel (null when it can). */
export function panelNotice(plan: PanelPlan, textChannelId: string, voiceChannelId: string): string | null {
  if (plan.where === 'text') return null;
  if (plan.where === 'voice') {
    return `I can't post the player in <#${textChannelId}> (missing ${list(plan.missingText)}), so it's in <#${voiceChannelId}>'s chat. Ask an admin to give OctBot ${list(plan.missingText)} there.`;
  }
  return `I couldn't post the player anywhere: OctBot needs ${list(plan.missingText)} in <#${textChannelId}>, or ${list(plan.missingVoice)} in <#${voiceChannelId}>'s chat. The music still plays; use \`/music\` to control it.`;
}

/**
 * Before playing: can the panel go in the channel the command was used in? If not, point the player
 * at the voice channel's chat (when OctBot may post there). Returns the note for the private reply,
 * or null when all is well. Also remembers the channel for the dashboard's setup check.
 */
export function placePanel(player: Player, guild: Guild, member: GuildMember, channelId: string, here: { has(bit: bigint): boolean } | null): string | null {
  noteMusicChannel(guild.id, channelId);
  // An existing player keeps posting where its music started; only this channel's panel is decided here
  if (player.textChannelId !== channelId) return null;
  const voice = member.voice.channel;
  const me = guild.members.me;
  if (!voice || !me) return null;
  const plan = panelPlan(missingPanelPermissions(here), missingPanelPermissions(voice.permissionsFor(me)));
  if (plan.where === 'voice') player.textChannelId = voice.id;
  return panelNotice(plan, channelId, voice.id);
}
