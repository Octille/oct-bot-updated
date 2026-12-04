import type { Client, Guild, GuildMember, SendableChannels, User } from 'discord.js';
import type { LavalinkManager, Player, Track } from 'lavalink-client';
import { logError } from '../lib/logger';
import { announceLevelUp } from '../services/levelAnnounce';
import { awardKaraokeXp, levelSettings, xpMultiplier } from '../services/levels';
import { clearEmptyQueueTimer, modeOf, setMode } from '../tts/state';
import { editBudget } from './editBudget';
import {
  allKaraokeSessions, closeVote, earnsXp, filterValues, endSession, karaokeHooks, karaokeRules, karaokeSession, lineAt, newSession, startSession, takeNext,
  type Entry, type Session,
} from './karaoke';
import { endedPanel, finalBoard, karaokePanel } from './karaokePanel';
import { findLyrics, lyricsEnabled } from './lyrics';
import { clearLeave, endMusic, lavalink, listenersFor, scheduleIdleLeave } from './manager';
import { escapeTitle } from './panel';
import { search } from './play';
import { lookupSong, YTM, type Searcher } from './resolve';
import { normalize, type SongInfo } from './sources';
import { artistsOf } from './strict';
import { youtubeUsable } from './youtube';
import { titleIcon } from '../lib/icons';
import { clearNowPlaying, showStatus } from './voiceStatus';
import { scheduleSave } from './snapshot';

/**
 * Karaoke's player and Discord side (state and rules: music/karaoke.ts). It uses the server's music
 * player in 'karaoke' mode: each singer's track goes through the normal queue, so /music, the
 * dashboard and the leave rules work as for music, and skip moves on to the next singer.
 */

let botClient: Client | null = null;

const channelOf = (s: Session): SendableChannels | null => {
  const ch = botClient?.channels.cache.get(s.textChannelId);
  return ch?.isSendable() ? ch : null;
};
const playerOf = (s: Session): Player | undefined => lavalink()?.getPlayer(s.guildId);

/* ── The panel ────────────────────────────────────────────────────────────────────────────── */

/** Panel edits after a change (sign-up, vote, next singer…), a few at most per second per server. */
const pendingEdit = new Map<string, NodeJS.Timeout>();

export function refreshKaraokePanel(s: Session): void {
  scheduleSave(s.guildId);
  if (pendingEdit.has(s.guildId)) return;
  pendingEdit.set(s.guildId, setTimeout(() => {
    pendingEdit.delete(s.guildId);
    void editPanel(s);
  }, 400));
}

async function editPanel(s: Session): Promise<void> {
  if (karaokeSession(s.guildId) !== s || !s.messageId) return;
  const ch = channelOf(s);
  if (!ch) return;
  const p = playerOf(s);
  const line = s.lyrics && p ? lineAt(s.lyrics, p.position) : -1;
  s.shownLine = line;
  s.lastEdit = Date.now();
  await ch.messages.edit(s.messageId, karaokePanel(s, { line, paused: p?.paused })).catch((err: unknown) => {
    // The panel was deleted: post a new one
    if ((err as { code?: number }).code === 10008) s.messageId = null;
  });
  if (!s.messageId) await postPanel(s);
}

async function postPanel(s: Session): Promise<void> {
  const ch = channelOf(s);
  if (!ch) return;
  const msg = await ch.send(karaokePanel(s)).catch((err: unknown) => {
    logError('karaoke panel', err);
    return null;
  });
  if (msg) s.messageId = msg.id;
}

/** Lyric lines move along while someone sings: on a new line, within the shared edit budget (editBudget.ts). */
function lyricsTick(): void {
  const now = Date.now();
  for (const s of allKaraokeSessions()) {
    if (s.phase !== 'singing' || !s.lyrics?.length || !s.messageId || pendingEdit.has(s.guildId)) continue;
    const p = playerOf(s);
    if (!p?.playing || p.paused) continue;
    if (lineAt(s.lyrics, p.position) === s.shownLine) continue;
    if (!editBudget.takeKaraokeSlot(now, s.lastEdit)) continue;
    void editPanel(s);
  }
}

/* ── Voice status ─────────────────────────────────────────────────────────────────────────── */

function karaokeStatus(s: Session): string {
  const icon = titleIcon('karaoke');
  if (s.phase === 'singing' && s.current) return `${icon} Karaoke: ${s.current.name} – ${s.current.song.title}`.slice(0, 500);
  return `${icon} Karaoke: sign up with the panel`;
}

