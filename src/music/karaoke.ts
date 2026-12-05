import type { Track } from 'lavalink-client';
import { env } from '../config/env';
import type { SyncedLine } from './lyrics';

/**
 * Karaoke: a mode of the server's music player (tts/state.ts VoiceMode), one session per server.
 * This file is the session's state and its rules (pure, tested in tests/karaoke.test.ts); the player
 * and Discord side is music/karaokeLive.ts, the panel music/karaokePanel.ts.
 *
 * Singers sign up with one song each (a line of up to 20). The host (whoever started it, or Manage
 * Channels) starts it and moves to the next singer. Each song plays as the original with Lavalink's
 * karaoke filter (vocals reduced), or a matching karaoke/instrumental upload when the singer chose one.
 * After a song, the voice channel votes for 20 seconds; points add up on a scoreboard. Nothing here is
 * saved: the session lives in memory and ends with the player.
 */
export const karaokeRules = {
  maxSingers: 20,
  voteMs: 20_000,
  /** Points per vote button. */
  votePoints: { fire: 3, clap: 2, grimace: 1 } as const,
  /** XP for singing a whole song, with at least minListeners people (the singer included) in the channel. */
  xp: 15,
  minListeners: 3,
  rewardsPerDay: 3,
  /** A karaoke/instrumental upload counts as the same song within this many ms of the original. */
  backingToleranceMs: 3_000,
  /**
   * Lavalink's karaoke filter: removes what's mixed to the centre (usually the lead vocal) and keeps a
   * band around filterBand Hz (bass and kick, also centred) out of the removal. level/monoLevel 1 =
   * full effect. These are Lavalink's defaults; KARAOKE_FILTER in .env overrides them (filterValues).
   */
  filter: { level: 1.0, monoLevel: 1.0, filterBand: 220, filterWidth: 100 },
  /** Sign-up picks offered from the search. */
  choices: 5,
} as const;

/** The filter values: KARAOKE_FILTER in .env ("level,monoLevel,filterBand,filterWidth") when set, else karaokeRules.filter. */
export function filterValues(setting: string | undefined = env.KARAOKE_FILTER): { level: number; monoLevel: number; filterBand: number; filterWidth: number } {
  const n = setting?.split(',').map((x) => Number(x.trim()));
  if (!n || n.length !== 4 || n.some((x) => !Number.isFinite(x) || x < 0)) return { ...karaokeRules.filter };
  const [level, monoLevel, filterBand, filterWidth] = n as [number, number, number, number];
  return { level: Math.min(level, 2), monoLevel: Math.min(monoLevel, 2), filterBand: Math.min(filterBand, 2000), filterWidth: Math.min(filterWidth, 1000) };
}

export type Vote = keyof typeof karaokeRules.votePoints;
export type Vocals = 'reduced' | 'original';

export interface KaraokeSong { title: string; author: string; duration: number; link?: string; artwork?: string | null }

/** A singer in line: their song, the track that plays (original or backing upload), and whether it has synced lyrics. */
export interface Entry {
  userId: string;
  name: string;
  song: KaraokeSong;
  track: Track;
  /** The track is a karaoke/instrumental upload (no filter needed). */
  backing: boolean;
  synced: boolean;
}

export interface VoteRound { singer: Entry; votes: Map<string, Vote>; endsAt: number }
export interface Score { name: string; points: number; songs: number }

export interface Session {
  guildId: string;
  textChannelId: string;
  voiceChannelId: string;
  starterId: string;
  messageId: string | null;
  phase: 'lobby' | 'singing' | 'voting';
  line: Entry[];
  current: Entry | null;
  vocals: Vocals;
  vote: VoteRound | null;
  /** The last vote's result, shown until the next singer starts. */
  last: { singer: Entry; points: number; votes: number } | null;
  scores: Map<string, Score>;
  /** The current song's synced lyrics (null: none, or lyrics are off). */
  lyrics: SyncedLine[] | null;
  lyricsOff: boolean;
  /** The lyric line the panel shows, and when the panel was last edited. */
  shownLine: number;
  lastEdit: number;
}

export function newSession(o: { guildId: string; textChannelId: string; voiceChannelId: string; starterId: string; lyricsOff: boolean }): Session {
  return { ...o, messageId: null, phase: 'lobby', line: [], current: null, vocals: 'reduced', vote: null, last: null, scores: new Map(), lyrics: null, shownLine: -1, lastEdit: 0 };
}

/** Starter or Manage Channels. */
export const canHost = (s: Session, userId: string, manageChannels: boolean) => manageChannels || userId === s.starterId;

/** Why someone can't sign up (one song in line per singer, 20 singers), or null. */
export function signUpProblem(s: Session, userId: string): string | null {
  const mine = s.line.find((e) => e.userId === userId);
  if (mine) return `You're already in line with **${mine.song.title}**. Leave the line first to pick another song.`;
  if (s.line.length >= karaokeRules.maxSingers) return `The line is full (${karaokeRules.maxSingers} singers). Try again after a few songs.`;
  return null;
}

