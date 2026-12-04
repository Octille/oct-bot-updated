import { ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SectionBuilder, SeparatorBuilder, TextDisplayBuilder, ThumbnailBuilder } from 'discord.js';
import { env } from '../config/env';
import { BRAND } from '../content/icons';
import { ANYONE, makeId } from '../lib/customId';
import { titleIcon } from '../lib/icons';
import { btn, DANGER, MAIN, NAV, row, SUGGESTED } from '../ui/kit';
import { karaokeRules, scoreboard, type Session } from './karaoke';
import { escapeTitle, type PanelPayload } from './panel';

/**
 * The karaoke panel (public, one per session), built from the session state (music/karaoke.ts):
 * lobby (line and scoreboard), singing (singer, song, lyric lines), voting (vote buttons). The final
 * scoreboard is its own message (finalBoard).
 */

const text = (s: string) => new TextDisplayBuilder().setContent(s);
const id = (...args: string[]) => makeId('ko', ANYONE, ...args);

/** Lyric lines while singing: the current one bold, the next two after it. */
export function lyricLines(s: Pick<Session, 'lyrics' | 'lyricsOff' | 'current'>, line: number): string {
  if (s.lyricsOff) return '-# Lyrics are off right now.';
  if (!s.lyrics?.length) return '-# No synced lyrics for this song. Sing it from memory!';
  const show = (i: number) => (s.lyrics![i]?.text || '♪').replace(/[*_~`|>]/g, '\\$&');
  if (line < 0) return `-# Get ready…\n${show(0)}\n${show(1)}`;
  return [`**${show(line)}**`, ...[line + 1, line + 2].filter((i) => i < s.lyrics!.length).map(show)].join('\n');
}

function lineList(s: Session): string {
  if (!s.line.length) return '-# Nobody in line yet. Press **Sign up** to pick a song.';
  const shown = s.line.slice(0, 8).map((e, i) => `${i + 1}. **${escapeTitle(e.name)}** · ${escapeTitle(e.song.title)}`);
  return `**Up next**\n${shown.join('\n')}${s.line.length > 8 ? `\n-# …and ${s.line.length - 8} more` : ''}`;
}

function board(s: Session, max = 5): string | null {
  const b = scoreboard(s).slice(0, max);
  if (!b.length) return null;
  const medal = ['🥇', '🥈', '🥉'];
  return `**Scoreboard**\n${b.map((x, i) => `${medal[i] ?? `${i + 1}.`} ${escapeTitle(x.name)} · **${x.points}** pts (${x.songs} song${x.songs === 1 ? '' : 's'})`).join('\n')}`;
}

/** The panel for the session's current phase. `line`: the lyric line to show while singing. */
export function karaokePanel(s: Session, opts: { line?: number; paused?: boolean } = {}): PanelPayload {
  const c = new ContainerBuilder().setAccentColor(BRAND);
  const vocals = s.vocals === 'reduced' ? 'vocals reduced' : 'original vocals';
  const header = `-# ${titleIcon('karaoke')} Karaoke · ${vocals} · ${s.line.length}/${karaokeRules.maxSingers} in line`;

  if (s.phase === 'singing' && s.current) {
    const e = s.current;
    const head = text(`${header}\n### ${escapeTitle(e.song.title)}\n${escapeTitle(e.song.author)} · sung by <@${e.userId}>${e.backing ? ' · backing track' : ''}${opts.paused ? ' · **Paused**' : ''}`);
    if (e.song.artwork) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(head).setThumbnailAccessory(new ThumbnailBuilder().setURL(e.song.artwork).setDescription(e.song.title.slice(0, 1024))));
    else c.addTextDisplayComponents(head);
    c.addTextDisplayComponents(text(lyricLines(s, opts.line ?? -1)));
  } else if (s.phase === 'voting' && s.vote) {
    c.addTextDisplayComponents(text(`${header}\n### How was that?\n<@${s.vote.singer.userId}> sang **${escapeTitle(s.vote.singer.song.title)}**. Vote within ${karaokeRules.voteMs / 1000} seconds (one vote each, not for yourself).`));
    c.addActionRowComponents(row(
      btn(id('vote', 'fire'), '3', NAV, { emoji: '🔥' }),
      btn(id('vote', 'clap'), '2', NAV, { emoji: '👏' }),
      btn(id('vote', 'grimace'), '1', NAV, { emoji: '😬' }),
    ));
  } else {
    const last = s.last ? `\n<@${s.last.singer.userId}> got **${s.last.points}** point${s.last.points === 1 ? '' : 's'} from ${s.last.votes} vote${s.last.votes === 1 ? '' : 's'}.` : '';
    c.addTextDisplayComponents(text(`${header}\n### ${s.line.length ? 'Who\'s next?' : 'Karaoke time'}${last}`));
  }

  c.addSeparatorComponents(new SeparatorBuilder());
  c.addTextDisplayComponents(text(lineList(s)));
  const b = board(s);
  if (b) c.addTextDisplayComponents(text(b));

  // Everyone: sign up, leave the line, vocals, big screen. The host: start / next singer / end
  const site = env.SITE_URL.replace(/\/$/, '');
  c.addActionRowComponents(row(
    btn(id('signup'), 'Sign up', MAIN),
    btn(id('leave'), 'Leave the line', NAV),
    btn(id('vocals'), s.vocals === 'reduced' ? 'Vocals: Reduced' : 'Vocals: Original', NAV),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Big screen').setURL(`${site}/dashboard/${s.guildId}#karaoke`),
  ));
  const host = s.phase === 'lobby'
    ? btn(id('start'), s.scores.size || s.last ? 'Next singer' : 'Start', SUGGESTED, { disabled: !s.line.length })
    : btn(id('next'), 'Next singer', SUGGESTED);
  c.addActionRowComponents(row(
    host,
    ...(s.phase === 'singing' ? [btn(id('pause'), opts.paused ? 'Resume' : 'Pause', NAV)] : []),
    btn(id('end'), 'End karaoke', DANGER),
  ));
  c.addTextDisplayComponents(text('-# Start, Next singer and End: whoever started karaoke, or Manage Channels.'));
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

/** The final scoreboard, posted when karaoke ends. */
export function finalBoard(s: Session, note: string): PanelPayload {
  const b = board(s, 10);
  const c = new ContainerBuilder().setAccentColor(BRAND)
    .addTextDisplayComponents(text(`-# ${titleIcon('karaoke')} Karaoke\n### That's a wrap!\n${note}`))
    .addTextDisplayComponents(text(b ?? '-# Nobody finished a song this time.'));
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

/** The panel once karaoke is over (buttons removed). */
export function endedPanel(note: string): PanelPayload {
  return { components: [new ContainerBuilder().setAccentColor(BRAND).addTextDisplayComponents(text(`-# ${titleIcon('karaoke')} Karaoke\n${note}`))], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}
