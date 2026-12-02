import type { Track } from 'lavalink-client';
import { logError } from '../lib/logger';

/**
 * YouTube is used behind the scenes to play songs (found via YouTube Music search). Players never
 * see it: YouTube links stay refused, and YouTube URLs are never shown. When YouTube refuses the
 * server (bot check, sign-in wall, rate limit) or keeps failing, it's skipped for a while and
 * SoundCloud is used instead, with one clear log line.
 */
export const youtubeRules = {
  /** How long YouTube is skipped after it blocks us. */
  cooldownMs: 15 * 60_000,
  /** This many playback failures within `failureWindowMs` count as blocked too. */
  failuresToBlock: 3,
  failureWindowMs: 10 * 60_000,
  /** Searches failing this many times in a row: one alert in the error channel, and /health says so. */
  searchFailuresToAlert: 5,
} as const;

const BLOCKED = /sign in|not a bot|login.?required|requires login|429|too many requests|captcha|unusual traffic/i;

let blockedUntil = 0;
let failures: number[] = [];
/** Searches failed in a row (reset by any successful search), and whether this streak was reported. */
let searchStreak = 0;
let streakReported = false;

export const isYouTube = (t: Track) => t.info.sourceName === 'youtube';

/** False while YouTube is being skipped after a block. */
export function youtubeUsable(now = Date.now()): boolean {
  return now >= blockedUntil;
}

/** What kind of failure, without the message itself (it can contain search words or titles). */
function kindOf(message: string): string {
  if (/sign in|login.?required|requires login/i.test(message)) return 'a sign-in wall';
  if (/not a bot|captcha|unusual traffic/i.test(message)) return 'a bot check';
  if (/429|too many requests/i.test(message)) return 'rate limiting';
  return 'errors';
}

function block(reason: string, now: number): void {
  if (now >= blockedUntil) {
    logError('YouTube blocked', new Error(
      `YouTube is refusing this server (${reason}). Using SoundCloud only for the next ${youtubeRules.cooldownMs / 60_000} minutes. ` +
      'If this keeps happening, refresh the YouTube sign-in (docs/DEPLOY.md, "YouTube sign-in").',
    ));
  }
  blockedUntil = now + youtubeRules.cooldownMs;
  failures = [];
}

/** A YouTube search or playback error. Blocks YouTube for a while on a bot check / sign-in wall / rate limit, or after repeated failures. Returns true when YouTube is now skipped. */
export function noteYouTubeError(message: string, now = Date.now(), kind: 'search' | 'playback' = 'playback'): boolean {
  if (kind === 'search') noteSearchFailure();
  if (BLOCKED.test(message)) {
    block(kindOf(message), now);
    return true;
  }
  failures = [...failures.filter((t) => now - t < youtubeRules.failureWindowMs), now];
  if (failures.length >= youtubeRules.failuresToBlock) {
    block(`${failures.length} failures in ${youtubeRules.failureWindowMs / 60_000} minutes, the last one ${kindOf(message)}`, now);
    return true;
  }
  return false;
}

/** A failed YouTube search: after several in a row, one alert (no searches or users in it). */
function noteSearchFailure(): void {
  searchStreak++;
  if (searchStreak >= youtubeRules.searchFailuresToAlert && !streakReported) {
    streakReported = true;
    logError('YouTube searches', new Error(`${searchStreak} YouTube searches in a row have failed. Songs are coming from SoundCloud until it recovers. Check Lavalink's log, the YouTube sign-in and yt-cipher (docs/DEPLOY.md).`));
  }
}

/** A YouTube search worked: the failure streak ends. */
export function noteYouTubeSearchOk(): void {
  searchStreak = 0;
  streakReported = false;
}

/** For /health: YouTube is being skipped, or its searches keep failing. */
export function youtubeTrouble(now = Date.now()): boolean {
  return !youtubeUsable(now) || searchStreak >= youtubeRules.searchFailuresToAlert;
}

/** Tests only. */
export function resetYouTube(): void {
  blockedUntil = 0;
  failures = [];
  searchStreak = 0;
  streakReported = false;
}