/** Adds a singer to the end of the line; returns their place (1 = next), or the problem. */
export function signUp(s: Session, e: Entry): number | string {
  const problem = signUpProblem(s, e.userId);
  if (problem) return problem;
  s.line.push(e);
  return s.line.length;
}

/** Removes a singer from the line (not the one singing). */
export function leaveLine(s: Session, userId: string): boolean {
  const at = s.line.findIndex((e) => e.userId === userId);
  if (at < 0) return false;
  s.line.splice(at, 1);
  return true;
}

/** The next singer, taken off the line (null when nobody's waiting). */
export function takeNext(s: Session): Entry | null {
  return s.line.shift() ?? null;
}

export type VoteResult = 'ok' | 'closed' | 'self' | 'already' | 'not-listening';

/** One vote per member in the voice channel, never for your own song, only while the vote is open. */
export function castVote(s: Session, voterId: string, inVoice: boolean, vote: Vote, now = Date.now()): VoteResult {
  const v = s.vote;
  if (!v || s.phase !== 'voting' || now > v.endsAt) return 'closed';
  if (voterId === v.singer.userId) return 'self';
  if (!inVoice) return 'not-listening';
  if (v.votes.has(voterId)) return 'already';
  v.votes.set(voterId, vote);
  return 'ok';
}

/** Ends the vote: adds the points to the singer's score. */
export function closeVote(s: Session): { singer: Entry; points: number; votes: number } | null {
  const v = s.vote;
  if (!v) return null;
  let points = 0;
  for (const vote of v.votes.values()) points += karaokeRules.votePoints[vote];
  const score = s.scores.get(v.singer.userId) ?? { name: v.singer.name, points: 0, songs: 0 };
  score.points += points;
  score.songs += 1;
  score.name = v.singer.name;
  s.scores.set(v.singer.userId, score);
  s.vote = null;
  s.last = { singer: v.singer, points, votes: v.votes.size };
  return s.last;
}

/** Highest points first, then fewer songs, then name. */
export function scoreboard(s: Session): (Score & { userId: string })[] {
  return [...s.scores].map(([userId, sc]) => ({ userId, ...sc }))
    .sort((a, b) => b.points - a.points || a.songs - b.songs || a.name.localeCompare(b.name));
}

/** The lyric line at a position: the last line that has started (-1 before the first). */
export function lineAt(lines: readonly SyncedLine[], positionMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid]!.timeMs <= positionMs) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Whether a song earns the singer XP: played to the end, with enough people listening. */
export const earnsXp = (finished: boolean, listeners: number) => finished && listeners >= karaokeRules.minListeners;

/** The UTC day a reward counts toward ("2026-12-04"), and when that day's record can go. */
export function rewardDay(now = new Date()): { day: string; expiresAt: Date } {
  const day = now.toISOString().slice(0, 10);
  const expiresAt = new Date(`${day}T00:00:00.000Z`);
  expiresAt.setUTCDate(expiresAt.getUTCDate() + 1);
  return { day, expiresAt };
}

/** Music actions that change what plays next: the singer line decides that during karaoke. */
const QUEUE_ACTIONS = new Set(['add', 'requeue', 'jump', 'move', 'remove', 'shuffle', 'loop', 'clear', 'back', 'playnext', 'dedupe', 'playnow']);
export const KARAOKE_QUEUE = 'Karaoke is on: singers sign up with **Sign up** on the karaoke panel.';

/**
 * Why a music action isn't allowed during karaoke (null: go ahead). Used by /music, the music panel's
 * buttons and the dashboard alike. Queue changes are refused; skip moves on to the next singer, so it
 * follows the Next singer rule (host or Manage Channels), plus the singer may skip their own song.
 */
export function karaokeRefusal(s: Session | null, action: string, userId: string, manageChannels: boolean): string | null {
  if (!s) return null;
  if (QUEUE_ACTIONS.has(action)) return KARAOKE_QUEUE;
  if (action === 'skip' && !canHost(s, userId, manageChannels) && s.current?.userId !== userId) {
    return `During karaoke, only <@${s.starterId}> (who started it), members with Manage Channels or the singer can skip a song.`;
  }
  return null;
}

/**
 * The shared music actions (music/actions.ts: /music, the panel, the dashboard) call these in karaoke
 * mode, so they reach the live session without importing it (karaokeLive.ts sets them).
 */
export const karaokeHooks: { skip: ((guildId: string) => Promise<string>) | null } = { skip: null };

/* ── Sessions ─────────────────────────────────────────────────────────────────────────────── */

const sessions = new Map<string, Session>();

export const karaokeSession = (guildId: string | null | undefined): Session | null => (guildId ? sessions.get(guildId) ?? null : null);
export const allKaraokeSessions = () => sessions.values();

export function startSession(s: Session): void {
  sessions.set(s.guildId, s);
}

export function endSession(guildId: string): Session | null {
  const s = sessions.get(guildId) ?? null;
  sessions.delete(guildId);
  return s;
}
