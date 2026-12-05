import { KARAOKE_QUEUE, karaokeHooks, karaokeSession } from './karaoke';
import type { Player, Track } from 'lavalink-client';
import { normalize } from './sources';
import { musicOptions } from './musicSettings';
import { clearVotes, decideSkip, recordVote, recountVotes, votersFor } from './voteSkip';
import { UserError } from '../lib/errors';
import { escapeTitle } from './panel';
import { musicRules } from '../content/music';
import { putBack, takePrevious } from './history';

/** Shared player actions for /music and the panel buttons. Each returns a short confirmation. */
export async function togglePause(player: Player): Promise<string> {
  if (player.paused) {
    await player.resume();
    return 'Resumed.';
  }
  await player.pause();
  return 'Paused.';
}

export async function skip(player: Player): Promise<string> {
  // Karaoke: skip moves on to the next singer (music/karaokeLive.ts)
  if (karaokeSession(player.guildId) && karaokeHooks.skip) return karaokeHooks.skip(player.guildId);
  const title = escapeTitle(player.queue.current?.info.title ?? 'the track');
  if (!player.queue.tracks.length) {
    await player.stopPlaying(true, false);
    return `Skipped **${title}**. The queue is empty now.`;
  }
  await player.skip();
  return `Skipped **${title}**.`;
}

/**
 * Skip as a member (the panel button, /music skip, the dashboard): with vote skip on, it may count as
 * a vote instead (music/voteSkip.ts). Returns the line to show; `voted` when it only counted a vote.
 */
export async function skipAs(player: Player, who: { id: string; manageChannels: boolean }, listenerIds: ReadonlySet<string>): Promise<{ text: string; voted: boolean }> {
  const track = player.queue.current;
  // Karaoke has its own skip rule (music/karaoke.ts karaokeRefusal)
  if (karaokeSession(player.guildId) || !track?.encoded) return { text: await skip(player), voted: false };
  const { voteSkip } = await musicOptions(player.guildId);
  const requester = (track.requester as { id?: string } | undefined)?.id === who.id;
  // Only votes from people still listening count
  recountVotes(player.guildId, track.encoded, listenerIds);
  const voters = votersFor(player.guildId, track.encoded);
  const d = decideSkip({ enabled: voteSkip, listeners: listenerIds.size, requester, manageChannels: who.manageChannels, voters, voterId: who.id });
  if (d.kind === 'skip') {
    const n = voters.size;
    clearVotes(player.guildId);
    const text = await skip(player);
    return { text: n && voteSkip ? text.replace(/\.$/, ` (vote skip, ${n + (voters.has(who.id) ? 0 : 1)} votes).`) : text, voted: false };
  }
  if (d.already) return { text: `You already voted to skip (${d.votes}/${d.needed}).`, voted: true };
  recordVote(player.guildId, track.encoded, who.id, d.needed);
  return { text: `Voted to skip **${escapeTitle(track.info.title)}** (${d.votes}/${d.needed}).`, voted: true };
}

/** Back: restart the song if it's more than a few seconds in, otherwise play the previous one (the current one goes back to the front of the queue). */
export async function back(player: Player): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  const current = player.queue.current;
  if (current && player.position > musicRules.backRestartMs && current.info.isSeekable && !current.info.isStream) {
    await player.seek(0);
    return 'Restarted the song.';
  }
  const prev = takePrevious(player.guildId);
  if (!prev) throw new UserError('Nothing to go back to yet.');
  if (current) await player.queue.add(current, 0);
  try {
    await player.play({ clientTrack: prev });
  } catch (err) {
    putBack(player.guildId, prev);
    if (current) await player.queue.remove(0).catch(() => undefined);
    throw err;
  }
  return `Back to **${escapeTitle(prev.info.title)}**.`;
}

export async function stop(player: Player): Promise<string> {
  await player.destroy('stopped');
  return 'Stopped and left the voice channel.';
}

const NEXT_LOOP = { off: 'track', track: 'queue', queue: 'off' } as const;

export async function cycleLoop(player: Player, mode?: 'off' | 'track' | 'queue'): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  const next = mode ?? NEXT_LOOP[player.repeatMode];
  await player.setRepeatMode(next);
  return next === 'off' ? 'Looping off.' : `Looping the ${next}.`;
}

export async function shuffle(player: Player): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  if (player.queue.tracks.length < 2) throw new UserError('Add a few more songs first.');
  await player.queue.shuffle();
  return `Shuffled ${player.queue.tracks.length} tracks.`;
}

export async function setVolume(player: Player, volume: number): Promise<string> {
  const v = Math.max(0, Math.min(musicRules.maxVolume, Math.round(volume)));
  await player.setVolume(v);
  return `Volume ${v}%.`;
}

/* ── The queue (positions are 1-based, as /music queue shows them) ────────────────────────────── */

