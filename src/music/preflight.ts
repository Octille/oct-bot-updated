import { PermissionFlagsBits, type Client, type Guild, type GuildMember } from 'discord.js';
import type { Player, Track } from 'lavalink-client';
import { UserError } from '../lib/errors';
import { exitTts } from '../tts/mode';
import { modeOf } from '../tts/state';
import { lavalink, leaveCheck, nodeReady, startPlayer, voiceCheck } from './manager';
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

export interface PendingChoice { owner: string; guildId: string; songLabel: string; choices: { track: Track; label: string }[]; expires: number }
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