function showKaraokeStatus(s: Session): void {
  if (botClient) void showStatus(botClient, s.guildId, s.voiceChannelId, karaokeStatus(s)).catch(() => undefined);
}

/* ── Starting and ending ──────────────────────────────────────────────────────────────────── */

/** Turns the player into karaoke mode (any music stops) and posts the panel in `textChannelId`. */
export async function beginKaraoke(client: Client, player: Player, by: GuildMember, textChannelId: string): Promise<Session> {
  botClient = client;
  if (modeOf(player) === 'music' && (player.queue.current || player.queue.tracks.length)) await endMusic(client, player, 'Switched to karaoke.');
  setMode(player, 'karaoke');
  player.setData('startedBy', by.id);
  player.textChannelId = textChannelId;
  if (player.repeatMode !== 'off') await player.setRepeatMode('off').catch(() => undefined);
  if (player.paused) await player.resume().catch(() => undefined);
  if (!player.connected) await player.connect();
  const s = newSession({ guildId: player.guildId, textChannelId, voiceChannelId: player.voiceChannelId!, starterId: by.id, lyricsOff: !lyricsEnabled() });
  startSession(s);
  await postPanel(s);
  showKaraokeStatus(s);
  // Nobody singing yet: the same idle rule as /join (leave after a few minutes with nothing playing)
  if (!player.queue.current) scheduleIdleLeave(client, player.guildId);
  return s;
}

/**
 * Ends karaoke: the final scoreboard is posted, the panel's buttons go, the filter is removed and the
 * player is back in music mode. Anything still queued plays on with the normal music panel.
 */
export async function endKaraoke(guildId: string, note: string): Promise<void> {
  const s = endSession(guildId);
  if (!s) return;
  clearTimeout(pendingEdit.get(guildId));
  pendingEdit.delete(guildId);
  clearTimeout(voteTimers.get(guildId));
  voteTimers.delete(guildId);
  if (s.vote) closeVote(s);
  const ch = channelOf(s);
  if (ch && s.messageId) await ch.messages.edit(s.messageId, endedPanel(note)).catch(() => undefined);
  if (ch) await ch.send(finalBoard(s, note)).catch(() => undefined);
  const p = playerOf(s);
  if (!p) return;
  setMode(p, 'music');
  await p.filterManager.resetFilters().catch(() => undefined);
  // The singer's song stops; anything else queued plays on (trackStart posts the music panel)
  if (isKaraokeTrack(p.queue.current)) {
    await (p.queue.tracks.length ? p.skip() : p.stopPlaying(false, false)).catch(() => undefined);
  }
  if (!p.queue.current && !p.queue.tracks.length) {
    if (botClient) await clearNowPlaying(botClient, guildId).catch(() => undefined);
    if (botClient) scheduleIdleLeave(botClient, guildId);
  }
}

/** A singer's song (tagged when it was queued in nextSinger). */
export const isKaraokeTrack = (t: Track | null | undefined | { userData?: unknown }) => !!(t?.userData as { karaoke?: string } | undefined)?.karaoke;

/**
 * After a restart (music/restore.ts): the saved session is live again on its existing panel, and the
 * song being sung gets its lyrics back.
 */
export function adoptKaraoke(client: Client, s: Session): void {
  botClient = client;
  startSession(s);
  if (s.current && !s.lyricsOff && s.current.synced) {
    const entry = s.current;
    void findLyrics({ title: entry.song.title, author: entry.song.author, duration: entry.song.duration }).then((r) => {
      if (s.current === entry) s.lyrics = r.kind === 'found' ? r.lyrics.synced : null;
      refreshKaraokePanel(s);
    });
  } else refreshKaraokePanel(s);
  showKaraokeStatus(s);
}

/* ── Turns ────────────────────────────────────────────────────────────────────────────────── */