function inQueue(player: Player, ...positions: number[]): void {
  const n = player.queue.tracks.length;
  for (const pos of positions) if (!Number.isInteger(pos) || pos < 1 || pos > n) throw new UserError(n ? `The queue only has ${n} track${n === 1 ? '' : 's'}.` : 'The queue is empty.');
}

/** Moves a track: what was at `to` and after it shifts down one. */
export async function moveTrack(player: Player, from: number, to: number): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  inQueue(player, from, to);
  if (from === to) throw new UserError("It's already there.");
  // Read it first: the library's splice returns the track itself (not an array) when it removes one
  const moved = player.queue.tracks[from - 1] as Track | undefined;
  if (!moved) throw new UserError("That track isn't in the queue any more.");
  await player.queue.splice(from - 1, 1);
  await player.queue.add(moved, to - 1);
  return `Moved **${escapeTitle(moved.info.title)}** to #${to}.`;
}

/** Removes everything up next; the current song keeps playing. */
export async function clearQueue(player: Player): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  const n = player.queue.tracks.length;
  if (!n) throw new UserError('The queue is already empty.');
  await player.queue.splice(0, n);
  return `Cleared the queue (${n} track${n === 1 ? '' : 's'}).`;
}

export async function removeAt(player: Player, position: number): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  inQueue(player, position);
  const removed = player.queue.tracks[position - 1];
  await player.queue.remove(position - 1);
  return `Removed **${escapeTitle(removed?.info.title ?? 'that track')}**.`;
}

/** Plays the track at `position` now; with queue looping, the ones jumped over go to the back instead of being dropped. */
export async function jumpTo(player: Player, position: number): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  inQueue(player, position);
  const title = player.queue.tracks[position - 1]?.info.title ?? 'that track';
  const skipped = player.repeatMode === 'queue' ? player.queue.tracks.slice(0, position - 1) : [];
  await player.skip(position);
  if (skipped.length) await player.queue.add(skipped);
  return `Playing **${escapeTitle(title)}** now.`;
}

/**
 * Plays the track at `position` now and keeps the rest: it moves to the front, then the current song
 * is skipped (to history, as any skip). Unlike jumpTo, the songs that were above it stay queued, in order.
 */
export async function playNow(player: Player, position: number): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  inQueue(player, position);
  // Read it first: the library's splice returns the track itself (not an array) when it removes one
  const chosen = player.queue.tracks[position - 1] as Track | undefined;
  if (!chosen) throw new UserError("That track isn't in the queue any more.");
  if (position > 1) {
    await player.queue.splice(position - 1, 1);
    await player.queue.add(chosen, 0);
  }
  await player.skip();
  return `Playing **${escapeTitle(chosen.info.title)}** now.`;
}

/** Starts the current song again. */
export async function replay(player: Player): Promise<string> {
  const t = player.queue.current;
  if (!t) throw new UserError('Nothing is playing.');
  if (!t.info.isSeekable || t.info.isStream) throw new UserError("You can't restart this track (it's a live stream).");
  await player.seek(0);
  return `Restarted **${escapeTitle(t.info.title)}**.`;
}

/** The song a queue entry stands for (a matched track's original, or its own info), for spotting duplicates. */
type Entry = { info: { title: string; author?: string | null }; userData?: unknown };
export function songKey(t: Entry): string {
  const s = (t.userData as { match?: { song?: { title: string; author: string } } } | undefined)?.match?.song ?? t.info;
  return `${normalize(s.title)}|${normalize(s.author ?? '')}`;
}

/** Positions (0-based, in up next) that repeat a song already playing or earlier in the queue. */
export function duplicatePositions(current: Entry | null, tracks: readonly Entry[]): number[] {
  const seen = new Set(current ? [songKey(current)] : []);
  const dupes: number[] = [];
  tracks.forEach((t, i) => {
    const k = songKey(t);
    if (seen.has(k)) dupes.push(i);
    else seen.add(k);
  });
  return dupes;
}

/** Removes repeats of the same song from up next (the first one stays). */
export async function dedupe(player: Player): Promise<string> {
  if (karaokeSession(player.guildId)) throw new UserError(KARAOKE_QUEUE);
  const dupes = duplicatePositions(player.queue.current, player.queue.tracks);
  if (!dupes.length) return 'No duplicates in the queue.';
  // From the back, so earlier positions stay valid
  for (const i of [...dupes].reverse()) await player.queue.splice(i, 1);
  return `Removed ${dupes.length} duplicate${dupes.length === 1 ? '' : 's'} from the queue.`;
}

/** "1:23", "83" or "1:02:03" → milliseconds. */
export function parsePosition(input: string): number | null {
  const parts = input.trim().split(':').map((x) => Number(x));
  if (!parts.length || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0) * 1000;
}
