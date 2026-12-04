import { ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder, type InteractionReplyOptions } from 'discord.js';
import type { Track } from 'lavalink-client';
import { env } from '../config/env';
import { BRAND } from '../content/icons';
import { makeId } from '../lib/customId';
import { icon, titleIcon } from '../lib/icons';
import { btn, NAV, row } from '../ui/kit';
import { lyricText, pageLyrics, type LyricsResult, type SongMeta } from './lyrics';
import { escapeTitle } from './panel';
import { matchData } from './resolve';

/** The song a track stands for: the Spotify song it was matched from, else the track itself. */
export function songOfTrack(track: Track): SongMeta & { artwork: string | null } {
  const s = matchData(track)?.song;
  const album = (track.pluginInfo as { albumName?: string } | undefined)?.albumName ?? null;
  return { title: s?.title ?? track.info.title, author: s?.author ?? track.info.author, duration: s?.duration ?? track.info.duration ?? 0, album, artwork: track.info.artworkUrl ?? null };
}

/** A lyrics reply being paged (Back/Next), kept 30 minutes. */
interface Open { owner: string; title: string; artist: string; artwork: string | null; pages: string[]; dashboard: string | null; expires: number }
const open = new Map<string, Open>();

/** The reply for a lookup's result, or the message to show instead (no match, instrumental, off). */
export function lyricsReply(result: LyricsResult, song: { title: string; author: string; artwork: string | null }, o: { owner: string; guildId: string | null; playingHere: boolean }): InteractionReplyOptions | string {
  if (result.kind === 'error') return "Couldn't reach the lyrics service right now. Try again in a minute.";
  if (result.kind === 'none') return `Couldn't find lyrics for **${escapeTitle(song.title)}** by ${escapeTitle(song.author)}.`;
  const l = result.lyrics;
  if (l.instrumental) return `**${escapeTitle(l.trackName)}** by ${escapeTitle(l.artistName)}: this one's instrumental.`;
  const now = Date.now();
  for (const [k, v] of open) if (v.expires < now) open.delete(k);
  const key = Math.random().toString(36).slice(2, 10);
  const dashboard = o.playingHere && o.guildId ? `${env.SITE_URL.replace(/\/$/, '')}/dashboard/${o.guildId}#music` : null;
  open.set(key, { owner: o.owner, title: l.trackName, artist: l.artistName, artwork: song.artwork, pages: pageLyrics(lyricText(l)), dashboard, expires: now + 30 * 60_000 });
  return lyricsPage(key, 0)!;
}

/** One page of an open lyrics reply (null when it expired). */
export function lyricsPage(key: string, page: number): InteractionReplyOptions | null {
  const o = open.get(key);
  if (!o) return null;
  const p = Math.max(0, Math.min(page, o.pages.length - 1));
  const heading = new TextDisplayBuilder().setContent(`-# ${titleIcon('music')} Lyrics\n### ${escapeTitle(o.title)} · ${escapeTitle(o.artist)}`);
  const container = new ContainerBuilder().setAccentColor(BRAND);
  if (o.artwork) container.addSectionComponents(new SectionBuilder().addTextDisplayComponents(heading).setThumbnailAccessory(new ThumbnailBuilder().setURL(o.artwork).setDescription(o.title.slice(0, 1024))));
  else container.addTextDisplayComponents(heading);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(o.pages[p]!));
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Lyrics from LRCLIB${o.pages.length > 1 ? ` · page ${p + 1} of ${o.pages.length}` : ''}`));
  const buttons: ButtonBuilder[] = [];
  if (o.pages.length > 1) {
    buttons.push(btn(makeId('ly', o.owner, 'pg', key, p - 1), 'Back', NAV, { disabled: p === 0 }), btn(makeId('ly', o.owner, 'pg', key, p + 1), 'Next', NAV, { disabled: p >= o.pages.length - 1 }));
  }
  if (o.dashboard) buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Live lyrics on the dashboard').setURL(o.dashboard));
  if (buttons.length) container.addActionRowComponents(row(...buttons));
  return { components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
}

/** A plain only-you notice (no match, instrumental, nothing playing…). */
export const lyricsNotice = (text: string): InteractionReplyOptions => ({
  components: [new ContainerBuilder().setAccentColor(BRAND).addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${titleIcon('music')} Lyrics\n${icon('info')} ${text}`))],
  flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  allowedMentions: { parse: [] },
});