/** Plays the next singer's song (or goes back to the lobby when nobody's in line). */
export async function nextSinger(guildId: string): Promise<Entry | null> {
  const s = karaokeSession(guildId);
  const p = s && playerOf(s);
  if (!s || !p) return null;
  if (s.vote) finishVote(s);
  const entry = takeNext(s);
  // Skipping a singer: no vote, no XP. The next song replaces theirs (one play call, so the library
  // doesn't also move on by itself); with nobody next, their song just stops.
  s.current = null;
  if (!entry) {
    if (p.queue.current) await p.stopPlaying(false, false).catch(() => undefined);
    s.phase = 'lobby';
    s.lyrics = null;
    refreshKaraokePanel(s);
    showKaraokeStatus(s);
    return null;
  }
  s.current = entry;
  s.phase = 'singing';
  s.shownLine = -1;
  s.lyrics = null;
  await applyVocals(s, p);
  clearEmptyQueueTimer(p);
  if (botClient) clearLeave(guildId);
  // A fresh copy: the same track object can be queued again later
  const track = { ...entry.track, info: { ...entry.track.info }, userData: { ...(entry.track.userData ?? {}), karaoke: entry.userId } } as Track;
  await p.play({ clientTrack: track }).catch((err: unknown) => logError('karaoke play', err));
  refreshKaraokePanel(s);
  showKaraokeStatus(s);
  // Lyrics arrive a moment later (cached for 30 minutes after the sign-up check)
  if (!s.lyricsOff && entry.synced) {
    void findLyrics({ title: entry.song.title, author: entry.song.author, duration: entry.song.duration }).then((r) => {
      if (s.current !== entry) return;
      s.lyrics = r.kind === 'found' ? r.lyrics.synced : null;
      refreshKaraokePanel(s);
    });
  }
  return entry;
}

/** The karaoke filter on (vocals reduced, original track) or off (original vocals, or a backing track). */
export async function applyVocals(s: Session, p: Player): Promise<void> {
  const want = wantsFilter(s);
  if (want === p.filterManager.filters.karaoke) return;
  const f = filterValues();
  await p.filterManager.toggleKaraoke(f.level, f.monoLevel, f.filterBand, f.filterWidth).catch((err: unknown) => logError('karaoke filter', err));
}

/** Whether the current song needs the filter. */
export const wantsFilter = (s: Pick<Session, 'vocals' | 'current'>) => s.vocals === 'reduced' && !!s.current && !s.current.backing;

/* ── Votes and rewards ────────────────────────────────────────────────────────────────────── */

const voteTimers = new Map<string, NodeJS.Timeout>();

/** A song ended: the audience votes, then the result shows and the host moves on. */
function openVote(s: Session, finished: boolean): void {
  const singer = s.current;
  if (!singer) return;
  s.current = null;
  s.lyrics = null;
  s.phase = 'voting';
  s.vote = { singer, votes: new Map(), endsAt: Date.now() + karaokeRules.voteMs };
  refreshKaraokePanel(s);
  showKaraokeStatus(s);
  const p = playerOf(s);
  if (p) void applyVocals(s, p);
  voteTimers.set(s.guildId, setTimeout(() => finishVote(s), karaokeRules.voteMs));
  if (finished) void rewardSinger(s, singer).catch((err: unknown) => logError('karaoke xp', err));
}

function finishVote(s: Session): void {
  clearTimeout(voteTimers.get(s.guildId));
  voteTimers.delete(s.guildId);
  if (!s.vote) return;
  closeVote(s);
  s.phase = 'lobby';
  refreshKaraokePanel(s);
  showKaraokeStatus(s);
}

/** XP for a whole song with 3+ people listening, at most 3 songs a day (services/levels.ts). Follows the server's voice-XP settings. */
async function rewardSinger(s: Session, singer: Entry): Promise<void> {
  const client = botClient;
  const p = playerOf(s);
  if (!client || !p) return;
  // The singer counts: listeners are the people in the channel, bots aside
  const listeners = listenersFor(client, p) ?? 0;
  if (!earnsXp(true, listeners)) return;
  const guild = client.guilds.cache.get(s.guildId);
  const member = guild?.members.cache.get(singer.userId);
  if (!guild || !member || member.voice.channelId !== s.voiceChannelId) return;
  const levels = await levelSettings(s.guildId);
  if (!levels.voiceXp || levels.noXpChannelIds?.includes(s.voiceChannelId)) return;
  const channel = guild.channels.cache.get(s.voiceChannelId);
  const mult = xpMultiplier(levels, [s.voiceChannelId, ...(channel?.parentId ? [channel.parentId] : []), ...member.roles.cache.keys()]);
  const up = await awardKaraokeXp(s.guildId, singer.userId, mult);
  if (up === undefined) return;
  const ch = channelOf(s);
  if (ch) await ch.send({ content: `-# 🎤 <@${singer.userId}> earned **${Math.round(karaokeRules.xp * mult)} XP** for **${escapeTitle(singer.song.title)}**.`, allowedMentions: { parse: [] } }).catch(() => undefined);
  if (up) await announceLevelUp(guild as Guild, member, levels, up, ch);
}

/* ── Sign-up: the song, a backing track, lyrics ───────────────────────────────────────────── */

