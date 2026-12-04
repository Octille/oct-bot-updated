import { skipVotes } from './voteSkip';
import { cachedMusicOptions } from './musicSettings';
import type { Player, Track } from 'lavalink-client';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
  escapeMarkdown,
  type MessageActionRowComponentBuilder,
} from 'discord.js';
import { BRAND, type IconKey } from '../content/icons';
import { musicRules } from '../content/music';
import { ANYONE, makeId } from '../lib/customId';
import { lyricsEnabled } from './lyrics';
import { bar } from '../lib/format';
import { buttonIcon, greyButtonIcon, hasIcon, icon, titleIcon } from '../lib/icons';
import { hasHistory } from './history';

/** A title safe inside **bold** and [link](…) markdown. */
export function escapeTitle(title: string): string {
  return escapeMarkdown(title).replace(/[[\]]/g, '').slice(0, 200);
}

/**
 * The link players see for a track: never a YouTube URL (YouTube works behind the scenes). A song
 * matched from Spotify links to its Spotify page; other YouTube tracks get no link.
 */
export function trackLink(track: Track): string | null {
  const link = (track.userData as { match?: { link?: string } } | undefined)?.match?.link;
  if (link) return link;
  return track.info.sourceName === 'youtube' ? null : track.info.uri ?? null;
}

/** What the Save button sends: "Title · Artist" and the link players see (no link for YouTube-only tracks). */
export function savedSong(track: Track): string {
  const song = (track.userData as { match?: { song?: { title: string; author: string } } } | undefined)?.match?.song ?? track.info;
  const link = trackLink(track);
  return `🎵 **${escapeTitle(song.title)}** · ${escapeTitle(song.author)}${link ? `\n${link}` : ''}`;
}

