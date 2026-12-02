import type { Client, Guild } from 'discord.js';
import type { Track } from 'lavalink-client';
import { titleIcon } from '../lib/icons';
import { logError, logInfo } from '../lib/logger';
import { getGuildSettings } from '../models/GuildSettings';
import { matchData } from './resolve';

/**
 * The now-playing song as the bot's voice channel status ("🎵 Title - Artist"), through Discord's
 * voice-status endpoint (PUT /channels/{id}/voice-status; the bot must be in the channel and have Set
 * Voice Channel Status). Never overwrites a status someone else set: Discord sends every voice
 * channel's status (GUILD_CREATE) and each change (VOICE_CHANNEL_STATUS_UPDATE), so we know what's
 * there, and we remember what we set. Cleared when the music stops, only if it's still our text.
 */
export const voiceStatusRules = {
  /** Discord's limit for a voice channel status. */
  maxLength: 500,
  /** "custom": our music icon (an app emoji); "unicode": 🎵. */
  emoji: 'custom' as 'custom' | 'unicode',
} as const;

/** Set Voice Channel Status (not in this discord.js version's flags yet). */
export const SET_VOICE_CHANNEL_STATUS = 1n << 48n;

/** What a status looks like: the icon, then "Title - Artist", cut to Discord's limit. */
export function statusText(song: { title: string; author: string }, emoji = voiceStatusRules.emoji === 'custom' ? titleIcon('music') : '🎵'): string {
  const text = `${emoji} ${song.title} - ${song.author}`.replace(/\s+/g, ' ').trim();
  return text.length <= voiceStatusRules.maxLength ? text : `${text.slice(0, voiceStatusRules.maxLength - 1)}…`;
}

/** Statuses as Discord reports them, and the ones we set (by channel), plus which channel is ours per server. */
export class VoiceStatusBook {
  readonly current = new Map<string, string | null>();
  readonly ours = new Map<string, string>();
  readonly channelOf = new Map<string, string>();

  /** Feeds Discord gateway events (GUILD_CREATE channel statuses, VOICE_CHANNEL_STATUS_UPDATE). */
  onRaw(packet: { t?: string | null; d?: unknown }): void {
    if (packet.t === 'GUILD_CREATE') {
      for (const ch of (packet.d as { channels?: { id: string; status?: string | null }[] }).channels ?? []) {
        if ('status' in ch) this.current.set(ch.id, ch.status || null);
      }
    } else if (packet.t === 'VOICE_CHANNEL_STATUS_UPDATE') {
      const d = packet.d as { id: string; status?: string | null };
      this.current.set(d.id, d.status || null);
      // Someone else replaced our text: it's theirs now
      if (this.ours.has(d.id) && d.status !== this.ours.get(d.id)) this.ours.delete(d.id);
    }
  }

  /**
   * Empty, still the text we set, or a status we set earlier and lost track of (it starts with our
   * icon: after a restart, or a forced disconnect where it couldn't be cleared).
   */
  free(channelId: string): boolean {
    const now = this.current.get(channelId) ?? null;
    return !now || now === this.ours.get(channelId) || looksLikeOurs(now);
  }
}

export const book = new VoiceStatusBook();
const warned = new Set<string>();
const settingsCache = new Map<string, { at: number; on: boolean }>();

export function invalidateVoiceStatusSetting(guildId: string): void {
  settingsCache.delete(guildId);
}

async function enabled(guildId: string): Promise<boolean> {
  const hit = settingsCache.get(guildId);
  if (hit && Date.now() - hit.at < 60_000) return hit.on;
  const on = (await getGuildSettings(guildId))?.music?.voiceStatus !== false;
  settingsCache.set(guildId, { at: Date.now(), on });
  return on;
}

async function put(client: Client, channelId: string, status: string): Promise<void> {
  await client.rest.put(`/channels/${channelId}/voice-status` as `/${string}`, { body: { status } });
}

function hasPermission(guild: Guild, channelId: string): boolean {
  const channel = guild.channels.cache.get(channelId);
  const me = guild.members.me;
  return !!channel && !!me && !!channel.permissionsFor(me)?.has(SET_VOICE_CHANNEL_STATUS);
}

/** A new track started: show it (only if the server allows it, we have the permission and the status is free). */
export async function showNowPlaying(client: Client, guildId: string, channelId: string, track: Track): Promise<void> {
  const song = matchData(track)?.song ?? track.info;
  await showStatus(client, guildId, channelId, statusText(song));
}

/** The status while in TTS mode: our microphone icon, like the song's music icon (🎙️ with "unicode"). */
export function ttsStatusText(emoji = voiceStatusRules.emoji === 'custom' ? titleIcon('tts') : '🎙️'): string {
  return `${emoji} TTS mode`;
}

/** Sets the bot's voice channel status to `text`, with the same rules as the now-playing song. */
export async function showStatus(client: Client, guildId: string, channelId: string, text: string): Promise<void> {
  try {
    const guild = client.guilds.cache.get(guildId);
    if (!guild || !(await enabled(guildId))) return;
    if (!hasPermission(guild, channelId)) {
      if (!warned.has(guildId)) logInfo('voice status', `no Set Voice Channel Status permission in ${guildId}; skipping there`);
      warned.add(guildId);
      return;
    }
    if (!book.free(channelId)) return;
    if (book.ours.get(channelId) === text && book.current.get(channelId) === text) return; // a repeat of the same track
    await put(client, channelId, text);
    book.ours.set(channelId, text);
    book.current.set(channelId, text);
    book.channelOf.set(guildId, channelId);
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 403 || status === 50013) {
      if (!warned.has(guildId)) logInfo('voice status', `Discord refused the voice status in ${guildId} (${status}); skipping there`);
      warned.add(guildId);
    } else {
      logError('voice status', err);
    }
  }
}

/** The music or TTS mode stopped, or the bot left: clear the status, but only if it's still our text. */
export async function clearNowPlaying(client: Client, guildId: string): Promise<void> {
  const channelId = book.channelOf.get(guildId);
  if (!channelId) return;
  book.channelOf.delete(guildId);
  const ours = book.ours.get(channelId);
  book.ours.delete(channelId);
  if (!ours || book.current.get(channelId) !== ours) return;
  try {
    await put(client, channelId, '');
    book.current.set(channelId, null);
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status !== 403 && status !== 50013) logError('voice status clear', err);
  }
}

/**
 * Our icon at the start of a status: how a status we set before a restart or a forced disconnect is
 * recognised. Our music or TTS icon (by emoji name, so a re-uploaded icon still counts), or the
 * fallbacks 🎵 / 🎙️. A status starting with anything else is someone else's and is never touched.
 */
export function looksLikeOurs(status: string | null | undefined): boolean {
  if (!status) return false;
  return status.startsWith(`${titleIcon('music')} `) || /^<a?:oi_(music|tts)_\w+:\d+> /.test(status) || status.startsWith('🎵 ') || status.startsWith('🎙️ ');
}

/**
 * After a restart we no longer remember what we set: the bot sits in a channel without a player
 * (sweepVoice), so clear that channel's status if it starts with our icon. Done before leaving.
 */
export async function clearLeftover(client: Client, channelId: string): Promise<void> {
  if (!looksLikeOurs(book.current.get(channelId))) return;
  try {
    await put(client, channelId, '');
    book.current.set(channelId, null);
  } catch {
    // Best effort: the channel's own status rules take over
  }
}