export interface Prepared { track: Track | null; backing: Track | null; synced: boolean; unreachable: boolean }

/** Words that mark an upload as a backing track, and ones that say it still has the vocals. */
const BACKING = /\b(karaoke|instrumental|backing track)\b/i;
const WITH_VOCALS = /\b(with (lead |backing )?vocals?|vocal version|guide vocals?)\b/i;
const squash = (t: string) => normalize(t).replace(/\s/g, '');

/**
 * Whether an upload is a backing track of the song. Karaoke uploads are titled like "Shape of You
 * (Originally Performed by Ed Sheeran) [Karaoke Version]" and often come from karaoke labels, so this
 * isn't /play's strict check (which rejects karaoke versions): the title outside brackets must be the
 * song's, one of its artists must be named (uploader or title), it must say karaoke/instrumental/backing
 * track and not "with vocals", and its length within ±3 s. Checked on real searches (tests/karaoke.test.ts).
 */
export function isBackingFor(song: SongInfo, c: { title: string; author: string; duration: number }): boolean {
  if (!BACKING.test(c.title) || WITH_VOCALS.test(c.title)) return false;
  if (!(song.duration > 0) || Math.abs(c.duration - song.duration) > karaokeRules.backingToleranceMs) return false;
  const artists = artistsOf(song.author).map(squash).filter((a) => a.length >= 2);
  if (!artists.some((a) => squash(`${c.author} ${c.title}`).includes(a))) return false;
  // The title outside brackets ("Song - Artist" or "Artist - Song" too)
  const core = c.title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–|]\s/).map(squash).filter(Boolean);
  return core.some((part) => part === squash(song.title) || artists.some((a) => part === a + squash(song.title) || part === squash(song.title) + a));
}

/**
 * Everything a sign-up needs: the original (strict, as /play), a karaoke/instrumental upload of the same
 * song (artist named, within ±3 s; version words allowed here only), and whether LRCLIB has synced lyrics.
 */
export async function prepareSong(player: Player, user: User, song: SongInfo, link?: string): Promise<Prepared> {
  const find: Searcher = (q, source) => search(player, q, user, source);
  const [orig, backing, lyrics] = await Promise.all([
    lookupSong(find, song, link, { asked: song.title }),
    youtubeUsable() ? findBacking(find, song) : Promise.resolve(null),
    lyricsEnabled() ? findLyrics(song).catch(() => null) : Promise.resolve(null),
  ]);
  return {
    track: orig.match?.track ?? null,
    backing,
    synced: lyrics?.kind === 'found' && !!lyrics.lyrics.synced?.length,
    unreachable: !orig.match && !!orig.unreachable,
  };
}

async function findBacking(find: Searcher, song: SongInfo): Promise<Track | null> {
  for (const words of ['karaoke', 'instrumental']) {
    const res = await find(`${song.title} ${song.author} ${words}`, YTM).catch(() => null);
    const hit = res?.tracks.find((t) => isBackingFor(song, t.info));
    if (hit) return hit;
  }
  return null;
}

/* ── Wiring ───────────────────────────────────────────────────────────────────────────────── */

/** Called once from manager.createLavalink. */
export function wireKaraoke(client: Client, manager: LavalinkManager): void {
  botClient = client;
  karaokeHooks.skip = async (guildId) => {
    const next = await nextSinger(guildId);
    return next ? `Next singer: **${escapeTitle(next.name)}**.` : 'Skipped. Nobody else is in line.';
  };
  manager.on('trackEnd', (player, track, payload) => {
    const s = karaokeSession(player.guildId);
    if (!s || s.phase !== 'singing' || !s.current) return;
    if ((track?.userData as { karaoke?: string } | undefined)?.karaoke !== s.current.userId) return;
    // Played to the end: the vote (a skip or End karaoke stops it: no vote)
    if (payload.reason === 'finished') return openVote(s, true);
    if (payload.reason === 'loadFailed') {
      const failed = s.current;
      s.current = null;
      s.phase = 'lobby';
      refreshKaraokePanel(s);
      showKaraokeStatus(s);
      void channelOf(s)?.send({ content: `-# Couldn't play **${escapeTitle(failed.song.title)}** for <@${failed.userId}>. The host can move on to the next singer.`, allowedMentions: { parse: [] } }).catch(() => undefined);
    }
  });
  manager.on('playerDestroy', (player) => {
    if (karaokeSession(player.guildId)) void endKaraoke(player.guildId, 'Karaoke ended: OctBot left the voice channel.');
  });
  setInterval(lyricsTick, 500).unref();
}