/** The service a link opens in, for the Save card's button. */
export function linkService(link: string): string {
  const host = (() => {
    try {
      return new URL(link).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  })();
  if (host.endsWith('spotify.com')) return 'Spotify';
  if (host.endsWith('soundcloud.com')) return 'SoundCloud';
  if (host.endsWith('apple.com')) return 'Apple Music';
  if (host.endsWith('bandcamp.com')) return 'Bandcamp';
  if (host.endsWith('deezer.com')) return 'Deezer';
  return 'your browser';
}

/**
 * The Save button's card (DMs, or only-you when they're closed): artwork, the song (its original title
 * and artist for matched songs), length, the server it was saved from, and a button to open it.
 * `note`: a line under it ("Your DMs are closed…").
 */
export function savedSongCard(track: Track, serverName: string, note?: string): PanelPayload {
  const song = (track.userData as { match?: { song?: { title: string; author: string } } } | undefined)?.match?.song ?? track.info;
  const link = trackLink(track);
  const head = text([
    `-# ${titleIcon('music')} Saved song`,
    `### ${escapeTitle(song.title)}`,
    escapeTitle(song.author),
    `-# ${track.info.isStream ? 'Live' : formatTime(track.info.duration ?? 0)} · from **${escapeTitle(serverName)}**`,
  ].join('\n'));
  const container = new ContainerBuilder().setAccentColor(BRAND);
  const art = track.info.artworkUrl;
  if (art) container.addSectionComponents(new SectionBuilder().addTextDisplayComponents(head).setThumbnailAccessory(new ThumbnailBuilder().setURL(art).setDescription(song.title.slice(0, 1024))));
  else container.addTextDisplayComponents(head);
  if (link) container.addActionRowComponents(actionRow(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(`Open in ${linkService(link)}`).setURL(link)));
  if (note) container.addTextDisplayComponents(text(`-# ${note}`));
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

/** The title as a link when there's one to show (see trackLink), else plain. */
export function linkedTitle(track: Track): string {
  const link = trackLink(track);
  return link ? `[${escapeTitle(track.info.title)}](${link})` : escapeTitle(track.info.title);
}

export function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'live';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Like formatTime, but 0 is "0:00" (the start of the progress line). */
function clock(ms: number): string {
  return ms > 0 ? formatTime(ms) : '0:00';
}

/** A Components V2 message (container only: no content or embeds). Mentions in it never ping. */
export interface PanelPayload {
  components: ContainerBuilder[];
  flags: MessageFlags.IsComponentsV2;
  allowedMentions: { parse: [] };
}

/** What the panel shows, captured from the player (kept after the player is gone, for the ended view). */
export interface PanelState {
  guildId: string;
  paused: boolean;
  repeatMode: 'off' | 'track' | 'queue';
  volume: number;
  upNext: number;
  position: number;
  voiceChannelId: string | null;
  /** Vote skip in progress for this song (music/voteSkip.ts). */
  skipVotes?: { votes: number; needed: number } | null;
  /** Autoplay is on for this server (music/autoplay.ts). */
  autoplay?: boolean;
}

export function panelState(player: Player): PanelState {
  return {
    guildId: player.guildId,
    paused: player.paused,
    repeatMode: player.repeatMode,
    volume: player.volume,
    upNext: player.queue.tracks.length,
    position: player.position,
    voiceChannelId: player.voiceChannelId ?? null,
    skipVotes: skipVotes(player.guildId, player.queue.current?.encoded),
    autoplay: cachedMusicOptions(player.guildId).autoplay,
  };
}

export type BarPiece = 'bar_lf' | 'bar_f' | 'bar_k' | 'bar_ks' | 'bar_ke' | 'bar_e' | 'bar_re';

/** Progress bar pieces: filled cells, the knob, then empty cells, with rounded caps at both ends. */
export function progressBar(position: number, duration: number, segments: number = musicRules.barSegments): BarPiece[] {
  const frac = duration > 0 && Number.isFinite(position) ? Math.min(1, Math.max(0, position / duration)) : 0;
  const knob = Math.round(frac * (segments - 1));
  return Array.from({ length: segments }, (_, i): BarPiece => {
    if (i < knob) return i === 0 ? 'bar_lf' : 'bar_f';
    if (i > knob) return i === segments - 1 ? 'bar_re' : 'bar_e';
    return knob === 0 ? 'bar_ks' : knob === segments - 1 ? 'bar_ke' : 'bar_k';
  });
}

/** The bar as emojis, or the plain ▰▱ bar when the pieces aren't uploaded (they only look right together). */
export function renderBar(position: number, duration: number): string {
  const pieces = progressBar(position, duration);
  if (!pieces.every((p) => hasIcon(p))) return bar(position, duration, musicRules.barSegments);
  return pieces.map((p) => icon(p)).join('');
}

/** Icon-only button. Grey buttons get grey icons, blue ones white. */
function iconButton(customId: string, key: IconKey, style: ButtonStyle = ButtonStyle.Secondary, disabled = false): ButtonBuilder {
  return new ButtonBuilder().setCustomId(customId).setStyle(style).setDisabled(disabled)
    .setEmoji(style === ButtonStyle.Secondary ? greyButtonIcon(key) : buttonIcon(key));
}

function labelButton(customId: string, key: IconKey | null, label: string, style: ButtonStyle = ButtonStyle.Secondary): ButtonBuilder {
  const b = new ButtonBuilder().setCustomId(customId).setStyle(style).setLabel(label);
  if (key) b.setEmoji(style === ButtonStyle.Secondary ? greyButtonIcon(key) : buttonIcon(key));
  return b;
}

const actionRow = (...buttons: ButtonBuilder[]) => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(buttons);
const text = (content: string) => new TextDisplayBuilder().setContent(content);

/** Loop button: repeat (grey) off, repeat-once (blue) track, repeat (blue) queue. */
const LOOP: Record<PanelState['repeatMode'], { key: IconKey; style: ButtonStyle }> = {
  off: { key: 'mp_loop', style: ButtonStyle.Secondary },
  track: { key: 'mp_loop1', style: ButtonStyle.Primary },
  queue: { key: 'mp_loop', style: ButtonStyle.Primary },
};

/**
 * Now-playing panel (Components V2) with persistent controls (`mp:*:<action>`); anyone in the voice
 * channel can use them. With `ended`, the buttons are gone and the note replaces the progress line.
 */
/** `buttons: false`: the same card without the transport buttons (/music nowplaying, only for you). */
export function nowPlayingPanel(state: PanelState, track: Track, ended?: string, opts: { buttons?: boolean } = {}): PanelPayload {
  const info = track.info;
  const requester = (track.requester as { id?: string } | undefined)?.id;
  const container = new ContainerBuilder().setAccentColor(BRAND);

  const heading = [
    text(`-# ${titleIcon('music')} ${ended ? 'Played' : 'Music mode · Now playing'}`),
    text(`### ${linkedTitle(track)}\n${escapeTitle(info.author)}`),
  ];
  if (info.artworkUrl) {
    container.addSectionComponents(new SectionBuilder().addTextDisplayComponents(heading)
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(info.artworkUrl).setDescription(info.title.slice(0, 1024))));
  } else {
    container.addTextDisplayComponents(heading);
  }

  const details = [
    requester ? `Added by <@${requester}>` : null,
    state.voiceChannelId ? `in <#${state.voiceChannelId}>` : null,
  ].filter(Boolean).join(' ');
  const status = [details || null, `${state.upNext} up next`, `volume ${state.volume}%`, state.autoplay ? 'autoplay' : null].filter(Boolean).join(' · ');
  container.addTextDisplayComponents(text(`-# ${status}`));

  if (ended) {
    container.addTextDisplayComponents(text(`-# ${ended}`));
    return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
  }

  // Time and bar in one text block: a block of emojis alone would show them jumbo-sized
  const time = `\`${clock(state.position)} / ${formatTime(info.duration)}\``;
  const progress = `\n${renderBar(state.position, info.duration)}`;
  container.addTextDisplayComponents(text(`${time}${state.paused ? ' · **Paused**' : ''}${progress}`));
  if (opts.buttons === false) return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };

  const id = (action: string) => makeId('mp', ANYONE, action);
  const loop = LOOP[state.repeatMode];
  // Back restarts the song once it's a few seconds in (no history needed); otherwise it needs a previous track
  const canRestart = info.isSeekable !== false && state.position > musicRules.backRestartMs;
  container.addActionRowComponents(actionRow(
    iconButton(id('back'), 'mp_back', ButtonStyle.Secondary, !canRestart && !hasHistory(state.guildId)),
    iconButton(id('pause'), state.paused ? 'mp_play' : 'mp_pause', ButtonStyle.Primary),
    // During a vote skip it says how far along it is: "Skip (2/3)"
    state.skipVotes ? labelButton(id('skip'), 'mp_next', `Skip (${state.skipVotes.votes}/${state.skipVotes.needed})`) : iconButton(id('skip'), 'mp_next'),
    iconButton(id('loop'), loop.key, loop.style),
    iconButton(id('controls'), 'mp_controls'),
  ));
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

/**
 * The queue as a card (/music queue and the Controls' Queue button, only for you): what's playing with
 * its artwork, a page of up next, the total length, and Prev / Next / Shuffle / Clear (`mp:*:qp:<page>`,
 * `mp:*:qs:<page>`, `mp:*:qc`: the panel's rules apply, components/music.ts).
 */
export function queueCard(player: Player, page: number, perPage: number = musicRules.queuePerPage): PanelPayload {
  const tracks = player.queue.tracks;
  const pages = Math.max(1, Math.ceil(tracks.length / perPage));
  const p = Math.min(pages - 1, Math.max(0, page));
  const now = player.queue.current;
  const total = tracks.reduce((n, t) => n + (t.info?.isStream ? 0 : t.info?.duration ?? 0), 0);
  const container = new ContainerBuilder().setAccentColor(BRAND);

  const head = text([
    `-# ${titleIcon('music')} Queue`,
    now ? `### ${linkedTitle(now as Track)}\n${escapeTitle(now.info.author)} · \`${clock(player.position)} / ${formatTime(now.info.duration ?? 0)}\`${player.paused ? ' · **Paused**' : ''}` : '### Nothing playing',
  ].join('\n'));
  if (now?.info.artworkUrl) container.addSectionComponents(new SectionBuilder().addTextDisplayComponents(head).setThumbnailAccessory(new ThumbnailBuilder().setURL(now.info.artworkUrl).setDescription(now.info.title.slice(0, 1024))));
  else container.addTextDisplayComponents(head);
  container.addSeparatorComponents(new SeparatorBuilder());

  const shown = tracks.slice(p * perPage, (p + 1) * perPage);
  // Numbers padded on the right to the page's widest ("1 ", "10"), so the titles line up
  const width = String(p * perPage + shown.length).length;
  const lines = shown
    .map((t, i) => `\`${String(p * perPage + i + 1).padEnd(width, ' ')}\` ${escapeTitle(t.info?.title ?? 'Unknown')} · ${escapeTitle(t.info?.author ?? '')} · ${formatTime(t.info?.duration ?? 0)}`);
  container.addTextDisplayComponents(text(lines.length ? `**Up next**\n${lines.join('\n')}` : '-# Nothing up next. Add songs with `/play` or `/music playnext`.'));
  if (tracks.length) container.addTextDisplayComponents(text(`-# ${tracks.length} song${tracks.length === 1 ? '' : 's'} · ${formatTime(total)}${pages > 1 ? ` · page ${p + 1} of ${pages}` : ''}${player.repeatMode !== 'off' ? ` · looping the ${player.repeatMode}` : ''}`));

  const id = (...args: (string | number)[]) => makeId('mp', ANYONE, ...args);
  const buttons = [
    ...(pages > 1 ? [labelButton(id('qp', Math.max(0, p - 1)), null, 'Prev'), labelButton(id('qp', Math.min(pages - 1, p + 1)), null, 'Next')] : []),
    ...(tracks.length > 1 ? [labelButton(id('qs', p), 'mp_shuffle', 'Shuffle')] : []),
    ...(tracks.length ? [labelButton(id('qc'), null, 'Clear', ButtonStyle.Danger)] : []),
  ];
  if (pages > 1) {
    buttons[0]!.setDisabled(p === 0);
    buttons[1]!.setDisabled(p >= pages - 1);
  }
  if (buttons.length) container.addActionRowComponents(actionRow(...buttons));
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

/** Private full controls (opened from the panel's Controls button): `mp:*:c:<action>`. */
export function controlsView(state: PanelState, track: Track): PanelPayload {
  const id = (action: string) => makeId('mp', ANYONE, 'c', action);
  const loop = state.repeatMode === 'off' ? 'off' : `the ${state.repeatMode}`;
  const container = new ContainerBuilder().setAccentColor(BRAND)
    .addTextDisplayComponents(text([
      `### ${titleIcon('mp_controls')} Controls`,
      `**${escapeTitle(track.info.title)}**`,
      `-# Volume ${state.volume}% · ${state.upNext} up next · looping ${loop}${state.paused ? ' · paused' : ''}`,
    ].join('\n')))
    .addActionRowComponents(
      actionRow(
        labelButton(id('voldown'), 'mp_voldown', '−10'),
        labelButton(id('volup'), 'mp_volup', '+10'),
        labelButton(id('shuffle'), 'mp_shuffle', 'Shuffle'),
      ),
      actionRow(
        labelButton(id('queue'), 'mp_queue', 'Queue'),
        labelButton(id('seek'), null, 'Seek'),
        // The song's lyrics in a new only-you reply (components/lyrics.ts)
        ...(lyricsEnabled() ? [labelButton(makeId('ly', ANYONE, 'np'), null, 'Lyrics')] : []),
        // The song in your DMs (components/music.ts)
        labelButton(id('save'), null, 'Save'),
        labelButton(id('stop'), 'mp_stop', 'Stop', ButtonStyle.Danger),
      ),
    );
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

